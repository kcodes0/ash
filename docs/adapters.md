# Adapter Reference

ash adapters are one-way projections from the canonical workspace model into target-agent bootstrap artifacts. They do not sync back into ash. The source of truth stays in ash.

## Current Contract

The adapter API is defined in [`../src/adapters/types.ts`](../src/adapters/types.ts).

An adapter currently exposes:

- `describeProjection(workspace, agent)`: returns a rich projection object
- `project(workspace, agent)`: compatibility shim that flattens the projection into files

The projection object includes:

- `capabilities`: capability descriptors with scope, access class, and source
- `artifacts`: generated files, each marked as disposable or not
- `bootstrap`: short instructions for the hosted agent
- `environment`: bootstrap environment variables
- `warnings`: compatibility warnings
- `diagnostics`: fidelity and concept-level diagnostics

`project()` is not a separate model. It simply flattens `artifacts` for callers that only need files.

## Supported Adapters

Current adapters are:

- `codex`
- `claude-code`
- `cursor`

Each adapter produces a target-shaped bootstrap bundle plus ash-owned diagnostics. The kernel also appends a `projection.json` manifest when generating artifacts for a session.

## Fidelity Model

Diagnostics are intentionally explicit about projection fidelity. The current model distinguishes:

- `projected`
- `degraded`
- `unsupported`

Each adapter reports concept diagnostics for things like workspace boundary, filesystem capabilities, session state, policy enforcement, approval workflow, skills, services, and extension lifecycle.

This matters because some ash concepts have no native target representation. ash does not hide that gap. It describes the gap.

## What Projects Cleanly

Across the current adapters, the following concepts generally project cleanly:

- Workspace root and ash state root
- Basic filesystem capability surface
- Session-local state reference
- Disposable generated artifacts
- Bootstrap instructions that tell the hosted agent to treat ash as canonical

## What Is Degraded

The current projections are deliberately weaker than ash itself in a few places:

- Capability nuance is compressed into target-friendly summaries
- Service proxies are usually described, not enforced by target config
- Skill discovery is usually listed, not lazily loaded natively by the target
- Generated environment files are hints, not security boundaries

## What Is Unsupported

The following remain ash-owned rather than target-native:

- Policy enforcement
- Approval routing
- Session history and lineage
- Extension lifecycle
- Concurrency and lease state

## Adapter Summaries

### Codex

Codex projection emits:

- `workspace.json`
- `capabilities.json`
- `ENVIRONMENT.json`
- `SYSTEM_PROMPT.md`
- `WARNINGS.md`

It projects filesystem and session state clearly, but service proxies, approval workflow, and extension lifecycle are only described, not enforced in the target.

### Claude Code

Claude Code projection emits:

- `workspace.json`
- `capabilities.json`
- `ENVIRONMENT.json`
- `CLAUDE.md`
- `WARNINGS.md`

It is similar to Codex in spirit, but the target-native bootstrap shape is markdown-forward. Policy and approvals remain ash-managed.

### Cursor

Cursor projection emits:

- `workspace.json`
- `capabilities.json`
- `.cursor/rules/ash.md`
- `.cursor/ash/environment.json`
- `WARNINGS.md`

Cursor gets the most explicit rule-style bootstrap, but those rules are still descriptive. ash remains the authority for actual execution, approvals, and persistence.

## Diagnostics To Expect

Diagnostics are meant to answer:

- What did ash project?
- What was degraded?
- What was unsupported?
- What bootstrap files were generated?
- What environment keys were projected?

The diagnostics object currently includes summary text, artifact counts, capability counts, warning counts, environment keys, notes, and concept-level fidelity entries.

## Operational Guidance

- Treat generated adapter files as disposable.
- Regenerate them from ash whenever canonical workspace state changes.
- Do not edit generated files as if they were the source of truth.
- Prefer inspecting `describeProjection()` output when you need to understand fidelity rather than looking only at the files.

## Thin Areas

The adapter seam is deliberately thin in v0.3:

- It does not do bidirectional sync.
- It does not attempt to emulate the full target agent runtime.
- It does not guarantee that the target will obey the projected constraints.
- It does not replace ash policy, isolation, or concurrency semantics.
