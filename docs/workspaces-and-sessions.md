# Workspaces And Sessions

This document explains the canonical ash workspace and the durable session model that lives inside it.

## Workspace

A workspace is ash's canonical execution context. It has a filesystem boundary, policy, approval settings, isolation settings, skills, services, agents, and extensions.

The schema is defined in [`src/models/workspace.ts`](../src/models/workspace.ts).

Important fields:

- `id`: stable workspace identifier
- `name`: human-readable name
- `root`: workspace filesystem root
- `stateRoot`: ash-owned durable state directory
- `policy`: default policy rules and approval policy
- `approval`: local approval broker defaults
- `isolation`: declared isolation mode and shell constraints
- `skills`: lazy-loadable skill references
- `services`: declared service proxies
- `agents`: agent definitions and adapter mappings
- `extensions`: installed extension references
- `environment`: workspace-level environment projection

The example workspace is in [`src/examples/example-workspace.ts`](../src/examples/example-workspace.ts).

## Session

A session is the durable room inside a workspace. It is resumable, inspectable, and attachable by multiple agents.

Session records are defined in [`src/models/session.ts`](../src/models/session.ts).

The session model separates three things:

- workspace state: canonical workspace definition and boundary
- session state: the durable room metadata
- attachment state: per-agent leases and generated projections

## Agent Attachment

An attachment is a durable record that connects an agent to a session.

An attachment includes:

- `attachmentId`
- `sessionId`
- `workspaceId`
- `agentId`
- `adapterId`
- `displayName`
- `status`
- lease metadata
- optional policy/capability profile
- optional generated projection root
- optional warnings

Attachments are stored durably and appear in session inspection output.

## Leases And Concurrency

ash currently uses a `single-writer-multi-reader` concurrency model:

- read-only inspection can coexist with a writer lease
- write, process, and external-mutate operations require a matching writer lease if one exists
- contention is logged and preserved

This is session-wide, not path-scoped. It is intentionally legible rather than pretending that multiple active writers are harmless.

## Session Lifecycle

The current lifecycle looks like this:

1. create a session
2. attach one or more agents
3. acquire a writer lease when mutation is needed
4. invoke operations through the kernel
5. inspect approvals, lineage, and generated artifacts
6. detach agents when they leave
7. resume the session later

The CLI exposes the main lifecycle commands:

- `ash session create`
- `ash session resume`
- `ash session attach`
- `ash session detach`
- `ash session lease acquire`
- `ash session lease release`
- `ash session inspect`

## Persistence Layout

The file-backed session store lives under the workspace state root. The current layout is simple and legible:

- `sessions/<sessionId>/workspace.json`
- `sessions/<sessionId>/session.json`
- `sessions/<sessionId>/attachments.json`
- `sessions/<sessionId>/concurrency.json`
- `sessions/<sessionId>/leases.jsonl`
- `sessions/<sessionId>/contentions.jsonl`
- `sessions/<sessionId>/lineage.jsonl`
- `sessions/<sessionId>/approvals.jsonl`
- `sessions/<sessionId>/operations.jsonl`
- `sessions/<sessionId>/kv.json`
- `sessions/<sessionId>/checkpoints/`
- `sessions/<sessionId>/generated/`

The store implementation is in [`src/session/file-session-store.ts`](../src/session/file-session-store.ts).

### What each file is for

- `workspace.json`: captured workspace snapshot for the session
- `session.json`: session status, revision, attachments, and summary
- `attachments.json`: durable attachment records
- `concurrency.json`: session concurrency state
- `leases.jsonl`: lease history
- `contentions.jsonl`: contention history
- `lineage.jsonl`: session lineage events
- `approvals.jsonl`: approval requests and decisions
- `operations.jsonl`: operation audit log
- `kv.json`: small session-scoped key-value state
- `checkpoints/`: optional structured checkpoints
- `generated/`: adapter-generated artifacts

## Inspection

Session inspection is meant to answer operational questions directly:

- what agents are attached right now
- what leases are active
- who holds the writer lease
- what approvals were recorded
- what contentions occurred
- what adapter artifacts were generated
- what the current workspace snapshot is

The inspection shape is defined in [`src/models/session.ts`](../src/models/session.ts) and returned by the session store and kernel.

## Workspace Versus Session Versus Attachment

Keep these boundaries distinct:

- workspace: canonical intent and policy
- session: durable runtime room
- attachment: a specific agent's presence inside that room

This separation is one of ash's core design choices. It lets multiple agents share the same workspace while receiving different capabilities and different generated views.

## Durability And Resume

The session store writes state locally and durably. A future agent can resume the same session later and observe:

- workspace snapshot
- previous attachments
- approval history
- lease history
- contention events
- generated artifacts
- checkpoints and key-value state

Resuming a session does not erase its history. It adds lineage.

## Practical Limits

Current session semantics do not claim:

- distributed locking
- multi-machine session sync
- transparent merge of concurrent writes
- automatic conflict resolution beyond the current lease model

The current model is intentionally simple: a legible local kernel with durable state and explicit concurrency boundaries.
