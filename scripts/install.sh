#!/bin/sh
set -eu

ASH_VERSION="0.3.0"
ASH_INSTALL_METHOD="${ASH_INSTALL_METHOD:-auto}"
ASH_INSTALL_MODIFY_PATH="${ASH_INSTALL_MODIFY_PATH:-auto}"
ASH_INSTALL_YES="${ASH_INSTALL_YES:-0}"
ASH_INSTALL_SKIP_INIT="${ASH_INSTALL_SKIP_INIT:-0}"
ASH_INSTALL_DRY_RUN="${ASH_INSTALL_DRY_RUN:-0}"
ASH_INSTALL_SKIP_BUILD="${ASH_INSTALL_SKIP_BUILD:-0}"
ASH_INSTALL_REF="${ASH_INSTALL_REF:-main}"
ASH_INSTALL_REPO="${ASH_INSTALL_REPO:-}"
ASH_INSTALL_VERSION="${ASH_INSTALL_VERSION:-}"
ASH_INSTALL_SOURCE_DIR="${ASH_INSTALL_SOURCE_DIR:-}"
ASH_BIN_DIR="${ASH_BIN_DIR:-}"
ASH_INSTALL_ROOT="${ASH_INSTALL_ROOT:-}"
ASH_CONFIG_ROOT="${ASH_CONFIG_ROOT:-}"
ASH_DATA_ROOT="${ASH_DATA_ROOT:-}"
ASH_CACHE_ROOT="${ASH_CACHE_ROOT:-}"

say() {
  printf '%s\n' "$*"
}

fail() {
  say "ash installer error: $*" >&2
  exit 1
}

need_cmd() {
  command -v "$1" >/dev/null 2>&1 || fail "missing required command: $1"
}

parse_args() {
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --repo)
        ASH_INSTALL_REPO="$2"
        shift 2
        ;;
      --ref)
        ASH_INSTALL_REF="$2"
        shift 2
        ;;
      --version)
        ASH_INSTALL_VERSION="$2"
        shift 2
        ;;
      --source-dir)
        ASH_INSTALL_SOURCE_DIR="$2"
        shift 2
        ;;
      --method)
        ASH_INSTALL_METHOD="$2"
        shift 2
        ;;
      --bin-dir)
        ASH_BIN_DIR="$2"
        shift 2
        ;;
      --install-root)
        ASH_INSTALL_ROOT="$2"
        shift 2
        ;;
      --config-root)
        ASH_CONFIG_ROOT="$2"
        shift 2
        ;;
      --data-root)
        ASH_DATA_ROOT="$2"
        shift 2
        ;;
      --cache-root)
        ASH_CACHE_ROOT="$2"
        shift 2
        ;;
      --modify-path)
        ASH_INSTALL_MODIFY_PATH="$2"
        shift 2
        ;;
      --yes)
        ASH_INSTALL_YES=1
        shift 1
        ;;
      --skip-init)
        ASH_INSTALL_SKIP_INIT=1
        shift 1
        ;;
      --skip-build)
        ASH_INSTALL_SKIP_BUILD=1
        shift 1
        ;;
      --plan|--dry-run)
        ASH_INSTALL_DRY_RUN=1
        shift 1
        ;;
      *)
        fail "unknown argument: $1"
        ;;
    esac
  done
}

detect_platform() {
  case "$(uname -s)" in
    Darwin) printf 'macos' ;;
    Linux) printf 'linux' ;;
    *) fail "macOS and Linux are the only supported installer targets today" ;;
  esac
}

detect_arch() {
  case "$(uname -m)" in
    x86_64|amd64) printf 'x64' ;;
    arm64|aarch64) printf 'arm64' ;;
    *) fail "x64 and arm64 are the only supported installer architectures today" ;;
  esac
}

detect_shell() {
  case "${SHELL:-}" in
    *zsh) printf 'zsh' ;;
    *bash) printf 'bash' ;;
    *fish) printf 'fish' ;;
    *sh) printf 'sh' ;;
    *) printf 'unknown' ;;
  esac
}

