#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

cd "${PROJECT_ROOT}"
test -f public/wasm/chimera.wasm || { echo "ERROR: public/wasm/chimera.wasm is missing" >&2; exit 1; }
npm run build
chmod +x "${SCRIPT_DIR}/cosmic-face-singer"
"${SCRIPT_DIR}/cosmic-face-singer" --check
