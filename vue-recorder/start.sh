#!/usr/bin/env sh
# VUE Test Studio: start the Studio and open it in the browser. Run: ./start.sh
cd "$(dirname "$0")"
[ -d node_modules ] || { echo "Run ./install.sh first."; exit 1; }
exec node src/cli.ts start "$@"
