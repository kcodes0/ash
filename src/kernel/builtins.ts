import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { RegisteredOperation } from "../models/operation.js";
import { FileSessionStore } from "../session/file-session-store.js";
import { ensureDir, resolveWithinRoot } from "../util/fs.js";
import type { JsonQueryInput, SqliteQueryInput, WriteTextInput } from "./builtin-types.js";
import { AshError, assertCondition } from "../util/errors.js";

const execFileAsync = promisify(execFile);

function parseJsonPath(path: string | undefined): string[] {
  if (!path) {
    return [];
  }

  return path
    .split(".")
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0);
}

function selectJsonValue(value: unknown, path: string[]): unknown {
  return path.reduce<unknown>((current, segment) => {
    if (current === null || current === undefined) {
      return undefined;
    }

    if (Array.isArray(current)) {
      const index = Number(segment);
      if (!Number.isInteger(index)) {
        throw new AshError(`Expected numeric array index, received ${segment}`, "ERR_JSON_PATH", {
          segment,
        });
      }

      return current[index];
    }

    if (typeof current === "object") {
      return (current as Record<string, unknown>)[segment];
    }

    return undefined;
  }, value);
}

function sanitizeDatabaseName(database: string): string {
  assertCondition(/^[a-zA-Z0-9._-]+$/.test(database), "Invalid database name", "ERR_SQLITE_NAME", {
    database,
  });

  return database;
}

export function createShellExecOperation(workspaceRoot: string): RegisteredOperation<{
  command: string;
  args?: string[];
  cwd?: string;
}> {
  return {
    metadata: {
      id: "shell.exec",
      namespace: "shell",
      description: "Execute a shell command inside the workspace boundary",
      inputSchema: {
        type: "object",
        description: "Command execution request",
        properties: {
          command: { type: "string", description: "Executable path or command name", required: true },
          args: { type: "array", description: "Command arguments", items: { type: "string", description: "Argument" } },
          cwd: { type: "string", description: "Working directory inside workspace" },
        },
      },
      outputSchema: {
        type: "object",
        description: "Command result",
        properties: {
          stdout: { type: "string", description: "Standard output" },
          stderr: { type: "string", description: "Standard error" },
          exitCode: { type: "number", description: "Exit code" },
        },
      },
      sideEffects: "process",
      destructiveness: "moderate",
      requiredCapabilities: [{ capability: "process.exec" }],
      trustBoundaries: ["workspace", "host"],
      dryRunSupported: true,
      approval: {
        defaultPolicy: "require_approval",
        reason: "Process execution can mutate workspace state",
      },
      auditLabels: ["builtin", "shell"],
    },
    async invoke(input, context) {
      if (context.dryRun) {
        return {
          ok: true,
          simulated: true,
          output: {
            stdout: "",
            stderr: "",
            exitCode: 0,
          },
          audit: {
            command: input.command,
            cwd: input.cwd ?? workspaceRoot,
          },
        };
      }

      const cwd =
        context.runtime?.process?.cwd ??
        (input.cwd ? resolveWithinRoot(workspaceRoot, input.cwd) : workspaceRoot);
      const { stdout, stderr } = await execFileAsync(input.command, input.args ?? [], {
        cwd,
        ...(context.runtime?.process?.env ? { env: context.runtime.process.env } : {}),
      });

      return {
        ok: true,
        simulated: false,
        output: {
          stdout,
          stderr,
          exitCode: 0,
        },
        audit: {
          command: input.command,
          cwd,
          ...(context.runtime?.process?.isolationMode
            ? { isolationMode: context.runtime.process.isolationMode }
            : {}),
        },
      };
    },
  };
}