default_dirs() {
  if [ "$PLATFORM" = "macos" ]; then
    CONFIG_ROOT_DEFAULT="$HOME/Library/Application Support/ash"
    DATA_ROOT_DEFAULT="$HOME/Library/Application Support/ash"
    CACHE_ROOT_DEFAULT="$HOME/Library/Caches/ash"
  else
    CONFIG_ROOT_DEFAULT="${XDG_CONFIG_HOME:-$HOME/.config}/ash"
    DATA_ROOT_DEFAULT="${XDG_DATA_HOME:-$HOME/.local/share}/ash"
    CACHE_ROOT_DEFAULT="${XDG_CACHE_HOME:-$HOME/.cache}/ash"
  fi
  BIN_DIR_DEFAULT="$HOME/.local/bin"
}

path_contains() {
  target="$1"
  old_ifs=${IFS}
  IFS=:
  for segment in ${PATH:-}; do
    if [ "$segment" = "$target" ]; then
      IFS=${old_ifs}
      return 0
    fi
  done
  IFS=${old_ifs}
  return 1
}

pick_shell_file() {
  case "$DETECTED_SHELL" in
    zsh) printf '%s/.zprofile' "$HOME" ;;
    bash)
      if [ -f "$HOME/.bash_profile" ]; then
        printf '%s/.bash_profile' "$HOME"
      else
        printf '%s/.profile' "$HOME"
      fi
      ;;
    fish) printf '%s/.config/fish/conf.d/ash-path.fish' "$HOME" ;;
    *) printf '%s/.profile' "$HOME" ;;
  esac
}

path_snippet() {
  if [ "$DETECTED_SHELL" = "fish" ]; then
    cat <<EOF
if not contains -- "$BIN_DIR" \$PATH
    set -gx PATH "$BIN_DIR" \$PATH
end
EOF
    return
  fi

  cat <<EOF
# ash PATH
export PATH="$BIN_DIR:\$PATH"
EOF
}

maybe_confirm() {
  prompt="$1"
  if [ "$ASH_INSTALL_YES" = "1" ]; then
    return 0
  fi
  if [ ! -t 0 ]; then
    return 1
  fi
  printf '%s [y/N]: ' "$prompt"
  read -r answer
  case "$answer" in
    y|Y|yes|YES) return 0 ;;
    *) return 1 ;;
  esac
}

plan_output() {
  say "ash install plan"
  say "  platform: $PLATFORM/$ARCH"
  say "  shell: $DETECTED_SHELL"
  say "  method: $INSTALL_METHOD"
  say "  repo: ${ASH_INSTALL_REPO:-<not-set>}"
  say "  version/ref: ${INSTALL_VERSION_LABEL}"
  say "  binary: $BIN_PATH"
  say "  config: $CONFIG_ROOT"
  say "  data: $DATA_ROOT"
  say "  cache: $CACHE_ROOT"
  say "  install root: $INSTALL_ROOT"
  say "  PATH file: ${SHELL_FILE:-<none>}"
  say "  modify PATH: $PATH_ACTION"
  say "  run ash init: $RUN_INIT"
}

download() {
  url="$1"
  dest="$2"
  curl -fsSL "$url" -o "$dest"
}

have_url() {
  url="$1"
  curl -fsI "$url" >/dev/null 2>&1
}

verify_checksum_if_present() {
  checksum_url="$1"
  asset_path="$2"
  if ! have_url "$checksum_url"; then
    return 0
  fi
  checksum_file="$TMP_DIR/checksum.txt"
  download "$checksum_url" "$checksum_file"
  if command -v shasum >/dev/null 2>&1; then
    expected="$(cut -d' ' -f1 "$checksum_file")"
    actual="$(shasum -a 256 "$asset_path" | cut -d' ' -f1)"
  elif command -v sha256sum >/dev/null 2>&1; then
    expected="$(cut -d' ' -f1 "$checksum_file")"
    actual="$(sha256sum "$asset_path" | cut -d' ' -f1)"
  else
    say "warning: no sha256 tool found; skipping checksum verification"
    return 0
  fi
  [ "$expected" = "$actual" ] || fail "checksum verification failed for $asset_path"
}

