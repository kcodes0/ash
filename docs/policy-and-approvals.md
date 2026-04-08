# Policy And Approvals

ash is capability-first. Policy is evaluated against capability-bearing operations, not just ad hoc tool names.

## Core Model

The current policy types live in [`../src/models/policy.ts`](../src/models/policy.ts).

At the top level, policy can:

- `allow`
- `deny`
- `require_approval`

Rules can match on:

- operation id patterns
- capability patterns
- filesystem path patterns
- HTTP domain patterns
- HTTP methods
- agent ids
- priority

ash evaluates workspace defaults plus any matching agent override. The highest-priority matching rule wins, and ash records the full matched rule list for explanation.

## Capability-First, Not Tool-First

The important distinction is that ash policy is attached to operation metadata and capability requirements.

That lets policy express ideas like:

- allow read-only filesystem access inside the workspace
- deny shell execution for a review-only agent
- require approval for destructive filesystem writes
- allow HTTP `GET` broadly while gating mutating methods

The current built-in operations already flow through this model:

- `shell.exec`
- `fs.read_text`
- `fs.write_text`
- `data.json_query`
- `http.fetch`
- `sqlite.query`
- `session.kv_get`
- `session.kv_set`

## Policy Evaluation

The policy engine is implemented in [`../src/policy/engine.ts`](../src/policy/engine.ts).

For a concrete invocation, ash gathers:

- the registered operation metadata
- the invoking agent id
- target filesystem paths, if any
- target HTTP URLs and derived domains, if any
- target HTTP method, if any

It then:

1. combines workspace default rules with any matching agent override
2. sorts by priority
3. finds all matching rules
4. chooses the first matching rule as the decision source
5. returns a structured explanation

If no rule matches, ash falls back to the operation's default policy hint.

## Approval Broker

Approval is not just a policy label. It is a real local subsystem in [`../src/approval/`](../src/approval/).

The current broker modes are:

- `auto-approve`
- `auto-deny`
- `interactive-terminal`
- `recorded-override`

`interactive-terminal` prompts on the local terminal. `recorded-override` replays earlier decisions from the durable decision store when the request fingerprint matches, and can fall back to another local mode when there is no replayable decision yet.

## Approval Request Shape

Approval requests include:

- request id
- workspace id
- session id
- agent id
- operation id and description
- capability class
- required capabilities
- destructiveness
- input summary
- timestamp
- stable fingerprint
- whether dry-run is supported

That request shape exists so approvals can be audited and replayed safely.

## Approval Rules

Approval has its own pattern-aware rule layer. The types are also in [`../src/models/policy.ts`](../src/models/policy.ts), and the matcher is in [`../src/approval/policy.ts`](../src/approval/policy.ts).

Approval rules can match on:

- operation patterns
- capability patterns
- destructiveness class
- workspace ids
- agent ids
- request fingerprint patterns
- priority

This means policy can first decide that an invocation requires approval, and then the approval subsystem can still auto-allow, auto-deny, or replay a prior decision using explicit rules.

## Structured Explanations

ash exposes two explanation layers:

- `ash policy explain`
- `ash operation explain`

`policy explain` answers the abstract question: what would policy do for this agent and operation target?

`operation explain` answers the concrete question: what would happen if this exact invocation ran in this session?

The concrete explanation path includes:

- policy evaluation
- required capabilities
- whether approval would be consulted
- broker mode
- concurrency decision
- isolation applicability and plan
- final decision

This explanation shape is defined in [`../src/kernel/explanations.ts`](../src/kernel/explanations.ts).

## Durable Approval Logging

Approval requests and decisions are logged durably per session. Session inspection exposes those decisions directly, and the underlying store writes append-style records to the session directory.

That gives operators a local audit trail for:

- what was requested
- why it needed approval
- which mode handled it
- whether it was approved or denied
- whether the decision came from policy, automation, replay, or an interactive prompt

## Dry-Run And Safety

Approvals are designed to work with dry-run-aware operations, but dry-run does not bypass policy. An invocation still goes through the same explanation and approval path unless the operation and policy explicitly make that safe.

## Current Limits

ash does not currently provide:

- remote approval transport
- multi-user approval workflows
- signed approval records
- policy inheritance across multiple workspaces beyond the explicit current workspace definition

The current model is intentionally local, explicit, and inspectable.