export function createReadTextOperation(workspaceRoot: string): RegisteredOperation<{ path: string }> {
  return {
    metadata: {
      id: "fs.read_text",
      namespace: "fs",
      description: "Read a UTF-8 text file within the workspace",
      inputSchema: {
        type: "object",
        description: "Read request",
        properties: {
          path: { type: "string", description: "Path relative to workspace root", required: true },
        },
      },
      outputSchema: {
        type: "object",
        description: "File contents",
        properties: {
          text: { type: "string", description: "UTF-8 file content" },
        },
      },
      sideEffects: "read",
      destructiveness: "none",
      requiredCapabilities: [{ capability: "filesystem.read" }],
      trustBoundaries: ["workspace"],
      dryRunSupported: true,
      approval: { defaultPolicy: "allow" },
      auditLabels: ["builtin", "fs"],
    },
    async invoke(input, context) {
      if (context.dryRun) {
        return {
          ok: true,
          simulated: true,
          output: { text: "" },
          audit: { path: input.path },
        };
      }

      const fullPath = resolveWithinRoot(workspaceRoot, input.path);
      const text = await readFile(fullPath, "utf8");

      return {
        ok: true,
        simulated: false,
        output: { text },
        audit: { path: input.path },
      };
    },
  };
}

export function createWriteTextOperation(
  workspaceRoot: string,
): RegisteredOperation<WriteTextInput, { path: string; bytesWritten: number }> {
  return {
    metadata: {
      id: "fs.write_text",
      namespace: "fs",
      description: "Write UTF-8 text within the workspace boundary",
      inputSchema: {
        type: "object",
        description: "Write request",
        properties: {
          path: { type: "string", description: "Path relative to workspace root", required: true },
          text: { type: "string", description: "UTF-8 content", required: true },
          overwrite: { type: "boolean", description: "Allow replacing an existing file" },
        },
      },
      outputSchema: {
        type: "object",
        description: "Write result",
        properties: {
          path: { type: "string", description: "Resolved path" },
          bytesWritten: { type: "number", description: "Byte length persisted" },
        },
      },
      sideEffects: "write",
      destructiveness: "low",
      requiredCapabilities: [{ capability: "filesystem.write" }],
      trustBoundaries: ["workspace"],
      dryRunSupported: true,
      approval: {
        defaultPolicy: "require_approval",
        reason: "Filesystem writes mutate workspace state",
      },
      auditLabels: ["builtin", "fs"],
    },
    async invoke(input, context) {
      const fullPath = resolveWithinRoot(workspaceRoot, input.path);
      const bytes = Buffer.byteLength(input.text, "utf8");

      if (!context.dryRun) {
        await ensureDir(dirname(fullPath));
        await writeFile(fullPath, input.text, {
          encoding: "utf8",
          flag: input.overwrite ? "w" : "wx",
        });
      }

      return {
        ok: true,
        simulated: !!context.dryRun,
        output: {
          path: fullPath,
          bytesWritten: context.dryRun ? 0 : bytes,
        },
        audit: {
          path: input.path,
          overwrite: !!input.overwrite,
          bytes,
        },
      };
    },
  };
}

export function createHttpFetchOperation(): RegisteredOperation<{
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}> {
  return {
    metadata: {
      id: "http.fetch",
      namespace: "http",
      description: "Perform a structured HTTP request",
      inputSchema: {
        type: "object",
        description: "HTTP request",
        properties: {
          url: { type: "string", description: "Absolute URL", required: true },
          method: { type: "string", description: "HTTP method" },
          headers: { type: "object", description: "Request headers" },
          body: { type: "string", description: "Request body" },
        },
      },
      outputSchema: {
        type: "object",
        description: "HTTP response",
        properties: {
          status: { type: "number", description: "HTTP status" },
          headers: { type: "object", description: "Response headers" },
          body: { type: "string", description: "Response body text" },
        },
      },
      sideEffects: "external",
      destructiveness: "low",
      requiredCapabilities: [{ capability: "network.http" }],
      trustBoundaries: ["network", "third_party"],
      dryRunSupported: true,
      approval: {
        defaultPolicy: "require_approval",
        reason: "Network calls may cross trust boundaries",
      },
      auditLabels: ["builtin", "http"],
    },
    async invoke(input, context) {
      if (context.dryRun) {
        return {
          ok: true,
          simulated: true,
          output: {
            status: 0,
            headers: {},
            body: "",
          },
          audit: {
            method: (input.method ?? "GET").toUpperCase(),
            url: input.url,
          },
        };
      }

      const init: RequestInit = {
        method: input.method ?? "GET",
        ...(input.headers ? { headers: input.headers } : {}),
        ...(input.body ? { body: input.body } : {}),
      };
      const response = await fetch(input.url, init);

      const body = await response.text();
      const headers: Record<string, string> = {};
      response.headers.forEach((value, key) => {
        headers[key] = value;
      });

      return {
        ok: true,
        simulated: false,
        output: {
          status: response.status,
          headers,
          body,
        },
        audit: {
          method: (input.method ?? "GET").toUpperCase(),
          url: input.url,
        },
      };
    },
  };
}