fetch_release_bundle() {
  need_cmd curl
  asset_name="ash-v${ASH_INSTALL_VERSION}-${PLATFORM}-${ARCH}.tar.gz"
  asset_url="https://github.com/${ASH_INSTALL_REPO}/releases/download/v${ASH_INSTALL_VERSION}/${asset_name}"
  checksum_url="${asset_url}.sha256"
  asset_path="$TMP_DIR/$asset_name"
  download "$asset_url" "$asset_path"
  verify_checksum_if_present "$checksum_url" "$asset_path"
  tar -xzf "$asset_path" -C "$TMP_DIR"
  STAGING_DIR="$(find "$TMP_DIR" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
  [ -n "$STAGING_DIR" ] || fail "release bundle did not unpack correctly"
}

fetch_source_tree() {
  if [ -n "$ASH_INSTALL_SOURCE_DIR" ]; then
    STAGING_DIR="$TMP_DIR/source"
    mkdir -p "$STAGING_DIR"
    cp -R "$ASH_INSTALL_SOURCE_DIR"/. "$STAGING_DIR"
    return
  fi

  [ -n "$ASH_INSTALL_REPO" ] || fail "--repo or ASH_INSTALL_REPO is required for GitHub source installs"
  need_cmd curl
  if [ -n "$ASH_INSTALL_VERSION" ]; then
    source_url="https://github.com/${ASH_INSTALL_REPO}/archive/refs/tags/v${ASH_INSTALL_VERSION}.tar.gz"
  else
    source_url="https://github.com/${ASH_INSTALL_REPO}/archive/refs/heads/${ASH_INSTALL_REF}.tar.gz"
  fi
  source_tar="$TMP_DIR/source.tar.gz"
  download "$source_url" "$source_tar"
  tar -xzf "$source_tar" -C "$TMP_DIR"
  STAGING_DIR="$(find "$TMP_DIR" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
  [ -n "$STAGING_DIR" ] || fail "source archive did not unpack correctly"
}

build_source_tree() {
  need_cmd node
  node_major="$(node -p 'process.versions.node.split(".")[0]')"
  [ "$node_major" -ge 20 ] || fail "ash requires Node.js 20 or newer"
  if [ "$ASH_INSTALL_SKIP_BUILD" = "1" ] && [ -f "$STAGING_DIR/dist/cli.js" ]; then
    return
  fi
  need_cmd npm
  (cd "$STAGING_DIR" && npm ci && npm run build)
}

install_tree() {
  mkdir -p "$INSTALL_ROOT/versions" "$BIN_DIR" "$RECEIPT_ROOT"
  VERSION_DIR="$INSTALL_ROOT/versions/$INSTALL_KEY"
  rm -rf "$VERSION_DIR"
  mkdir -p "$VERSION_DIR"
  for path in dist package.json package-lock.json README.md INSTALL.md scripts/install.sh; do
    if [ -e "$STAGING_DIR/$path" ]; then
      mkdir -p "$VERSION_DIR/$(dirname "$path")"
      cp -R "$STAGING_DIR/$path" "$VERSION_DIR/$path"
    fi
  done
  [ -f "$VERSION_DIR/dist/cli.js" ] || fail "installed payload is missing dist/cli.js"
  ln -sfn "$VERSION_DIR" "$INSTALL_ROOT/current"
  cat >"$BIN_PATH" <<EOF
#!/bin/sh
set -eu
exec node --enable-source-maps "$INSTALL_ROOT/current/dist/cli.js" "\$@"
EOF
  chmod 755 "$BIN_PATH"
}

apply_path_change() {
  [ "$PATH_ACTION" = "none" ] && return 0
  mkdir -p "$(dirname "$SHELL_FILE")"
  if [ "$DETECTED_SHELL" = "fish" ]; then
    if [ -f "$SHELL_FILE" ] && grep -F "$BIN_DIR" "$SHELL_FILE" >/dev/null 2>&1; then
      return 0
    fi
    path_snippet >"$SHELL_FILE"
    PATH_CHANGED=1
    return 0
  fi

  if [ -f "$SHELL_FILE" ] && grep -F "# ash PATH" "$SHELL_FILE" >/dev/null 2>&1; then
    return 0
  fi
  {
    printf '\n'
    path_snippet
    printf '\n'
  } >>"$SHELL_FILE"
  PATH_CHANGED=1
}

