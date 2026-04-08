# Getting Started

ash is a local-first kernel for coding agents. It is runtime infrastructure, not an agent with its own planning loop.

## What You Get

After installation, ash gives you:

- a local `ash` executable on your `PATH`
- a first-run config with sane defaults
- a durable workspace/session model
- policy, approval, isolation, and concurrency enforcement around operations
- one-way adapter projection into supported agent environments

## Quick Start

Install ash from GitHub:

```bash
curl -fsSL https://raw.githubusercontent.com/kcodes0/ash/main/scripts/install.sh | sh -s -- --repo kcodes0/ash
```

Check the local install:

```bash
ash install doctor
```

Initialize or reconfigure defaults directly:

```bash
ash init
```

## First Session

Create a session and attach the primary example agent:

```bash
ash session create --attach codex-primary
```

Acquire the writer lease before running mutating or process operations:

```bash
ash session lease acquire --session <session-id> --attachment <attachment-id>
```

Inspect the current session:

```bash
ash session inspect --session <session-id>
```

Project disposable adapter artifacts for an attached agent:

```bash
ash adapter project --session <session-id> --agent codex-primary
```

## Built-In Example Flows

ash includes two scenario commands that exercise the real kernel model:

```bash
ash flow handoff --approval-mode auto-approve
ash flow contention --approval-mode auto-approve
```

`flow handoff` demonstrates:

- session creation
- agent attachment
- writer lease acquisition
- an allowed operation
- an approval-gated operation
- lease release
- detach and attach across agents
- adapter projection

`flow contention` demonstrates:

- multiple attachments in one session
- single-writer enforcement
- denied competing mutation
- durable contention logging

## What To Read Next

- [Architecture](./architecture.md)
- [Workspaces and Sessions](./workspaces-and-sessions.md)
- [Policy and Approvals](./policy-and-approvals.md)
- [Isolation and Concurrency](./isolation-and-concurrency.md)
- [CLI Reference](./cli-reference.md)
