# ash

ash is a local-first kernel for coding agents. It is infrastructure, not another opinionated agent loop.

## Install

ash now ships with a thin GitHub bootstrap installer plus ash-native first-run setup.

Interactive source install from GitHub:

```bash
curl -fsSL https://raw.githubusercontent.com/kcodes0/ash/main/scripts/install.sh | sh -s -- --repo kcodes0/ash
```

If you are installing from a tagged release and the matching release bundle exists, prefer:

```bash
curl -fsSL https://raw.githubusercontent.com/kcodes0/ash/main/scripts/install.sh | sh -s -- --repo kcodes0/ash --version 0.3.0
```

Current installer contract:

- Supported host platforms: macOS and Linux
- Supported architectures: `x64`, `arm64`
- Runtime requirement: Node.js 20 or newer
- Installed executable: `ash` shell shim on the user PATH
- First-run setup: `ash init` writes user config and optional completions

Detailed install, upgrade, uninstall, non-interactive, and release-layout guidance lives in [`INSTALL.md`](./INSTALL.md).

## Architectural Thesis

ash is a persistent, sandboxed, capability-aware runtime substrate that other agents enter and operate inside. Its job is to provide durable workspace execution, capability enforcement, approvals, persistence, structured operations, and agent-specific projection. Its job is not to out-plan the hosted agent.

## v0.2 Addendum

v0.2 strengthens the original kernel prototype without changing the thesis.

What changed:

- Approval routing is now a real local subsystem instead of a placeholder policy outcome.
- Session persistence now models resumable multi-agent attachments and lineage, not just a flat session header.
- Adapters now project a richer, explicit contract: capabilities, artifacts, bootstrap instructions, environment, warnings, and diagnostics.
- The execution surface now includes additional structured primitives that prove the kernel model on reads, writes, data selection, and session-scoped SQLite.
- A small CLI and real tests make the system operable and falsifiable.

What did not change:

- ash is still infrastructure for agents, not an agent loop.
- Canonical ash workspace config is still the source of truth.
- Generated per-agent artifacts are still one-way, disposable projections.
- Policy and approval are still first-class and capability-oriented.

## v0.3 Addendum

v0.3 is a hardening pass. It does not broaden ash into a larger platform. It makes ash more truthful where v0.2 was still partially descriptive.

Chosen isolation model:

- `permissive`
- `workspace-only-local`

`workspace-only-local` is the real local backend. It enforces child-process cwd confinement to the declared workspace root, narrows child-process environment variables to an explicit allowlist plus ash-injected keys, and returns an explicit allow/deny process plan for `shell.exec`.

It does not guarantee:

- Container isolation
- Syscall filtering
- Kernel sandboxing
- Mount namespaces
- Protection if callers bypass ash and spawn processes directly

Chosen concurrency model:

- Session-wide `single-writer-multi-reader`

This means:

- Read-only inspection stays available while a writer lease is active.
- Write, process, and external-mutate operations require the active writer lease to belong to the invoking attachment.
- If another attachment holds the writer lease, ash denies the operation and logs a durable contention event.
- The lock holder, contention history, and lease history are inspectable session state, not hidden runtime state.

v0.3 also strengthens adapter diagnostics so ash can say which concepts projected cleanly, which degraded, and which remained unsupported in each target adapter.

ash is:

- A kernel for agent workspaces.
- A canonical source of truth for workspace state, policy, and operations.
- A persistence layer for resumable, inspectable agent sessions.
- An adapter host that projects one internal model into many external agent environments.

ash is not:

- A standalone coding agent with a grand planning loop.
- A bidirectional config sync system.
- A giant standard library of ad hoc tools.
- A framework that assumes one preferred agent vendor.

## Component Diagram In Prose

### Kernel

The kernel owns the runtime contract. It exposes capability-bearing operations, invokes them through a policy gate, logs outcomes, supports dry-run, and mediates access to the workspace boundary. The kernel should remain small: execution surfaces, operation metadata, dispatch, and audit.

### Policy Engine

The policy engine evaluates whether an attached agent may invoke an operation in a workspace. It reasons over capabilities, not raw tool names. Policies can be defined at workspace scope and specialized per agent. Rules can allow, deny, or require approval, and they can target operation ids, capability patterns, path scopes, HTTP methods, and trust-boundary metadata.

### Approval Broker

The approval broker is the local-first transport for policy decisions that land in `require_approval`. It receives a structured approval request, derives a stable fingerprint, checks explicit approval rules, optionally replays recorded decisions, and then either auto-approves, auto-denies, or prompts on the terminal. Every request and decision is durably logged as JSONL.

