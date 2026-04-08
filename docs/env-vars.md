# ash Environment Variables

This is the current environment-variable surface for install, bootstrap, and first-run behavior. The list is intentionally short and explicit.

## Install And Bootstrap

| Variable | Effect |
| --- | --- |
| `ASH_INSTALL_REPO` | GitHub repo in `owner/name` form used by the shell installer. |
| `ASH_INSTALL_VERSION` | Release version to prefer when looking for a tagged GitHub asset. |
| `ASH_INSTALL_REF` | Git ref to use for source-archive installs. Default: `main`. |
| `ASH_INSTALL_SOURCE_DIR` | Install directly from a local checkout instead of fetching from GitHub. |
| `ASH_INSTALL_ROOT` | Override the install root used for versioned payloads and receipts. |
| `ASH_BIN_DIR` | Override the user bin directory where the `ash` shim is installed. |
| `ASH_CONFIG_ROOT` | Override ash config root. |
| `ASH_DATA_ROOT` | Override ash data root. |
| `ASH_CACHE_ROOT` | Override ash cache root. |
| `ASH_INSTALL_METHOD` | Force `auto`, `release`, or `source`. |
| `ASH_INSTALL_MODIFY_PATH` | Control PATH editing: `auto`, `yes`, or `no`. |
| `ASH_INSTALL_NONINTERACTIVE=1` | Suppress interactive installer prompts. |
| `ASH_INSTALL_YES=1` | Force yes behavior for installer prompts. |
| `ASH_INSTALL_SKIP_INIT=1` | Install the shim but do not run `ash init`. |
| `ASH_INSTALL_SKIP_BUILD=1` | Skip `npm run build` when installing from a local source tree that already has `dist/`. |
| `ASH_INSTALL_DRY_RUN=1` | Print the install plan and exit. |
| `ASH_INIT_APPROVAL_MODE` | Default approval mode passed into `ash init`. |
| `ASH_INIT_ISOLATION_MODE` | Default isolation mode passed into `ash init`. |
| `ASH_INIT_WORKSPACE_STATE_DIR` | Workspace state directory name passed into `ash init`. |
| `ASH_INIT_INSTALL_COMPLETIONS=0` | Skip shell completion installation during `ash init`. |
| `ASH_INIT_FORCE=1` | Force reconfiguration when an existing config is present. |
| `ASH_INIT_SHELL` | Override shell detection for `ash init` and completion generation. |

## Runtime And CLI Defaults

ash CLI and bootstrap commands use these roots to locate config, data, cache, and install state:

| Variable | Effect |
| --- | --- |
| `ASH_CONFIG_ROOT` | Points ash at a non-default config root. |
| `ASH_DATA_ROOT` | Points ash at a non-default data root. |
| `ASH_CACHE_ROOT` | Points ash at a non-default cache root. |
| `ASH_BIN_DIR` | Keeps install doctor/path reporting aligned with the active shim location. |

## Ambient Variables Used By The Installer

These are not ash-specific, but they affect defaults:

| Variable | Effect |
| --- | --- |
| `SHELL` | Used to detect `zsh`, `bash`, `fish`, or fallback shell behavior. |
| `HOME` | Used to derive default install and config directories. |
| `XDG_CONFIG_HOME` | Overrides the Linux config root default. |
| `XDG_DATA_HOME` | Overrides the Linux data root default. |
| `XDG_CACHE_HOME` | Overrides the Linux cache root default. |
| `CI` | Switches init/install flows toward non-interactive defaults. |

## Common Defaults

If you do not override anything:

- the shim goes to `~/.local/bin`
- Linux config defaults to `~/.config/ash`
- Linux data defaults to `~/.local/share/ash`
- Linux cache defaults to `~/.cache/ash`
- macOS config and data default to `~/Library/Application Support/ash`
- macOS cache defaults to `~/Library/Caches/ash`
- `ash init` defaults to `interactive-terminal` approval and `workspace-only-local` isolation

## Practical Notes

- Prefer CLI flags for one-off installs.
- Prefer `ASH_CONFIG_ROOT`, `ASH_DATA_ROOT`, `ASH_CACHE_ROOT`, and `ASH_BIN_DIR` for scripted installs that need stable paths.
- Use `ASH_INSTALL_NONINTERACTIVE=1` or `--yes` for CI.
- If you are reconfiguring an existing install, use `ash init --force` explicitly so the intent is visible.
