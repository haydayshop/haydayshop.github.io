#!/usr/bin/env bash
set -euo pipefail
ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/source" output
# Preview the current main source without modifying it or deploying anything.
git fetch --no-tags origin refs/heads/main
SOURCE_COMMIT="$(git rev-parse FETCH_HEAD)"
git archive FETCH_HEAD | tar -x -C "$TMP/source"
cd "$TMP/source"
printf '%s\n' "$SOURCE_COMMIT" > "$ROOT/output/source-commit.txt"
test -s index.html
test -d assets
# Static HTML/assets need no compiler. Package only the public site files.
tar -czf "$ROOT/output/Hay-Day-Shop-Web-preview.tar.gz" index.html assets
