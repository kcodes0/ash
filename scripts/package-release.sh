#!/bin/sh
set -eu

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="${1:-$(cd "$ROOT_DIR" && node -e "const fs=require('node:fs'); const pkg=JSON.parse(fs.readFileSync('package.json','utf8')); console.log(pkg.version)")}"
PLATFORM="${2:-$(uname -s | tr '[:upper:]' '[:lower:]' | sed 's/darwin/macos/')}"
ARCH_RAW="${3:-$(uname -m)}"

case "$ARCH_RAW" in
  x86_64|amd64) ARCH="x64" ;;
  arm64|aarch64) ARCH="arm64" ;;
  *) printf 'unsupported architecture: %s\n' "$ARCH_RAW" >&2; exit 1 ;;
esac

ARTIFACT_DIR="${ARTIFACT_DIR:-artifacts}"
BUNDLE_NAME="ash-v${VERSION}-${PLATFORM}-${ARCH}"
STAGE_DIR="$(mktemp -d "${TMPDIR:-/tmp}/ash-release.XXXXXX")"
trap 'rm -rf "$STAGE_DIR"' EXIT INT TERM

cd "$ROOT_DIR"
npm ci
npm run build

mkdir -p "$ARTIFACT_DIR" "$STAGE_DIR/$BUNDLE_NAME"
cp -R dist package.json package-lock.json README.md INSTALL.md scripts/install.sh "$STAGE_DIR/$BUNDLE_NAME/"
tar -czf "$ARTIFACT_DIR/$BUNDLE_NAME.tar.gz" -C "$STAGE_DIR" "$BUNDLE_NAME"

if command -v shasum >/dev/null 2>&1; then
  shasum -a 256 "$ARTIFACT_DIR/$BUNDLE_NAME.tar.gz" >"$ARTIFACT_DIR/$BUNDLE_NAME.tar.gz.sha256"
elif command -v sha256sum >/dev/null 2>&1; then
  sha256sum "$ARTIFACT_DIR/$BUNDLE_NAME.tar.gz" >"$ARTIFACT_DIR/$BUNDLE_NAME.tar.gz.sha256"
fi

printf 'created %s/%s.tar.gz\n' "$ARTIFACT_DIR" "$BUNDLE_NAME"
