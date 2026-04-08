#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import { isAbsolute, resolve } from "node:path";
import { completionHint, installCompletion, renderCompletion } from "./install/completion.js";
import { loadInstallConfig, applyRuntimeDefaults } from "./install/config.js";
import { collectDoctorReport } from "./install/doctor.js";
import { readPathAdvice, releaseAssetBasename, releaseChecksumBasename, resolveInstallPaths } from "./install/paths.js";
import { runInitWizard } from "./install/wizard.js";
import type { ApprovalBrokerMode } from "./models/policy.js";
import type { DetectedShell } from "./install/types.js";
import { AshError } from "./util/errors.js";

type ParsedArgs = {
  positionals: string[];
  flags: Record<string, string | boolean>;
};

function parseArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token) {
      continue;
    }
    if (!token.startsWith("--")) {
      positionals.push(token);
      continue;
    }

    const key = token.slice(2);
    const next = argv[index + 1];
    if (!next || next.startsWith("--")) {
      flags[key] = true;
      continue;
    }

    flags[key] = next;
    index += 1;
  }

  return { positionals, flags };
}

function requireFlag(flags: ParsedArgs["flags"], key: string): string {
  const value = flags[key];
  if (typeof value !== "string" || value.length === 0) {
    throw new AshError(`Missing required flag --${key}`, "ERR_CLI_FLAG", { key });
  }
  return value;
}

function optionalApprovalMode(flags: ParsedArgs["flags"]): ApprovalBrokerMode | undefined {
  const value = flags["approval-mode"];
  return typeof value === "string" ? (value as ApprovalBrokerMode) : undefined;
}

async function runtimeFor(flags: ParsedArgs["flags"]) {
  const { createExampleRuntime } = await import("./runtime/create-runtime.js");
  const paths = await resolveInstallPaths();
  const config = await loadInstallConfig(paths.configFile);
  const cwd = process.cwd();
  const runtimeDefaults = applyRuntimeDefaults(config, {
    cwd,
    approvalMode: optionalApprovalMode(flags),
    isolationMode: typeof flags["isolation-mode"] === "string" ? (flags["isolation-mode"] as "permissive" | "workspace-only-local") : undefined,
  });
  const isolationMode = typeof flags["isolation-mode"] === "string" ? flags["isolation-mode"] : undefined;
  return createExampleRuntime({
    cwd,
    stateRoot: runtimeDefaults.stateRoot,
    approvalMode: { mode: runtimeDefaults.approvalMode },
    isolation: { mode: runtimeDefaults.isolationMode },
    ...(typeof isolationMode === "string" ? { isolation: { mode: isolationMode as "permissive" | "workspace-only-local" } } : {}),
  });
}