export function createJsonQueryOperation(
  workspaceRoot: string,
): RegisteredOperation<JsonQueryInput, { value: unknown; found: boolean }> {
  return {
    metadata: {
      id: "data.json_query",
      namespace: "data",
      description: "Select structured JSON data from a file or inline JSON",
      inputSchema: {
        type: "object",
        description: "JSON query request",
        properties: {
          path: { type: "string", description: "Dot path or array indexes" },
          filePath: { type: "string", description: "Workspace-relative JSON file path" },
          json: { type: "string", description: "Inline JSON document" },
        },
      },
      outputSchema: {
        type: "object",
        description: "Selected JSON fragment",
        properties: {
          value: { type: "object", description: "Selected value" },
          found: { type: "boolean", description: "Whether the path resolved to a value" },
        },
      },
      sideEffects: "read",
      destructiveness: "none",
      requiredCapabilities: [{ capability: "data.json.read" }],
      trustBoundaries: ["workspace"],
      dryRunSupported: true,
      approval: { defaultPolicy: "allow" },
      auditLabels: ["builtin", "data"],
    },
    async invoke(input, context) {
      assertCondition(
        !!input.filePath || !!input.json,
        "JSON query requires filePath or json",
        "ERR_JSON_QUERY_SOURCE",
      );
      assertCondition(
        !(input.filePath && input.json),
        "JSON query accepts either filePath or json, not both",
        "ERR_JSON_QUERY_SOURCE",
      );

      let raw = input.json ?? "";
      if (input.filePath) {
        const fullPath = resolveWithinRoot(workspaceRoot, input.filePath);
        raw = context.dryRun ? "{}" : await readFile(fullPath, "utf8");
      }

      const parsed = JSON.parse(raw) as unknown;
      const selected = selectJsonValue(parsed, parseJsonPath(input.path));

      return {
        ok: true,
        simulated: !!context.dryRun,
        output: {
          value: selected ?? null,
          found: selected !== undefined,
        },
        audit: {
          source: input.filePath ? "file" : "inline",
          path: input.path ?? "",
        },
      };
    },
  };
}

export function createSqliteQueryOperation(
  sessionStore: FileSessionStore,
): RegisteredOperation<
  SqliteQueryInput,
  {
    rows?: Record<string, unknown>[];
    row?: Record<string, unknown> | null;
    changes?: number;
    lastInsertRowid?: number;
  }