write_receipt() {
  timestamp="$(date -u +"%Y-%m-%dT%H-%M-%SZ")"
  receipt_path="$RECEIPT_ROOT/install-${timestamp}.json"
  cat >"$receipt_path" <<EOF
{
  "installedAt": "$(date -u +"%Y-%m-%dT%H:%M:%SZ")",
  "installerVersion": "$ASH_VERSION",
  "platform": "$PLATFORM",
  "arch": "$ARCH",
  "method": "$INSTALL_METHOD",
  "repo": "${ASH_INSTALL_REPO}",
  "versionOrRef": "$INSTALL_VERSION_LABEL",
  "binPath": "$BIN_PATH",
  "installRoot": "$INSTALL_ROOT",
  "configRoot": "$CONFIG_ROOT",
  "dataRoot": "$DATA_ROOT",
  "cacheRoot": "$CACHE_ROOT",
  "shell": "$DETECTED_SHELL",
  "shellFile": "${SHELL_FILE}",
  "pathChanged": ${PATH_CHANGED},
  "ranInit": ${RUN_INIT_JSON}
}
EOF
  RECEIPT_PATH="$receipt_path"
}

run_init() {
  [ "$RUN_INIT" = "no" ] && return 0
  set -- init --config-root "$CONFIG_ROOT" --data-root "$DATA_ROOT" --cache-root "$CACHE_ROOT" --bin-dir "$BIN_DIR"
  if [ -f "$CONFIG_ROOT/config.json" ]; then
    if [ "${ASH_INIT_FORCE:-0}" = "1" ]; then
      set -- "$@" --force
    elif [ "$ASH_INSTALL_YES" = "1" ] || [ ! -t 0 ]; then
      set -- "$@" --yes
    elif maybe_confirm "Existing ash config found at $CONFIG_ROOT/config.json. Reconfigure it?"; then
      set -- "$@" --force
    else
      set -- "$@" --yes
    fi
  elif [ "$ASH_INSTALL_YES" = "1" ] || [ ! -t 0 ]; then
    set -- "$@" --yes
  fi
  if [ "${ASH_INIT_INSTALL_COMPLETIONS:-}" = "0" ]; then
    set -- "$@" --skip-completions
  fi
  if [ -n "${ASH_INIT_APPROVAL_MODE:-}" ]; then
    set -- "$@" --approval-mode "$ASH_INIT_APPROVAL_MODE"
  fi
  if [ -n "${ASH_INIT_ISOLATION_MODE:-}" ]; then
    set -- "$@" --isolation-mode "$ASH_INIT_ISOLATION_MODE"
  fi
  if [ -n "${ASH_INIT_WORKSPACE_STATE_DIR:-}" ]; then
    set -- "$@" --workspace-state-dir "$ASH_INIT_WORKSPACE_STATE_DIR"
  fi
  "$BIN_PATH" "$@"
}

print_summary() {
  say ""
  say "ash installed"
  say "  binary: $BIN_PATH"
  say "  config: $CONFIG_ROOT/config.json"
  say "  receipt: $RECEIPT_PATH"
  if [ "$PATH_CHANGED" = "1" ]; then
    say "  PATH update: $SHELL_FILE"
  elif [ "$BIN_DIR_ON_PATH" = "1" ]; then
    say "  PATH update: not needed"
  else
    say "  PATH update: not applied"
    say "  add this to your shell:"
    path_snippet | sed 's/^/    /'
  fi
  say ""
  say "next steps"
  say "  ash install doctor"
  say "  ash session create --attach codex-primary"
  say "  ash flow handoff --approval-mode auto-approve"
}

parse_args "$@"
PLATFORM="$(detect_platform)"
ARCH="$(detect_arch)"
DETECTED_SHELL="$(detect_shell)"
default_dirs

