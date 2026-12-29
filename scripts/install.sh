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
# whatever still holds Nimantran's port (an older copy started some other way) is stopped too
PIDS="$(lsof -ti tcp:3210 -sTCP:LISTEN 2>/dev/null || true)"
if [ -n "$PIDS" ]; then kill $PIDS 2>/dev/null || true; sleep 1; fi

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
NEW_VERSION="$(node -p "require('./package.json').version")"
# 6. Is the new version the one running? (an older copy still running, or an older download unzipped, shows here)
RUNNING=""
for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
  RUNNING="$(curl -s --max-time 2 http://127.0.0.1:3210/api/version 2>/dev/null | sed -n 's/.*"version":"\([^"]*\)".*/\1/p')"
  [ -n "$RUNNING" ] && break
  sleep 1
done
echo ""
if [ "$RUNNING" = "$NEW_VERSION" ]; then
  echo "Done. Nimantran version $NEW_VERSION is installed in $TARGET and running."
elif [ -n "$RUNNING" ]; then
  echo "Installed version $NEW_VERSION, but version $RUNNING is still the one running."
  echo "Quit Nimantran (right-click its Dock icon > Quit), then open it again from Applications."
else
  echo "Installed version $NEW_VERSION. It isn't answering yet: open the Nimantran app from Applications."
fi
if [ "$RUNNING" != "$NEW_VERSION" ]; then
  echo "This download was version $NEW_VERSION. If you expected a newer one, your browser may have saved the new"
  echo "download as \"nimantran-mac (1).zip\" (or (2), (3)...): unzip that file instead."
fi
echo ""
echo "Open it: click the Nimantran icon in the Dock, or go to http://localhost:3210"
if [ "${MOVED:-0}" = "1" ]; then
  echo "Your saved email IDs and groups were copied from the older version."
  echo "When everything works, you can delete the old folder: rm -rf \"$OLD\""
fi
