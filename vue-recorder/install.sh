#!/usr/bin/env sh
# VUE Test Studio: one-time install (macOS / Linux). Run: ./install.sh
set -e
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Install Node.js 22.18 or later (LTS) from https://nodejs.org, then run this again."; exit 1
fi
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=18)?0:1)" || {
  echo "Node.js $(node -v) is too old. Install Node.js 22.18 or later (LTS) from https://nodejs.org, then run this again."; exit 1; }
echo "Installing packages..."
npm install --no-fund --no-audit
echo "Installing the Chromium browser for Playwright..."
npx playwright install chromium
node src/cli.ts init
echo ""
echo "Done. Start the Studio with ./start.sh"