function print(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function stringFlag(flags: ParsedArgs["flags"], key: string): string | undefined {
  const value = flags[key];
  return typeof value === "string" ? value : undefined;
}

function installPathFlags(flags: ParsedArgs["flags"]): {
  shell?: DetectedShell;
  configRoot?: string;
  dataRoot?: string;
  cacheRoot?: string;
  binDir?: string;
} {
  const shell = stringFlag(flags, "shell");
  const configRoot = stringFlag(flags, "config-root");
  const dataRoot = stringFlag(flags, "data-root");
  const cacheRoot = stringFlag(flags, "cache-root");
  const binDir = stringFlag(flags, "bin-dir");
  return {
    ...(shell ? { shell: shell as DetectedShell } : {}),
    ...(configRoot ? { configRoot } : {}),
    ...(dataRoot ? { dataRoot } : {}),
    ...(cacheRoot ? { cacheRoot } : {}),
    ...(binDir ? { binDir } : {}),
  };
}

function usage(): string {
  return [
    "ash v0.3 CLI",
    "",
    "Commands:",
    "  version",
    "  init [--yes] [--force] [--approval-mode <mode>] [--isolation-mode <mode>]",
    "  install paths [--shell <shell>] [--bin-dir <dir>]",
    "  install doctor [--shell <shell>] [--bin-dir <dir>]",
    "  completion print [--shell <shell>]",
    "  completion install [--shell <shell>]",
    "  workspace show",
    "  operations list",
    "  policy explain --agent <agentId> --operation <operationId> [--path <path>] [--url <url>] [--method <method>]",
    "  operation explain --session <sessionId> --agent <agentId> [--attachment <attachmentId>] --operation <operationId> --input <json>",
    "  agent inspect --session <sessionId> --agent <agentId> [--attachment <attachmentId>]",
    "  session create [--attach <agentId>]",
    "  session resume --session <sessionId>",
    "  session attach --session <sessionId> --agent <agentId>",
    "  session detach --session <sessionId> --attachment <attachmentId> [--reason <reason>]",
    "  session lease acquire --session <sessionId> --attachment <attachmentId> [--reason <reason>]",
    "  session lease release --session <sessionId> --lease <leaseId>",
    "  session inspect --session <sessionId>",
    "  adapter project --session <sessionId> --agent <agentId>",
    "  run --session <sessionId> --agent <agentId> [--attachment <attachmentId>] --operation <operationId> --input <json> [--dry-run]",
    "  flow handoff [--approval-mode <mode>]",
    "  flow contention [--approval-mode <mode>]",
  ].join("\n");
}

async function main(): Promise<void> {
  const parsed = parseArgs(process.argv.slice(2));
  const [command, subcommand] = parsed.positionals;

  if (!command) {
    process.stdout.write(`${usage()}\n`);
    return;
  }

  if (command === "version") {
    print({ version: "0.3.0" });
    return;
  }

  if (command === "init") {
    const approvalMode = optionalApprovalMode(parsed.flags);
    const isolationMode = stringFlag(parsed.flags, "isolation-mode");
    const workspaceStateDirName = stringFlag(parsed.flags, "workspace-state-dir");
    const pathFlags = installPathFlags(parsed.flags);
    const installCompletions =
      parsed.flags["install-completions"] === true
        ? true
        : parsed.flags["skip-completions"] === true
          ? false
          : undefined;
    print(
      await runInitWizard({
        yes: parsed.flags.yes === true,
        force: parsed.flags.force === true,
        ...pathFlags,
        ...(approvalMode ? { approvalMode } : {}),
        ...(isolationMode ? { isolationMode: isolationMode as "permissive" | "workspace-only-local" } : {}),
        ...(workspaceStateDirName ? { workspaceStateDirName } : {}),
        ...(typeof installCompletions === "boolean" ? { installCompletions } : {}),
      }),
    );
    return;
  }

  if (command === "install" && subcommand === "paths") {
    const paths = await resolveInstallPaths(installPathFlags(parsed.flags));
    const pathAdvice = await readPathAdvice(paths);
    print({
      ...paths,
      pathAdvice,
      releaseArtifacts: {
        asset: releaseAssetBasename("0.3.0", paths.platform, paths.arch),
        checksum: releaseChecksumBasename("0.3.0", paths.platform, paths.arch),
      },
    });
    return;
  }

  if (command === "install" && subcommand === "doctor") {
    print(await collectDoctorReport(installPathFlags(parsed.flags)));
    return;
  }

  if (command === "completion" && subcommand === "print") {
    const paths = await resolveInstallPaths(installPathFlags(parsed.flags));
    process.stdout.write(`${renderCompletion(paths.shell)}\n`);
    return;
  }

  if (command === "completion" && subcommand === "install") {
    const paths = await resolveInstallPaths(installPathFlags(parsed.flags));
    const target = await installCompletion(paths);
    print({
      shell: paths.shell,
      target,
      hint: completionHint(paths),
    });
    return;
  }

  const { workspace, kernel } = await runtimeFor(parsed.flags);

  if (command === "workspace" && subcommand === "show") {
    print(workspace);
    return;
  }

  if (command === "operations" && subcommand === "list") {
    print(
      kernel.listOperations().map((operation) => ({
        id: operation.metadata.id,
        description: operation.metadata.description,
        destructiveness: operation.metadata.destructiveness,
        capabilities: operation.metadata.requiredCapabilities.map((capability) => capability.capability),
        dryRunSupported: operation.metadata.dryRunSupported,
      })),
    );
    return;
  }

  if (command === "policy" && subcommand === "explain") {
    const agentId = requireFlag(parsed.flags, "agent");
    const operationId = requireFlag(parsed.flags, "operation");
    const path = parsed.flags.path;
    const url = parsed.flags.url;
    const method = parsed.flags.method;
    print(
      kernel.explainPolicy(operationId, agentId, {
        ...(typeof path === "string" ? { paths: [path] } : {}),
        ...(typeof url === "string" ? { httpUrls: [url] } : {}),
        ...(typeof method === "string" ? { httpMethod: method } : {}),
      }),
    );
    return;
  }

  if (command === "operation" && subcommand === "explain") {
    const sessionId = requireFlag(parsed.flags, "session");
    const agentId = requireFlag(parsed.flags, "agent");
    const operationId = requireFlag(parsed.flags, "operation");
    const input = JSON.parse(requireFlag(parsed.flags, "input")) as unknown;
    const attachmentId = typeof parsed.flags.attachment === "string" ? parsed.flags.attachment : undefined;
    print(
      await kernel.explainInvocation({
        operationId,
        input,
        context: {
          workspaceId: workspace.id,
          sessionId,
          agentId,
          ...(attachmentId ? { attachmentId } : {}),
          targets: deriveTargets(operationId, input),
        },
      }),
    );
    return;
  }

  if (command === "agent" && subcommand === "inspect") {
    const sessionId = requireFlag(parsed.flags, "session");
    const agentId = requireFlag(parsed.flags, "agent");
    const attachmentId = typeof parsed.flags.attachment === "string" ? parsed.flags.attachment : undefined;
    const operations = await Promise.all(
      kernel.listOperations().map(async (operation) => ({
        id: operation.metadata.id,
        explanation: await kernel.explainInvocation({
          operationId: operation.metadata.id,
          input: sampleInputForOperation(operation.metadata.id),
          context: {
            workspaceId: workspace.id,
            sessionId,
            agentId,
            ...(attachmentId ? { attachmentId } : {}),
            targets: deriveTargets(operation.metadata.id, sampleInputForOperation(operation.metadata.id)),
          },
        }),
      })),
    );
    print({
      agentId,
      attachmentId,
      operations,
    });
    return;
  }

  if (command === "session" && subcommand === "create") {
    const session = await kernel.createSession();
    const attachAgentId = parsed.flags.attach;
    if (typeof attachAgentId === "string") {
      const attachment = await kernel.attachWorkspaceAgent(session.id, attachAgentId);
      print({ sessionId: session.id, attachmentId: attachment.attachmentId });
      return;
    }

    print({ sessionId: session.id });
    return;
  }

  if (command === "session" && subcommand === "resume") {
    const sessionId = requireFlag(parsed.flags, "session");
    await kernel.resumeSession(sessionId);
    print(await kernel.describeSession(sessionId));
    return;
  }

  if (command === "session" && subcommand === "attach") {
    const sessionId = requireFlag(parsed.flags, "session");
    const agentId = requireFlag(parsed.flags, "agent");
    print(await kernel.attachWorkspaceAgent(sessionId, agentId));
    return;
  }

  if (command === "session" && subcommand === "detach") {
    const sessionId = requireFlag(parsed.flags, "session");
    const attachmentId = requireFlag(parsed.flags, "attachment");
    const reason = typeof parsed.flags.reason === "string" ? parsed.flags.reason : undefined;
    print(await kernel.detachAttachment(sessionId, attachmentId, reason));
    return;
  }

  if (command === "session" && subcommand === "lease") {
    const leaseCommand = parsed.positionals[2];
    if (leaseCommand === "acquire") {
      const sessionId = requireFlag(parsed.flags, "session");
      const attachmentId = requireFlag(parsed.flags, "attachment");
      const reason = typeof parsed.flags.reason === "string" ? parsed.flags.reason : "writer lease acquired";
      print(await kernel.acquireWriteLease(sessionId, attachmentId, reason));
      return;
    }

    if (leaseCommand === "release") {
      const sessionId = requireFlag(parsed.flags, "session");
      const leaseId = requireFlag(parsed.flags, "lease");
      print(await kernel.releaseLease(sessionId, leaseId));
      return;
    }
  }

  if (command === "session" && subcommand === "inspect") {
    print(await kernel.describeSession(requireFlag(parsed.flags, "session")));
    return;
  }

  if (command === "adapter" && subcommand === "project") {
    const sessionId = requireFlag(parsed.flags, "session");
    const agentId = requireFlag(parsed.flags, "agent");
    const projection = await kernel.describeProjection(sessionId, agentId);
    await kernel.projectAgent(sessionId, agentId);
    print({
      adapterId: projection.adapterId,
      diagnostics: projection.diagnostics,
      warnings: projection.warnings,
      bootstrap: projection.bootstrap,
    });
    return;
  }

  if (command === "run") {
    const sessionId = requireFlag(parsed.flags, "session");
    const agentId = requireFlag(parsed.flags, "agent");
    const operationId = requireFlag(parsed.flags, "operation");
    const input = JSON.parse(requireFlag(parsed.flags, "input")) as unknown;
    const attachmentId = typeof parsed.flags.attachment === "string" ? parsed.flags.attachment : undefined;
    print(
      await kernel.invoke({
        operationId,
        input,
        context: {
          workspaceId: workspace.id,
          sessionId,
          agentId,
          ...(attachmentId ? { attachmentId } : {}),
          dryRun: parsed.flags["dry-run"] === true,
          targets: deriveTargets(operationId, input),
        },
      }),
    );
    return;
  }

  if (command === "flow" && subcommand === "handoff") {
    const session = await kernel.createSession();
    const firstAgentId = workspace.agents[0]?.id ?? "codex-primary";
    const secondAgentId = workspace.agents[1]?.id ?? "readonly-reviewer";
    const firstAttachment = await kernel.attachWorkspaceAgent(session.id, firstAgentId);
    const writerLease = await kernel.acquireWriteLease(session.id, firstAttachment.attachmentId, "primary agent editing session");

    const allowed = await kernel.invoke({
      operationId: "fs.read_text",
      input: { path: "README.md" },
      context: {
        workspaceId: workspace.id,
        sessionId: session.id,
        agentId: firstAgentId,
        attachmentId: firstAttachment.attachmentId,
        targets: { filesystemPaths: [`${workspace.root}/README.md`] },
      },
    });

    const approvalTriggered = await kernel.invoke({
      operationId: "shell.exec",
      input: { command: "pwd" },
      context: {
        workspaceId: workspace.id,
        sessionId: session.id,
        agentId: firstAgentId,
        attachmentId: firstAttachment.attachmentId,
      },
    });

    await kernel.releaseLease(session.id, writerLease.leaseId);
    await kernel.detachAttachment(session.id, firstAttachment.attachmentId, "handoff");
    const secondAttachment = await kernel.attachWorkspaceAgent(session.id, secondAgentId);
    await kernel.projectAgent(session.id, secondAgentId);
    const described = await kernel.describeSession(session.id);

    print({
      flowId: randomUUID(),
      sessionId: session.id,
      firstAttachmentId: firstAttachment.attachmentId,
      secondAttachmentId: secondAttachment.attachmentId,
      writerLeaseId: writerLease.leaseId,
      allowedOperation: allowed.audit,
      approvalOperation: approvalTriggered.audit,
      history: described.inspection.lineage.map((event) => ({
        kind: event.kind,
        at: event.at,
        message: event.message,
      })),
    });
    return;
  }

  if (command === "flow" && subcommand === "contention") {
    const session = await kernel.createSession();
    const firstAttachment = await kernel.attachWorkspaceAgent(session.id, workspace.agents[0]?.id ?? "codex-primary");
    const secondAttachment = await kernel.attachWorkspaceAgent(session.id, workspace.agents[2]?.id ?? "cursor-observer");
    const writerLease = await kernel.acquireWriteLease(session.id, firstAttachment.attachmentId, "primary editing");

    let error: unknown;
    try {
      await kernel.invoke({
        operationId: "fs.write_text",
        input: { path: "contention.txt", text: "blocked", overwrite: true },
        context: {
          workspaceId: workspace.id,
          sessionId: session.id,
          agentId: secondAttachment.agentId,
          attachmentId: secondAttachment.attachmentId,
          targets: { filesystemPaths: [`${workspace.root}/contention.txt`] },
        },
      });
    } catch (inner) {
      error = inner;
    }

    const described = await kernel.describeSession(session.id);
    print({
      sessionId: session.id,
      writerLeaseId: writerLease.leaseId,
      error: error instanceof Error ? error.message : String(error),
      activeWriterLease: described.inspection.concurrency.activeWriterLease,
      contentions: described.inspection.contentions,
    });
    return;
  }

  process.stdout.write(`${usage()}\n`);
}

function deriveTargets(operationId: string, input: unknown): {
  filesystemPaths?: string[];
  httpUrls?: string[];
  httpMethod?: string;
} {
  const resolveFileTarget = (path: string): string => (isAbsolute(path) ? path : resolve(process.cwd(), path));

  if (operationId === "fs.read_text" || operationId === "fs.write_text") {
    const value = input as { path?: string };
    return typeof value.path === "string" ? { filesystemPaths: [resolveFileTarget(value.path)] } : {};
  }

  if (operationId === "data.json_query") {
    const value = input as { filePath?: string };
    return typeof value.filePath === "string"
      ? { filesystemPaths: [resolveFileTarget(value.filePath)] }
      : {};
  }

  if (operationId === "http.fetch") {
    const value = input as { url?: string; method?: string };
    return {
      ...(typeof value.url === "string" ? { httpUrls: [value.url] } : {}),
      ...(typeof value.method === "string" ? { httpMethod: value.method } : {}),
    };
  }

  return {};
}

function sampleInputForOperation(operationId: string): unknown {
  switch (operationId) {
    case "shell.exec":
      return { command: "pwd" };
    case "fs.read_text":
      return { path: "README.md" };
    case "fs.write_text":
      return { path: "agent-inspect.txt", text: "sample", overwrite: true };
    case "data.json_query":
      return { json: "{\"hello\":{\"value\":1}}", path: "hello.value" };
    case "http.fetch":
      return { url: "https://example.com", method: "GET" };
    case "sqlite.query":
      return { database: "agent", sql: "select 1 as value", mode: "get" };
    case "session.kv_get":
      return { key: "sample" };
    case "session.kv_set":
      return { key: "sample", value: "value" };
    default:
      return {};
  }
}

main().catch((error) => {
  if (error instanceof AshError) {
    print({
      error: error.message,
      code: error.code,
      details: error.details ?? {},
    });
    process.exitCode = 1;
    return;
  }

  print({
    error: error instanceof Error ? error.message : String(error),
  });
  process.exitCode = 1;
});