### Session Store

The session store persists the durable room that agents inhabit. It stores canonical workspace snapshots, resumable session state, per-agent attachment leases, approval history, operation logs, lineage events, generated projection roots, structured checkpoints, and small key-value state. A session can be paused, resumed, inspected, or shared with another agent that receives different grants.

### Extension System

The extension system allows new namespaces of operations, new capability classes, new persistence artifacts, and new adapter projections without mutating core code. Extensions register declaratively and are introspectable. The kernel loads manifests, validates collisions and capability declarations, and mounts extension contributions into the workspace.

### Agent Adapters

Adapters project ash's canonical workspace model into specific agent ecosystems. They are one-way generators. They take a workspace, an attached agent view, and a target adapter id, then emit bootstrap artifacts for that agent. Generated files are disposable and regenerable because ash remains the source of truth.

## Canonical Workspace Schema

The canonical schema is defined in [`src/models/workspace.ts`](./src/models/workspace.ts). Example fields:

- `workspace.id`: Stable workspace identifier.
- `workspace.root`: Filesystem boundary for agent-visible project state.
- `workspace.stateRoot`: Durable ash-owned persistence directory.
- `workspace.policy`: Default workspace policy rules.
- `workspace.approval`: Local approval broker mode and operator defaults.
- `workspace.operations`: Explicit operation registry entries or extension references.
- `workspace.skills`: Lazy-loadable skill references and docs.
- `workspace.services`: Declared outbound service proxies and credentials references.
- `workspace.agents`: Per-agent attachments with overrides and generated projections.
- `workspace.extensions`: Installed extension manifests.

See [`src/examples/example-workspace.ts`](./src/examples/example-workspace.ts) for a concrete example.

## Operation And Capability Metadata

Operations are capability-bearing actions, not bare tool calls. The metadata schema in [`src/models/operation.ts`](./src/models/operation.ts) includes:

- Stable id and namespace.
- Human-readable description.
- Input and output schema descriptors.
- Side-effect class and destructiveness class.
- Required capabilities.
- Optional approval hints.
- Trust-boundary metadata.
- Audit fields.
- Dry-run support.

Capabilities are structured identifiers with optional resource scoping such as filesystem paths, domains, HTTP verbs, or service names. The policy engine matches capability patterns against operation requirements plus invocation context.

v0.2 adds structured input validation at the kernel boundary. Operation inputs are validated against the declared schema before execution. Errors are returned with explicit codes and contextual details where possible.

## Approval Model

Approval types live in [`src/models/policy.ts`](./src/models/policy.ts) and [`src/approval/`](./src/approval/). The local broker supports:

- `auto-approve`
- `auto-deny`
- `interactive-terminal`
- `recorded-override`

Approval requests include:

- Stable request id and fingerprint
- Workspace id, session id, and agent id
- Operation id and human-readable description
- Capability class and required capability list
- Destructiveness classification
- Input summary
- Timestamp
- Dry-run support signal

The fingerprint is derived canonically and logged so identical requests can be replayed deterministically when the selected broker mode and approval rules allow it.

## Persistence Model

The session model in [`src/models/session.ts`](./src/models/session.ts) treats a workspace as a durable computational room. Persisted artifacts include:

- `workspace.json`: Captured workspace snapshot for the session.
- `session.json`: Session state, revision, active attachments, and summary.
- `attachments.json`: Durable per-agent attachment lease records.
- `lineage.jsonl`: Append-style session history for create/resume/attach/detach/projection events.
- `approvals.jsonl`: Structured approval requests and decisions.
- `operations.jsonl`: Structured operation audit log with policy and approval context.
- `checkpoints/`: Optional structured checkpoints.
- `kv.json`: Small shared session state.
- `generated/<adapter>/`: Disposable adapter projections.

The core separation is explicit:

- Workspace state: canonical definition and workspace boundary.
- Session state: resumable room metadata, revision, status, and shared state.
- Attachment state: which agent is currently attached, under which adapter, with which generated projection lineage.

## Extension Model And Lifecycle

Extensions are registered by manifest. A manifest declares metadata, namespaces, operations, capabilities, persistence needs, and optional adapter contributors. The lifecycle is:

1. Discover manifest.
2. Validate ids, namespaces, and collisions.
3. Mount declared operations and capabilities.
4. Expose extension docs lazily.
5. Contribute projection fragments during adapter generation.
6. Persist extension-local state in an ash-owned namespace.
7. Unmount by removing contributions without rewriting canonical state history.

