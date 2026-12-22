#!/bin/bash
# Installs or updates Nimantran. Run it from the downloaded folder, wherever that is:
#   bash <downloaded folder>/scripts/install.sh
# It copies Nimantran to ~/nimantran (keeping your saved email IDs, groups and sent log),
# installs what it needs, runs its checks, and starts the Nimantran app.
set -euo pipefail
SRC="$(cd "$(dirname "$0")/.." && pwd)"
TARGET="$HOME/nimantran"
OLD="$HOME/negd-meeting-invite"   # earlier version, called "Meeting Invite"

# 1. Node.js present and new enough?
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed yet. Install it first (README > Setup > Step 1), then run this again."; exit 1
fi
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "Your Node.js is version $(node -v). Nimantran needs version 20 or newer (README > Setup > Step 1)."; exit 1
fi

# 2. Stop whatever runs now (this app or the older "Meeting Invite").
bash "$SRC/scripts/uninstall-autostart.sh" >/dev/null 2>&1 || true
pkill -f "$TARGET/src/index.js" 2>/dev/null || true

# 3. Copy into ~/nimantran (your data folder is never overwritten).
if [ "$SRC" != "$TARGET" ]; then
  mkdir -p "$TARGET"
  rsync -a --exclude data --exclude node_modules --exclude .git "$SRC/" "$TARGET/"
fi

# 4. Moving from the older version? Bring its saved email IDs, groups and sent log, once.
if [ -d "$OLD/data" ] && [ ! -f "$TARGET/data/book.json" ]; then
  mkdir -p "$TARGET/data"
  for f in book.json sent-log.txt; do if [ -f "$OLD/data/$f" ]; then cp "$OLD/data/$f" "$TARGET/data/$f"; fi; done
  MOVED=1
fi

# 5. Install, check, start.
cd "$TARGET"
echo "Installing (takes under a minute)..."
npm install --no-audit --no-fund --loglevel=error
echo "Running checks..."
if npm test >/tmp/nimantran-test.log 2>&1; then
  echo "Checks passed: $(grep -E '^# pass|^ℹ pass' /tmp/nimantran-test.log | head -1 | sed 's/^[#ℹ] //')"
else
  echo "Some checks failed. Details: /tmp/nimantran-test.log  (please share it when asking for help)"
fi
bash scripts/install-autostart.sh
echo ""
echo "Done. Nimantran version $(node -p "require('./package.json').version") is installed in $TARGET"
echo "Open it: click the Nimantran icon in the Dock, or go to http://localhost:3210"
if [ "${MOVED:-0}" = "1" ]; then
  echo "Your saved email IDs and groups were copied from the older version."
  echo "When everything works, you can delete the old folder: rm -rf \"$OLD\""
fi
