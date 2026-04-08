import { mkdir, readFile, appendFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { ApprovalDecision, ApprovalLogEntry, ApprovalRequest } from "../models/policy.js";

async function ensureParent(path: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
}

async function readJsonl<T>(path: string): Promise<T[]> {
  try {
    const raw = await readFile(path, "utf8");
    return raw
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line) as T);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }

    throw error;
  }
}

export interface ApprovalLedger {
  append(entry: ApprovalLogEntry): Promise<void>;
}

export interface ApprovalDecisionStore {
  load(fingerprint: string): Promise<ApprovalDecision | undefined>;
  save(request: ApprovalRequest, decision: ApprovalDecision): Promise<void>;
}

export class JsonlApprovalLedger implements ApprovalLedger {
  constructor(private readonly path: string) {}

  async append(entry: ApprovalLogEntry): Promise<void> {
    await ensureParent(this.path);
    await appendFile(this.path, `${JSON.stringify(entry)}\n`, "utf8");
  }
}

export class JsonlApprovalDecisionStore implements ApprovalDecisionStore {
  constructor(private readonly path: string) {}

  async load(fingerprint: string): Promise<ApprovalDecision | undefined> {
    const entries = await readJsonl<ApprovalLogEntry>(this.path);
    const match = [...entries].reverse().find(
      (entry) => entry.kind === "decision" && entry.decision?.requestFingerprint === fingerprint,
    );
    return match?.decision;
  }

  async save(request: ApprovalRequest, decision: ApprovalDecision): Promise<void> {
    await ensureParent(this.path);
    const entry: ApprovalLogEntry = {
      kind: "decision",
      request,
      decision,
      recordedAt: decision.decidedAt,
    };

    await appendFile(this.path, `${JSON.stringify(entry)}\n`, "utf8");
  }
}

export async function loadRecordedApprovalDecisions(
  path: string,
): Promise<Map<string, ApprovalDecision>> {
  const entries = await readJsonl<ApprovalLogEntry>(path);
  const map = new Map<string, ApprovalDecision>();

  for (const entry of entries) {
    if (entry.kind === "decision" && entry.decision) {
      map.set(entry.decision.requestFingerprint, entry.decision);
    }
  }

  return map;
}

export async function appendApprovalRequest(path: string, request: ApprovalRequest): Promise<void> {
  await ensureParent(path);
  const entry: ApprovalLogEntry = {
    kind: "request",
    request,
    recordedAt: request.timestamp,
  };

  await appendFile(path, `${JSON.stringify(entry)}\n`, "utf8");
}

export async function appendApprovalDecision(path: string, request: ApprovalRequest, decision: ApprovalDecision): Promise<void> {
  await ensureParent(path);
  const entry: ApprovalLogEntry = {
    kind: "decision",
    request,
    decision,
    recordedAt: decision.decidedAt,
  };

  await appendFile(path, `${JSON.stringify(entry)}\n`, "utf8");
}