## Adapter Interface

The adapter contract is defined in [`src/adapters/types.ts`](./src/adapters/types.ts). An adapter:

- Declares an adapter id and description.
- Accepts canonical workspace plus an attached agent view.
- Emits explicit capability projection, generated artifacts, bootstrap instructions, environment projection, compatibility warnings, and diagnostics.
- May contribute startup instructions, environment files, tool catalogs, or skill indexes.
- Must not mutate canonical workspace config directly.

This prototype includes three adapters:

- [`src/adapters/codex-adapter.ts`](./src/adapters/codex-adapter.ts)
- [`src/adapters/claude-code-adapter.ts`](./src/adapters/claude-code-adapter.ts)
- [`src/adapters/cursor-adapter.ts`](./src/adapters/cursor-adapter.ts)

## Execution Surfaces

ash still treats shell execution as one surface, not the only surface. v0.2 built-ins now include:

- `shell.exec`
- `fs.read_text`
- `fs.write_text`
- `data.json_query`
- `http.fetch`
- `sqlite.query`
- `session.kv_get`
- `session.kv_set`

Each operation goes through the same kernel path: schema validation, policy evaluation, approval when required, execution, and durable audit logging.

## CLI Surface

The local CLI is intentionally small and inspectable:

- `node dist/cli.js version`
- `node dist/cli.js init --yes`
- `node dist/cli.js install paths`
- `node dist/cli.js install doctor`
- `node dist/cli.js completion print --shell bash`
- `node dist/cli.js completion install --shell bash`
- `node dist/cli.js workspace show`
- `node dist/cli.js operations list`
- `node dist/cli.js policy explain --agent <agentId> --operation <operationId>`
- `node dist/cli.js operation explain --session <sessionId> --agent <agentId> --operation <operationId> --input '<json>'`
- `node dist/cli.js agent inspect --session <sessionId> --agent <agentId>`
- `node dist/cli.js session create --attach <agentId>`
- `node dist/cli.js session resume --session <sessionId>`
- `node dist/cli.js session attach --session <sessionId> --agent <agentId>`
- `node dist/cli.js session detach --session <sessionId> --attachment <attachmentId>`
- `node dist/cli.js session lease acquire --session <sessionId> --attachment <attachmentId>`
- `node dist/cli.js session lease release --session <sessionId> --lease <leaseId>`
- `node dist/cli.js session inspect --session <sessionId>`
- `node dist/cli.js adapter project --session <sessionId> --agent <agentId>`
- `node dist/cli.js run --session <sessionId> --agent <agentId> --operation <operationId> --input '<json>'`
- `node dist/cli.js flow handoff --approval-mode auto-approve`
- `node dist/cli.js flow contention --approval-mode auto-approve`

`session inspect` and `operation explain` now answer the v0.3 operator questions directly: active isolation mode, attached agents, current writer lease, prior approvals, contention history, generated artifacts, and the structured explanation path for an invocation.

## Example Flow

The handoff flow below exercises the main v0.3 slice:

1. Create a session and attach the first agent.
2. Acquire the writer lease for the first agent.
3. Explain a gated operation before running it.
4. Run a write and an approval-gated process operation under the same lease.
5. Inspect the session while the writer lease is active.
6. Release the lease, detach the first agent, and attach a second agent.
7. Generate disposable adapter artifacts for the second agent.

Concrete example:

```bash
npm run build
node dist/cli.js init --yes
node dist/cli.js install doctor
node dist/cli.js session create --attach codex-primary --approval-mode auto-approve
node dist/cli.js session lease acquire --session <sessionId> --attachment <attachmentId> --approval-mode auto-approve
node dist/cli.js operation explain --session <sessionId> --agent codex-primary --attachment <attachmentId> --operation shell.exec --input '{"command":"pwd"}' --approval-mode auto-approve
node dist/cli.js run --session <sessionId> --agent codex-primary --attachment <attachmentId> --operation fs.write_text --input '{"path":"note.txt","text":"hello","overwrite":true}' --approval-mode auto-approve
node dist/cli.js run --session <sessionId> --agent codex-primary --attachment <attachmentId> --operation shell.exec --input '{"command":"pwd"}' --approval-mode auto-approve
node dist/cli.js session inspect --session <sessionId> --approval-mode auto-approve
node dist/cli.js session lease release --session <sessionId> --lease <leaseId> --approval-mode auto-approve
node dist/cli.js session detach --session <sessionId> --attachment <attachmentId> --reason handoff
node dist/cli.js session attach --session <sessionId> --agent readonly-reviewer --approval-mode auto-approve
node dist/cli.js adapter project --session <sessionId> --agent readonly-reviewer --approval-mode auto-approve
```