CONFIG_ROOT="${ASH_CONFIG_ROOT:-$CONFIG_ROOT_DEFAULT}"
DATA_ROOT="${ASH_DATA_ROOT:-$DATA_ROOT_DEFAULT}"
CACHE_ROOT="${ASH_CACHE_ROOT:-$CACHE_ROOT_DEFAULT}"
BIN_DIR="${ASH_BIN_DIR:-$BIN_DIR_DEFAULT}"
INSTALL_ROOT="${ASH_INSTALL_ROOT:-$DATA_ROOT/install}"
RECEIPT_ROOT="$INSTALL_ROOT/receipts"
BIN_PATH="$BIN_DIR/ash"
SHELL_FILE="$(pick_shell_file)"
BIN_DIR_ON_PATH=0
PATH_CHANGED=0

if path_contains "$BIN_DIR"; then
  BIN_DIR_ON_PATH=1
fi

PATH_ACTION="none"
if [ "$BIN_DIR_ON_PATH" = "0" ]; then
  case "$ASH_INSTALL_MODIFY_PATH" in
    yes) PATH_ACTION="apply" ;;
    no) PATH_ACTION="none" ;;
    auto)
      if [ -t 0 ] && maybe_confirm "Add $BIN_DIR to PATH via $SHELL_FILE?"; then
        PATH_ACTION="apply"
      else
        PATH_ACTION="none"
      fi
      ;;
    *) fail "ASH_INSTALL_MODIFY_PATH must be auto, yes, or no" ;;
  esac
fi

RUN_INIT="yes"
RUN_INIT_JSON=true
if [ "$ASH_INSTALL_SKIP_INIT" = "1" ]; then
  RUN_INIT="no"
  RUN_INIT_JSON=false
fi

if [ -n "$ASH_INSTALL_SOURCE_DIR" ]; then
  INSTALL_METHOD="local-source"
elif [ "$ASH_INSTALL_METHOD" = "release" ]; then
  [ -n "$ASH_INSTALL_VERSION" ] || fail "--version is required with --method release"
  [ -n "$ASH_INSTALL_REPO" ] || fail "--repo is required with --method release"
  INSTALL_METHOD="release"
elif [ "$ASH_INSTALL_METHOD" = "source" ]; then
  INSTALL_METHOD="source"
else
  INSTALL_METHOD="source"
  if [ -n "$ASH_INSTALL_VERSION" ] && [ -n "$ASH_INSTALL_REPO" ]; then
    asset_name="ash-v${ASH_INSTALL_VERSION}-${PLATFORM}-${ARCH}.tar.gz"
    asset_url="https://github.com/${ASH_INSTALL_REPO}/releases/download/v${ASH_INSTALL_VERSION}/${asset_name}"
    if have_url "$asset_url"; then
      INSTALL_METHOD="release"
    fi
  fi
fi

if [ -n "$ASH_INSTALL_VERSION" ]; then
  INSTALL_VERSION_LABEL="v$ASH_INSTALL_VERSION"
else
  INSTALL_VERSION_LABEL="$ASH_INSTALL_REF"
fi
INSTALL_KEY="${INSTALL_VERSION_LABEL}-${PLATFORM}-${ARCH}"

plan_output

if [ "$ASH_INSTALL_DRY_RUN" = "1" ]; then
  exit 0
fi

if [ "$ASH_INSTALL_YES" != "1" ] && [ -t 0 ]; then
  maybe_confirm "Continue with ash installation?" || exit 0
fi

TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/ash-install.XXXXXX")"
trap 'rm -rf "$TMP_DIR"' EXIT INT TERM

need_cmd tar
need_cmd node
node_major="$(node -p 'process.versions.node.split(".")[0]')"
[ "$node_major" -ge 20 ] || fail "ash requires Node.js 20 or newer"

case "$INSTALL_METHOD" in
  release)
    fetch_release_bundle
    ;;
  source|local-source)
    fetch_source_tree
    build_source_tree
    ;;
  *)
    fail "unsupported install method: $INSTALL_METHOD"
    ;;
esac

install_tree
apply_path_change
run_init
write_receipt
print_summary
