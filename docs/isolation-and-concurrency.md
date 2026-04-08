# Isolation And Concurrency

This document covers the two places where ash tries to be operationally truthful under pressure: execution boundaries and shared-session coordination.

## Isolation Modes

ash currently supports two isolation modes:

- `permissive`
- `workspace-only-local`

The types live in [`../src/isolation/types.ts`](../src/isolation/types.ts), and the backend implementations live in [`../src/isolation/backend.ts`](../src/isolation/backend.ts).

## `permissive`

`permissive` is the low-friction mode.

It does not claim meaningful enforcement. It exists so ash can still describe the execution surface while getting out of the way.

Use it when:

- you are validating a workflow locally
- you do not want environment narrowing
- you accept that shell execution is only policy-gated, not locally confined

## `workspace-only-local`

`workspace-only-local` is the current real local backend.

It enforces:

- subprocess cwd confinement to the declared workspace root
- environment narrowing to an explicit allowlist plus ash-injected keys
- shell gating based on workspace isolation settings

It also produces a structured process plan and explanation for shell-backed work.

## What `workspace-only-local` Guarantees

The backend can truthfully say it enforces:

- the effective subprocess cwd stays inside the workspace root
- the child process environment is narrowed before execution
- shell use can be disabled by configuration
- the active isolation mode is inspectable and explainable

## What It Does Not Guarantee

It does not guarantee:

- container isolation
- kernel sandboxing
- mount namespaces
- syscall filtering
- host protection if callers bypass ash entirely

That limit is intentional and should be documented every time isolation is discussed.

## Isolation Explanation Surface

For shell-backed operations, ash can produce a structured isolation explanation containing:

- mode id
- backend id
- decision
- requested cwd, command, args, and shell executable
- effective cwd
- effective environment and environment policy
- shell policy
- guarantees
- limitations
- which enforcement bits were actually applied

Use:

```bash
ash operation explain --session <session-id> --agent <agent-id> --operation shell.exec --input '{"command":"pwd"}'
```

to inspect the planned isolation path before running a command.

## Concurrency Model

ash currently enforces one explicit concurrency model:

- `single-writer-multi-reader`

The concurrency types live in [`../src/concurrency/types.ts`](../src/concurrency/types.ts), and the manager lives in [`../src/concurrency/manager.ts`](../src/concurrency/manager.ts).

## What The Model Means

The model is session-wide, not path-scoped.

In practice:

- read-only inspection can continue while a writer lease is active
- mutating operations require the active writer lease to belong to the invoking attachment
- process operations are treated as write-class
- external-mutate operations are also treated as write-class
- conflicting write attempts are denied and logged

This is deliberately simpler than optimistic merge or path-level locks, but it is real and inspectable.

## Lease Types And Access Classes

Current lease kinds:

- `read`
- `write`

Current access classes:

- `read`
- `write`
- `process`
- `external-mutate`

ash uses those classes to decide when a writer lease is required.

## Contention

When an attachment attempts a write-class action without owning the active writer lease, ash records a contention event.

A contention record includes:

- session id
- workspace id
- actor requesting access
- requested lease kind
- requested operation class
- blocking lease ids
- blocking lease kinds
- reason
- resolution

This is meant to make coordination failures visible instead of silently racing them.

## Inspection Surface

`ash session inspect` exposes the current concurrency state directly, including:

- the active writer lease
- active reader leases
- lease history
- contention history

`ash operation explain` also includes a structured concurrency explanation:

- concurrency mode
- inferred access class
- whether a writer lease is required
- active writer lease, if any
- whether the invocation is currently allowed
- the reason for the decision

## Practical Workflow

The safe mutating flow is:

1. create or resume a session
2. attach the agent
3. acquire the writer lease
4. run write-class or process operations
5. inspect the session if needed
6. release the lease when done
7. detach or hand off to another agent

Example:

```bash
ash session create --attach codex-primary
ash session lease acquire --session <session-id> --attachment <attachment-id>
ash run --session <session-id> --agent codex-primary --attachment <attachment-id> --operation fs.write_text --input '{"path":"note.txt","text":"hello","overwrite":true}'
ash session lease release --session <session-id> --lease <lease-id>
```

## Current Limits

ash does not currently provide:

- path-scoped write locks
- optimistic conflict resolution
- distributed locking
- automatic merge of concurrent file edits

The current choice is deliberate: one explicit local write authority per session, with durable contention records when something else tries to mutate concurrently.