Contention example:

```bash
node dist/cli.js flow contention --approval-mode auto-approve
```

## Implementation Status

Complete in v0.3:

- Canonical workspace, operation, policy, session, approval, and adapter models.
- Real local approval broker with replay-safe decision storage.
- Multi-agent session attachments, lineage, and inspection.
- Rich one-way adapter projection contract plus a third adapter target.
- Concept-fidelity adapter diagnostics with projected/degraded/unsupported reporting.
- Expanded structured primitives including filesystem write, JSON query, and session-scoped SQLite.
- Local CLI for lifecycle, inspection, projection, and invocation.
- Real local isolation backend with truthful child-process cwd/env mediation.
- Explicit single-writer-multi-reader concurrency with durable lease and contention history.
- Scenario-driven tests that exercise approval, isolation, concurrency, session resume, and projection regeneration.
- Automated tests across policy, approvals, sessions, adapters, CLI, and kernel integration.

Still intentionally deferred:

- Strong OS-level sandbox isolation per platform beyond the local backend.
- Secret management beyond references and service auth pointers.
- Rich schema language beyond the current lightweight structural descriptors.
- Remote or GUI approval transports.
- Path-scoped or operation-scoped locks beyond the current session-wide writer model.

## Hard Tradeoffs And Unresolved Questions

- OS sandboxing is platform-specific. The current prototype models policy strongly, but hard isolation needs different backends on macOS, Linux, and Windows.
- Approval semantics now have a local transport, but operator UX across terminals, editors, and future UIs still needs a stable cross-surface contract.
- Structured schemas need a stable language. This prototype uses lightweight descriptors; a production system should decide between JSON Schema, CUE, Zod-derived schemas, or another canonical form.
- Network policy matching can be coarse or precise. Domain-level allowlists are simple but leak nuance around redirects, ports, and DNS rebinding.
- The current concurrency model is intentionally coarse. Session-wide single-writer semantics are truthful and simple, but finer path-scoped locking may become necessary later.
- Secret projection remains intentionally thin. ash should reference secrets, not absorb a full secret manager by default.
- Adapter fidelity is a moving target. Real agent ecosystems change, so ash should treat adapters as thin, replaceable translation layers with tests.

## Engineering Report

What became more truthful in v0.3:

- `shell.exec` now goes through a real local isolation plan instead of a policy-only story.
- The active writer is explicit state, not a convention. Contentions are logged durably and surfaced in inspection.
- Inspection remains available while a writer lease is active, so operators can see the current lock instead of losing visibility.
- Invocation explanation now includes policy, approval, isolation, and concurrency influences in one structured path.
- Adapter projections now report which ash concepts projected cleanly and which degraded or remained unsupported.
- Scenario-driven tests exercise real workflows rather than isolated one-off operations.

What remains deferred:

- Cross-platform kernel-enforced sandboxing.
- Fine-grained locking beyond the session-wide writer lease.
- Secret isolation beyond references.
- Non-terminal approval transports.

Conscious tradeoffs:

- The isolation backend is intentionally modest. It narrows cwd and env and can deny process execution, but it does not claim container security.
- The concurrency model is intentionally coarse. Single-writer is easier to explain and enforce than speculative optimistic merging.
- Session metadata stays inspectable even while a writer lease is active. That favors observability over maximal conservatism.
- Adapter projections remain one-way and disposable even when that means some ash concepts cannot be represented natively in target configs.

## Prototype Layout

```text
src/
  approval/
    broker.ts
    errors.ts
    fingerprint.ts
    ledger.ts
    policy.ts
  adapters/
    claude-code-adapter.ts
    codex-adapter.ts
    cursor-adapter.ts
    shared.ts
    types.ts
  cli.ts
  examples/
    example-workspace.ts
  extensions/
    registry.ts
    types.ts
  kernel/
    builtins.ts
    kernel.ts
  models/
    capability.ts
    operation.ts
    policy.ts
    session.ts
    workspace.ts
  policy/
    engine.ts
  session/
    file-session-store.ts
  util/
    errors.ts
    format.ts
    fs.ts
  validation/
    schema.ts
    workspace.ts
  index.ts
tests/
  *.test.js
  *.test.mjs
```
