# CLI Reference

The ash CLI is an operator surface for inspection, lifecycle management, installation, and scenario flows. It is not the core kernel. The core kernel still lives in the runtime and session layers.

## Global Commands

- `ash version`
- `ash init [--yes] [--force] [--approval-mode <mode>] [--isolation-mode <mode>]`
- `ash install paths [--shell <shell>] [--bin-dir <dir>]`
- `ash install doctor [--shell <shell>] [--bin-dir <dir>]`
- `ash completion print [--shell <shell>]`
- `ash completion install [--shell <shell>]`

These commands are mostly about local setup and operator ergonomics. `init` writes ash config, `install paths` shows install locations, `install doctor` reports environment state, and the completion commands manage shell integration.

## Workspace And Runtime Inspection

- `ash workspace show`
- `ash operations list`
- `ash policy explain --agent <agentId> --operation <operationId> [--path <path>] [--url <url>] [--method <method>]`
- `ash operation explain --session <sessionId> --agent <agentId> [--attachment <attachmentId>] --operation <operationId> --input <json>`
- `ash agent inspect --session <sessionId> --agent <agentId> [--attachment <attachmentId>]`

These commands answer the basic operator questions:

- What workspace is active?
- What operations exist?
- Why would a policy rule allow, deny, or require approval?
- How would a specific invocation be interpreted?
- What can this agent currently do in this session?

`operation explain` is the better command when you need a full explanation path for a concrete invocation, because it includes policy, approval, concurrency, and isolation context.

## Session Lifecycle

- `ash session create [--attach <agentId>]`
- `ash session resume --session <sessionId>`
- `ash session attach --session <sessionId> --agent <agentId>`
- `ash session detach --session <sessionId> --attachment <attachmentId> [--reason <reason>]`
- `ash session lease acquire --session <sessionId> --attachment <attachmentId> [--reason <reason>]`
- `ash session lease release --session <sessionId> --lease <leaseId>`
- `ash session inspect --session <sessionId>`

Current session inspection includes:

- Workspace snapshot
- Session state and revision
- Active attachments
- Concurrency state
- Leases
- Contentions
- Approvals
- Generated artifacts

The lease commands are the kernel-visible concurrency surface. `single-writer-multi-reader` semantics are not just implied; they are represented in session state and contention logging.

## Adapter Projection

- `ash adapter project --session <sessionId> --agent <agentId>`

This generates the adapter-specific bootstrap bundle for the attached agent and writes ash-owned projection artifacts under the session directory. The command also updates attachment metadata with the generated root and warnings.

## Operation Execution

- `ash run --session <sessionId> --agent <agentId> [--attachment <attachmentId>] --operation <operationId> --input <json> [--dry-run]`

This is the execution path for kernel operations. It routes through:

- Input schema validation
- Policy evaluation
- Approval routing when required
- Isolation planning for subprocess-backed work
- Concurrency checks and lease enforcement
- Audit logging

If you are trying to understand why something was allowed or denied, use `operation explain` first, then `run` only if the explanation looks correct.

## Scenario Flows

- `ash flow handoff [--approval-mode <mode>]`
- `ash flow contention [--approval-mode <mode>]`

These are executable examples, not product features. They exist to prove end-to-end behavior:

- Multi-agent attach and detach
- Approved and approval-gated operations
- Writer lease acquisition and release
- Contention detection and logging
- Adapter regeneration after a handoff

## Isolation And Approval Flags

Several commands accept runtime flags that influence how the example runtime is built:

- `--approval-mode <mode>`
- `--isolation-mode <mode>`

Those are useful for local testing and inspection. They do not replace ash configuration as the canonical source of truth.

## Thin Areas

The CLI is intentionally modest:

- It is a local operator surface, not a distributed control plane.
- It does not hide kernel semantics.
- It does not synthesize policy or isolation rules.
- It does not guarantee that every command is safe to run without understanding the workspace.

