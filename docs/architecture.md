# ash Architecture

ash is a local-first kernel for coding agents. It is infrastructure for agent work, not an agent loop and not a planning system.

The implementation centers on a small set of stable runtime responsibilities:

- execute operations through a kernel boundary
- evaluate policy and approval before mutation
- persist workspace and session state durably
- project one canonical workspace model into multiple agent-specific views
- keep the local install and first-run setup inspectable

## What ash is

ash is:

- a runtime substrate for coding agents
- a policy and approval boundary
- a durable session store for resumable work
- an adapter host that generates per-agent artifacts from canonical workspace data
- a local installer and bootstrap flow for getting started quickly

## What ash is not

ash is not:

- a standalone coding agent
- a hidden planner that sits above the hosted agent
- a bidirectional config sync system
- a cloud service or remote team system
- a security product with claims it does not enforce

## Core Components

### Kernel

The kernel is the execution boundary. It owns:

- operation registration
- input validation
- policy evaluation
- approval routing
- concurrency checks
- isolation planning for shell execution
- audit logging and durable operation records
- adapter projection

The main implementation is in [`src/kernel/kernel.ts`](../src/kernel/kernel.ts).

### Policy Engine

The policy engine evaluates capability-bearing operations against workspace policy. Policies are capability-first rather than tool-first. They can allow, deny, or require approval based on operation id, capability patterns, filesystem targets, HTTP methods, agent ids, and similar metadata.

Policy structure is defined in [`src/models/policy.ts`](../src/models/policy.ts) and evaluated in [`src/policy/engine.ts`](../src/policy/engine.ts).

### Approval Broker

The approval broker handles human confirmation when policy returns `require_approval`. It supports local modes such as auto-approve, auto-deny, interactive terminal approval, and recorded overrides.

Approval requests and decisions are logged durably. See [`src/approval/`](../src/approval/).

### Isolation Backend

ash uses a local isolation backend to make execution boundaries more truthful. The current backend is intentionally narrow:

- `permissive`
- `workspace-only-local`

`workspace-only-local` confines shell execution planning to the declared workspace root and narrows the environment to an explicit allowlist. It does not claim container isolation, syscall filtering, or host-level sandboxing.

Isolation code lives in [`src/isolation/`](../src/isolation/).

### Concurrency Manager

ash models workspace sharing explicitly. The current concurrency model is `single-writer-multi-reader`:

- read operations can coexist with a writer lease
- write, process, and external-mutate operations require the active writer lease
- contention is logged durably and appears in inspection output

Concurrency code lives in [`src/concurrency/`](../src/concurrency/).

### Session Store

The session store persists the durable room that agents operate in. It stores the canonical workspace snapshot, session record, attachments, leases, approvals, operation logs, lineage, generated artifacts, checkpoints, and key-value state.

The file-backed store is implemented in [`src/session/file-session-store.ts`](../src/session/file-session-store.ts).

### Adapter System

Adapters project the canonical workspace definition into external agent ecosystems. The projection is one-way only. Generated artifacts are disposable and regenerable.

Adapter contracts and implementations live in [`src/adapters/`](../src/adapters/).

### Install and Bootstrap

The repository also includes a thin GitHub bootstrap installer and ash-native install/init commands. The shell script bootstraps the executable and hands off to ash for durable setup.

Installer code lives in [`scripts/install.sh`](../scripts/install.sh) and the ash-native commands live in [`src/cli.ts`](../src/cli.ts) and [`src/install/`](../src/install/).

## Runtime Boundaries

The runtime boundary is deliberately small:

1. an agent attaches to a workspace session
2. the kernel resolves the attachment
3. the operation input is validated
4. policy is evaluated
5. concurrency and isolation are checked
6. approval is consulted if required
7. the operation executes or is denied
8. the result is recorded durably

This order matters. ash does not bypass policy or persistence for convenience.

## Operation Surfaces

ash currently treats shell execution as one surface among several. The built-in surfaces include:

- `shell.exec`
- `fs.read_text`
- `fs.write_text`
- `data.json_query`
- `http.fetch`
- `sqlite.query`
- `session.kv_get`
- `session.kv_set`

Structured primitives return structured outputs. Shell execution remains available, but ash does not collapse everything into shell text streams.

## Durable Truths

The implementation currently guarantees these truths:

- workspace config is canonical
- generated adapter artifacts are disposable projections
- approvals are logged locally
- sessions are resumable and inspectable
- attachments are durable and agent-specific
- writer contention is visible
- isolation mode is explicit

## Current Limits

The implementation does not claim:

- OS-level container isolation
- syscall filtering
- distributed session coordination
- multi-host locking
- secret management beyond references in config
- bidirectional sync with external agent configs

Those are deliberate deferments, not hidden features.
