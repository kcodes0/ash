# Installing ash

ash installs in two layers:

1. A thin shell bootstrapper fetched from GitHub.
2. ash-native install and init commands that own the lasting setup logic.

That split is deliberate. The shell script only handles bootstrap concerns: platform detection, fetch-or-build, install location, PATH edits, and handoff into `ash init`. The product logic lives in ash itself so it can evolve, be tested, and remain inspectable.

## Support Matrix

Supported today:

- macOS
- Linux
- `x64`
- `arm64`
- Node.js `>= 20`

Deferred today:

- Windows
- Native standalone binaries
- Package-manager-specific installers
- Cryptographic signatures beyond optional SHA-256 release checksums

Important truthfulness note:

- ash currently installs an executable shim named `ash`, not a native compiled binary.
- The shim runs `node <install-root>/current/dist/cli.js`.
- If a GitHub release bundle exists, the installer can download it instead of building from source, but Node.js is still required to run ash.

## Quick Start

Source install from the repository:

```bash
curl -fsSL https://raw.githubusercontent.com/<owner>/<repo>/main/scripts/install.sh | sh -s -- --repo <owner>/<repo>
```

Release-preferred install:

```bash
curl -fsSL https://raw.githubusercontent.com/<owner>/<repo>/main/scripts/install.sh | sh -s -- --repo <owner>/<repo> --version 0.3.0
```

The installer will:

- detect OS, architecture, and shell
- choose a release bundle when a matching tagged asset exists
- fall back to a source build otherwise
- install `ash` into a user-writable bin directory such as `~/.local/bin`
- create or reuse ash config/data/cache roots
- optionally update one shell startup file for PATH
- run `ash init` unless you skip it
- write an install receipt under the ash install receipt directory

## Install Strategy

Preference order:

1. Local source tree when `--source-dir` is provided
2. Matching GitHub release bundle when `--version` is provided and `ash-v<version>-<platform>-<arch>.tar.gz` exists
3. Source archive build from GitHub

Release asset naming:

- `ash-v0.3.0-macos-arm64.tar.gz`
- `ash-v0.3.0-macos-x64.tar.gz`
- `ash-v0.3.0-linux-arm64.tar.gz`
- `ash-v0.3.0-linux-x64.tar.gz`
- optional checksum file: append `.sha256`

Release bundle shape:

- `dist/`
- `package.json`
- `package-lock.json`
- `README.md`
- `scripts/install.sh`

You can produce the expected bundle format locally with:

```bash
npm run package:release
```

## PATH Management

ash installs the executable shim to a user bin directory. By default this is `~/.local/bin`.

The installer does not spray edits across multiple shell files. It chooses one target:

- `zsh`: `~/.zprofile`
- `bash`: `~/.bash_profile` if present, otherwise `~/.profile`
- `fish`: `~/.config/fish/conf.d/ash-path.fish`
- fallback: `~/.profile`

PATH behavior:

- if the bin directory is already on `PATH`, no edit is made
- `--modify-path yes` applies the edit without prompting
- `--modify-path no` never edits shell startup files
- `--modify-path auto` prompts interactively and otherwise leaves PATH alone

You can inspect ash’s current path recommendations with:

```bash
ash install paths
```

## First-Run Setup

After the executable is in place, the installer hands off to `ash init`.

Interactive mode asks only the highest-value questions:

- default approval mode
- default isolation mode
- per-project state directory name
- whether to install shell completions

The resulting config is written to:

- Linux: `${XDG_CONFIG_HOME:-~/.config}/ash/config.json`
- macOS: `~/Library/Application Support/ash/config.json`

The config currently records:

- config, data, cache, install, bin, and completion roots
- default approval mode
- default isolation mode
- per-project workspace state directory name
- whether completions were installed
- detected shell

Non-interactive init:

```bash
ash init --yes
```

Selected overrides:

```bash
ash init --yes \
  --approval-mode auto-deny \
  --isolation-mode permissive \
  --workspace-state-dir .ash-state \
  --skip-completions
```

## Non-Interactive And CI-Friendly Use

The installer supports unattended use through flags and environment variables.

Common shell flags:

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

Useful environment variables:

- `ASH_INSTALL_REPO`
- `ASH_INSTALL_VERSION`
- `ASH_INSTALL_REF`
- `ASH_INSTALL_SOURCE_DIR`
- `ASH_INSTALL_ROOT`
- `ASH_BIN_DIR`
- `ASH_CONFIG_ROOT`
- `ASH_DATA_ROOT`
- `ASH_CACHE_ROOT`
- `ASH_INSTALL_METHOD`
- `ASH_INSTALL_MODIFY_PATH`
- `ASH_INSTALL_NONINTERACTIVE=1`
- `ASH_INIT_APPROVAL_MODE`
- `ASH_INIT_ISOLATION_MODE`
- `ASH_INIT_WORKSPACE_STATE_DIR`
- `ASH_INIT_INSTALL_COMPLETIONS=0`
- `ASH_INIT_FORCE=1`

Example unattended install from a local checkout:

```bash
ASH_INIT_INSTALL_COMPLETIONS=0 \
sh scripts/install.sh \
  --source-dir "$PWD" \
  --install-root "$HOME/.local/share/ash/install" \
  --bin-dir "$HOME/.local/bin" \
  --modify-path no \
  --yes
```

## Transparency And Safety

Before making changes, the shell installer prints:

- detected OS and architecture
- selected install method
- target binary path
- config, data, cache, and install roots
- chosen shell startup file
- whether PATH will be modified
- whether `ash init` will run

If `--plan` is passed, the installer exits after printing the plan.

ash also exposes its own inspection surface:

```bash
ash install doctor
ash install paths
```

`ash install doctor` reports:

- expected config file
- whether config exists
- current PATH visibility
- shell startup file and snippet
- completion target and existence
- install, bin, and data roots

## Upgrade, Reinstall, And Uninstall

Installer layout:

- install tree: `<data-root>/install`
- versioned payloads: `<data-root>/install/versions/*`
- active symlink: `<data-root>/install/current`
- receipts: `<data-root>/install/receipts/*.json`
- config: `<config-root>/config.json`

Reinstall and upgrade behavior:

- the installer replaces the target version directory in place
- `current` is updated atomically via symlink replacement
- `ash init --yes` will not silently overwrite an existing config; it leaves it unchanged unless you run `ash init --force`

Uninstall is currently manual but legible:

1. remove the `ash` shim from your bin dir
2. remove the ash install root
3. remove the ash config/data/cache roots if you no longer want local state
4. remove the PATH snippet from your shell startup file if the installer added one

The receipt file records the touched locations for later cleanup.

## Shell Completion

ash supports:

```bash
ash completion print --shell bash
ash completion install --shell bash
```

Current completion support is intentionally small:

- bash: writes a completion file
- fish: writes to the standard fish completions directory
- zsh: writes `_ash` and reports the `fpath` caveat explicitly

## Manual Verification

macOS or Linux verification flow:

1. Run the installer in a temp prefix with `--plan` and inspect the printed plan.
2. Run the installer for real with `--yes`.
3. Run `ash install doctor`.
4. Run `ash init --force` if you want to reconfigure defaults.
5. Run `ash session create --attach codex-primary`.
6. Run `ash flow handoff --approval-mode auto-approve`.

The automated test suite covers both ash-native install/init logic and a temp-prefix shell bootstrap install from the local source tree.
