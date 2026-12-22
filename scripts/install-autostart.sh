#!/bin/bash
# Installs the "Nimantran" app in ~/Applications and opens it at every login.
# The app keeps the utility running (checks every minute) and is what macOS asks about when the
# utility first talks to Mail: "Nimantran" wants access to control "Mail" -> OK.
# Clicking its Dock icon opens http://localhost:3210. Quitting it stops the utility.
set -euo pipefail
DIR="$(cd "$(dirname "$0")/.." && pwd)"
NODE="$(command -v node || true)"
APP="$HOME/Applications/Nimantran.app"
# earlier versions (called "Meeting Invite") are cleaned up below
OLD_APP="$HOME/Applications/Meeting Invite.app"
OLD_PLIST="$HOME/Library/LaunchAgents/in.negd.meeting-invite.plist"

if [ -z "$NODE" ]; then echo "Node.js not found. Install it first (guide, Step 3)."; exit 1; fi
case "$DIR" in
  "$HOME/Documents"*|"$HOME/Desktop"*|"$HOME/Downloads"*)
    echo "Please move this folder out of Documents/Desktop/Downloads first (e.g. to ~/nimantran)."; exit 1;;
esac
mkdir -p "$DIR/data/logs" "$HOME/Applications"

# 1. Stop any earlier copy: the old background agent, an old app, a utility already running.
if [ -f "$OLD_PLIST" ]; then launchctl unload "$OLD_PLIST" 2>/dev/null || true; rm -f "$OLD_PLIST"; fi
for A in "$APP" "$OLD_APP"; do
  if pgrep -f "$(basename "$A")/Contents/MacOS" >/dev/null; then osascript -e "tell application \"$A\" to quit" >/dev/null 2>&1 || true; sleep 1; fi
done
rm -rf "$OLD_APP"
osascript -e 'tell application "System Events" to delete (every login item whose name is "Meeting Invite")' >/dev/null 2>&1 || true
pkill -f "negd-meeting-invite/src/index.js" 2>/dev/null || true
pkill -f "$DIR/src/index.js" 2>/dev/null || true
pkill -f "node src/index.js" 2>/dev/null || true
sleep 1

# 2. Build the app (a stay-open AppleScript applet) with this folder's paths written in.
SCRIPT="$(mktemp "${TMPDIR:-/tmp}/nimantran.XXXXXX").applescript"
cat > "$SCRIPT" <<EOF
property appDir : "$DIR"
property nodePath : "$NODE"

on run
  my ensureServer()
end run

-- clicking the Dock icon: make sure it runs, then open the page
on reopen
  my ensureServer()
  delay 1
  open location "http://localhost:3210"
end reopen

-- every 60 seconds: restart the utility if it has stopped
on idle
  my ensureServer()
  return 60
end idle

on ensureServer()
  try
    do shell script "/usr/bin/curl -s -o /dev/null -m 3 http://127.0.0.1:3210/api/book"
  on error
    do shell script "cd " & quoted form of appDir & " && " & quoted form of nodePath & " " & quoted form of (appDir & "/src/index.js") & " >> " & quoted form of (appDir & "/data/logs/out.log") & " 2>&1 &"
  end try
end ensureServer

on quit
  try
    do shell script "/usr/bin/pkill -f " & quoted form of (appDir & "/src/index.js")
  end try
  continue quit
end quit
EOF
rm -rf "$APP"
osacompile -s -o "$APP" "$SCRIPT"
rm -f "$SCRIPT"

# 3. Open it at every login (macOS may ask whether Terminal may control "System Events": click OK).
if osascript -e 'tell application "System Events" to delete (every login item whose name is "Nimantran")' \
             -e "tell application \"System Events\" to make login item at end with properties {path:\"$APP\", hidden:true}" >/dev/null 2>&1; then
  LOGIN="added to Login Items"
else
  LOGIN="NOT added to Login Items: add it yourself in System Settings > General > Login Items > + > Applications > Nimantran"
fi

# 4. Start it now.
open "$APP"
for i in 1 2 3 4 5 6 7 8 9 10; do
  if curl -s -o /dev/null -m 2 http://127.0.0.1:3210/api/book; then break; fi
  sleep 1
done
if curl -s -o /dev/null -m 2 http://127.0.0.1:3210/api/book; then
  echo "Nimantran is running: http://localhost:3210"
else
  echo "Nimantran app started, but the page is not answering yet. Check: tail -20 \"$DIR/data/logs/out.log\""
fi
echo "App: $APP ($LOGIN)"
