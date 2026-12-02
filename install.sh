#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
prefix="${KILN_PREFIX:-$HOME/.local}"
bin_dir="$prefix/bin"

say() { printf '  %s\n' "$1"; }
die() { printf '  error: %s\n' "$1" >&2; exit 1; }

command -v node >/dev/null 2>&1 || die "Node.js 20 or newer is required. Get it from https://nodejs.org"
major="$(node -p 'process.versions.node.split(".")[0]')"
[ "$major" -ge 20 ] || die "Node.js 20 or newer is required, found $(node -v)"
command -v npm >/dev/null 2>&1 || die "npm is required"

printf '\n  kiln installer\n\n'

if [ ! -f "$here/dist/kiln.mjs" ] || [ "${KILN_REBUILD:-0}" = "1" ]; then
  say "installing build tools"
  (cd "$here" && npm install --no-audit --no-fund --loglevel=error)
  say "building"
  (cd "$here" && npm run --silent build)
fi

if [ ! -f "$here/dist/kiln.mjs" ]; then
  die "build failed: $here/dist/kiln.mjs is missing"
fi

mkdir -p "$bin_dir"
chmod +x "$here/dist/kiln.mjs"
ln -sf "$here/dist/kiln.mjs" "$bin_dir/kiln"
say "linked $bin_dir/kiln"

case ":$PATH:" in
  *":$bin_dir:"*) ;;
  *)
    printf '\n  %s is not on your PATH. Add this line to your shell profile:\n\n    export PATH="%s:$PATH"\n' "$bin_dir" "$bin_dir"
    ;;
esac

printf '\n  done. open a project folder and run: kiln\n\n'
