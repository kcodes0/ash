# ash Install Guide

ash installs in two layers:

1. A thin shell bootstrapper fetched from GitHub.
2. ash-native setup commands that own the lasting config and inspection logic.

The bootstrapper handles platform detection, install location, PATH updates, and the handoff into `ash init`. The ash CLI owns first-run setup, doctoring, completions, and runtime defaults.

## What Is Supported

Current support:

- macOS
- Linux
- `x64`
- `arm64`
- Node.js `>= 20`

Deferred today:

- Windows
- native standalone binaries
- package-manager installers
- signed release artifacts beyond optional SHA-256 checksums

## What Gets Installed

ash installs an executable shim named `ash` on your PATH.

That shim runs:

```bash
node <install-root>/current/dist/cli.js
```

This is intentional. ash is not pretending to be a native binary today. The install experience is still local-first and simple, but the runtime requirement is honest: Node.js 20 or newer must be available.

## Quick Start

GitHub source install:

```bash
curl -fsSL https://raw.githubusercontent.com/kcodes0/ash/main/scripts/install.sh | sh -s -- --repo kcodes0/ash
```

Release-preferred install:

```bash
curl -fsSL https://raw.githubusercontent.com/kcodes0/ash/main/scripts/install.sh | sh -s -- --repo kcodes0/ash --version 0.3.0
```

The installer prints a short plan before changing anything. It tells you:

- detected OS and architecture
- chosen install method
- target binary path
- config, data, cache, and install roots
- whether PATH will be modified
- whether `ash init` will run

Use `--plan` to print the plan and exit.

## Install Strategy

The shell installer uses this preference order:

1. `--source-dir` when you are installing from a local checkout
2. A matching GitHub release bundle when `--version` is provided and the asset exists
3. A source archive build from GitHub

Release bundle naming follows this pattern:

```text
ash-v<version>-<platform>-<arch>.tar.gz
```

Examples:

- `ash-v0.3.0-macos-arm64.tar.gz`
- `ash-v0.3.0-macos-x64.tar.gz`
- `ash-v0.3.0-linux-arm64.tar.gz`
- `ash-v0.3.0-linux-x64.tar.gz`

Optional checksum file:

```text
ash-v0.3.0-macos-arm64.tar.gz.sha256
```

The release bundle is expected to contain:

- `dist/`
- `package.json`
- `package-lock.json`
- `README.md`
- `INSTALL.md`
- `scripts/install.sh`

You can produce that bundle locally with:

```bash
npm run package:release
```

## PATH Management

The default bin directory is `~/.local/bin`.

The installer chooses one shell startup file and avoids editing multiple files:

- `zsh`: `~/.zprofile`
- `bash`: `~/.bash_profile` if present, otherwise `~/.profile`
- `fish`: `~/.config/fish/conf.d/ash-path.fish`
- fallback: `~/.profile`

PATH behavior:

- if the bin directory is already on PATH, no edit is made
- `--modify-path yes` applies the edit without prompting
- `--modify-path no` never edits shell startup files
- `--modify-path auto` prompts interactively when possible

If PATH cannot be updated safely, installation still completes and the installer prints the exact snippet to add.

## First-Run Setup

After the shim is installed, the bootstrapper hands off to `ash init`.

Interactive setup asks only the high-value questions:

- default approval mode
- default isolation mode
- workspace state directory name
- whether to install shell completions

ash writes config to the normal OS-specific config location:

- Linux: `${XDG_CONFIG_HOME:-~/.config}/ash/config.json`
- macOS: `~/Library/Application Support/ash/config.json`

`ash init --yes` runs the same setup with defaults.

Useful overrides:

```bash
ash init --yes \
  --approval-mode auto-deny \
  --isolation-mode permissive \
  --workspace-state-dir .ash-state \
  --skip-completions
```

## Operator Commands

These commands are part of the install and first-run workflow:

- `ash version`
- `ash init`
- `ash install paths`
- `ash install doctor`
- `ash completion print`
- `ash completion install`

`ash install paths` shows the install roots, shell detection, PATH advice, and release asset names for the current host.

`ash install doctor` reports:

- whether config exists
- which PATH file would be used
- whether the bin directory is currently visible
- where completions would live

## Non-Interactive Use

The installer supports unattended use through flags and environment variables.

Common flags:

- `--repo <owner>/<repo>`
- `--version <semver>`
- `--ref <branch>`
- `--source-dir <path>`
- `--install-root <path>`
- `--bin-dir <path>`
- `--config-root <path>`
- `--data-root <path>`
- `--cache-root <path>`
- `--method auto|release|source`
- `--modify-path auto|yes|no`
- `--skip-init`
- `--skip-build`
- `--yes`
- `--plan`

Typical unattended install from a local checkout:

```bash
ASH_INIT_INSTALL_COMPLETIONS=0 \
sh scripts/install.sh \
  --source-dir "$PWD" \
  --install-root "$HOME/.local/share/ash/install" \
  --bin-dir "$HOME/.local/bin" \
  --modify-path no \
  --yes
```

## Upgrade And Reinstall

The installer keeps a versioned install tree:

- install tree: `<data-root>/install`
- versioned payloads: `<data-root>/install/versions/*`
- active symlink: `<data-root>/install/current`
- receipts: `<data-root>/install/receipts/*.json`
- config: `<config-root>/config.json`

Upgrade behavior is straightforward:

- the target version directory is replaced in place
- `current` is updated atomically
- `ash init --yes` reuses existing config instead of silently rewriting it
- `ash init --force` can reconfigure an existing install

## Uninstall

Uninstall is manual, but the touched paths are legible:

1. Remove the `ash` shim from your bin directory.
2. Remove the ash install root.
3. Remove the ash config, data, and cache roots if you no longer want local state.
4. Remove the PATH snippet from your shell startup file if the installer added one.

The receipt file records the paths the installer touched, which makes cleanup easy to audit later.

## Verification

Recommended smoke check:

```bash
ash install doctor
ash session create --attach codex-primary
ash flow handoff --approval-mode auto-approve
```

The test suite includes both ash-native install/init coverage and a temp-prefix bootstrap install from a local source tree.