> {
  return {
    metadata: {
      id: "sqlite.query",
      namespace: "sqlite",
      description: "Execute structured SQL against a session-scoped SQLite database",
      inputSchema: {
        type: "object",
        description: "SQLite request",
        properties: {
          database: { type: "string", description: "Logical database name", required: true },
          sql: { type: "string", description: "SQL statement", required: true },
          params: {
            type: "array",
            description: "Positional parameters",
            items: { type: "string", description: "Scalar parameter" },
          },
          mode: {
            type: "string",
            description: "Execution mode",
            enum: ["run", "get", "all"],
          },
        },
      },
      outputSchema: {
        type: "object",
        description: "SQLite response",
        properties: {
          rows: { type: "array", description: "Selected rows", items: { type: "object", description: "Row" } },
          row: { type: "object", description: "Single selected row" },
          changes: { type: "number", description: "Rows changed" },
          lastInsertRowid: { type: "number", description: "Last insert row id" },
        },
      },
      sideEffects: "mixed",
      destructiveness: "low",
      requiredCapabilities: [{ capability: "database.sqlite" }],
      trustBoundaries: ["workspace"],
      dryRunSupported: true,
      approval: {
        defaultPolicy: "allow",
        reason: "Session-local SQLite is contained inside ash state",
      },
      auditLabels: ["builtin", "sqlite"],
    },
    async invoke(input, context) {
      const database = sanitizeDatabaseName(input.database);
      const dbDir = join(sessionStore.sessionRoot(context.sessionId), "sqlite");
      const dbPath = join(dbDir, `${database}.db`);
      const mode = input.mode ?? "all";

      if (context.dryRun) {
        return {
          ok: true,
          simulated: true,
          output: mode === "run" ? { changes: 0, lastInsertRowid: 0 } : mode === "get" ? { row: null } : { rows: [] },
          audit: {
            database,
            mode,
          },
        };
      }

      await ensureDir(dbDir);
      const db = new DatabaseSync(dbPath);

      try {
        const statement = db.prepare(input.sql);
        const params = input.params ?? [];

        if (mode === "run") {
          const result = statement.run(...params);
          return {
            ok: true,
            simulated: false,
            output: {
              changes: Number(result.changes),
              lastInsertRowid: Number(result.lastInsertRowid),
            },
            audit: {
              database,
              mode,
            },
          };
        }

        if (mode === "get") {
          return {
            ok: true,
            simulated: false,
            output: {
              row: (statement.get(...params) as Record<string, unknown> | undefined) ?? null,
            },
            audit: {
              database,
              mode,
            },
          };
        }

        return {
          ok: true,
          simulated: false,
          output: {
            rows: statement.all(...params) as Record<string, unknown>[],
          },
          audit: {
            database,
            mode,
          },
        };
      } finally {
        db.close();
      }
    },
  };
}

export function createKvGetOperation(sessionStore: FileSessionStore): RegisteredOperation<{ key: string }> {
  return {
    metadata: {
      id: "session.kv_get",
      namespace: "session",
      description: "Read a small shared key from session state",
      inputSchema: {
        type: "object",
        description: "Session key read",
        properties: {
          key: { type: "string", description: "Key name", required: true },
        },
      },
      outputSchema: {
        type: "object",
        description: "Key value",
        properties: {
          value: { type: "string", description: "Stored value" },
        },
      },
      sideEffects: "read",
      destructiveness: "none",
      requiredCapabilities: [{ capability: "session.read" }],
      trustBoundaries: ["workspace"],
      dryRunSupported: true,
      approval: { defaultPolicy: "allow" },
      auditLabels: ["builtin", "session"],
    },
    async invoke(input, context) {
      const kv = await sessionStore.readKv(context.sessionId);

      return {
        ok: true,
        simulated: !!context.dryRun,
        output: { value: kv[input.key] ?? "" },
        audit: { key: input.key },
      };
    },
  };
}

export function createKvSetOperation(sessionStore: FileSessionStore): RegisteredOperation<{
  key: string;
  value: string;
}> {
  return {
    metadata: {
      id: "session.kv_set",
      namespace: "session",
      description: "Write a small shared key into session state",
      inputSchema: {
        type: "object",
        description: "Session key write",
        properties: {
          key: { type: "string", description: "Key name", required: true },
          value: { type: "string", description: "Stored value", required: true },
        },
      },
      outputSchema: {
        type: "object",
        description: "Write result",
        properties: {
          stored: { type: "boolean", description: "Whether the value was persisted" },
        },
      },
      sideEffects: "write",
      destructiveness: "low",
      requiredCapabilities: [{ capability: "session.write" }],
      trustBoundaries: ["workspace"],
      dryRunSupported: true,
      approval: { defaultPolicy: "allow" },
      auditLabels: ["builtin", "session"],
    },
    async invoke(input, context) {
      if (!context.dryRun) {
        const kv = await sessionStore.readKv(context.sessionId);
        kv[input.key] = input.value;
        await sessionStore.writeKv(context.sessionId, kv, context.leaseId, context.attachmentId);
      }

      return {
        ok: true,
        simulated: !!context.dryRun,
        output: { stored: !context.dryRun },
        audit: { key: input.key },
      };
    },
  };
}
