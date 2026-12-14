#!/bin/bash
# One-click launcher for macOS: double-click in Finder.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 20+ is required: https://nodejs.org"
  read -r -p "Press Enter to close…"
  exit 1
fi
if [ ! -d node_modules ]; then
  npm install || { read -r -p "Install failed. Press Enter to close…"; exit 1; }
fi
npm run launch
