# Extension Reference

The extension seam in ash is deliberately small. It exists so ash can recognize new declarative contributions without turning the core runtime into a plugin framework.

## Current Shape

The extension types are defined in [`../src/extensions/types.ts`](../src/extensions/types.ts), and the registry is in [`../src/extensions/registry.ts`](../src/extensions/registry.ts).

An extension manifest currently supports:

- `id`
- `name`
- `version`
- `description`
- `namespaces`
- `capabilities`
- `operations`
- `persistPaths`
- `docs`
- `contributeProjection`

The registry itself is simple: it stores manifests, prevents duplicate ids, and lists or retrieves registered manifests. That is the current extent of extension management.

## What Extensions Can Describe

Extensions can declare:

- New capability descriptors
- New operation descriptors
- Persistence paths they want ash to reserve or manage
- Documentation references
- A projection contribution function for adapter generation

The projection contribution function is the only currently modeled executable hook. It returns adapter projection files that ash can include when generating per-agent bootstrap artifacts.

## What Extensions Do Not Yet Do

The current seam does not yet provide:

- Automatic manifest loading from disk
- Lifecycle hooks beyond projection contribution
- Native sandboxing for extension code
- Runtime hot-reload
- Bidirectional syncing with adapter state
- Deep policy hooks into the core kernel

Those are intentionally deferred. The current design keeps ash’s canonical runtime simpler than the extension surface.

## How The Kernel Uses Extensions

The kernel currently owns the extension registry and can ask registered manifests for projection fragments when it generates adapter artifacts. That means extensions may contribute files to a target adapter projection, but they do not override ash policy or become a separate authority.

In practical terms:

- ash owns the canonical workspace
- extensions may add declared surface area
- adapters may consume that surface area during projection
- generated artifacts remain disposable

## Recommended Extension Pattern

Use extensions when you need one of these:

- A new operation namespace
- A new capability family
- A doc or script bundle that should be discoverable lazily
- A small projection fragment for an adapter

Do not use the extension seam to:

- Reimplement kernel policy
- Add hidden global behavior
- Smuggle in a second source of truth
- Replace the adapter model with bespoke per-agent logic

## Fidelity Guidance

Extensions should be honest about what they can and cannot project. If an extension only approximates behavior for a target agent, the adapter diagnostics should say that explicitly. The current adapter contract is built for that kind of disclosure.

## Thin Areas

The extension seam is intentionally not a full plugin runtime yet. That means the current developer experience is lightweight, but also that extensions are mostly declarative manifests plus optional projection helpers. The core runtime remains the authority.
