#!/bin/bash
# Stops Nimantran and removes its app and Login Item (also those of earlier "Meeting Invite" versions).
# Your saved email IDs, groups and sent log stay in the data folder.
DIR="$(cd "$(dirname "$0")/.." && pwd)"
OLD_PLIST="$HOME/Library/LaunchAgents/in.negd.meeting-invite.plist"
if [ -f "$OLD_PLIST" ]; then launchctl unload "$OLD_PLIST" 2>/dev/null || true; rm -f "$OLD_PLIST"; fi
for A in "$HOME/Applications/Nimantran.app" "$HOME/Applications/Meeting Invite.app"; do
  if pgrep -f "$(basename "$A")/Contents/MacOS" >/dev/null; then osascript -e "tell application \"$A\" to quit" >/dev/null 2>&1 || true; sleep 1; fi
  rm -rf "$A"
done
for N in "Nimantran" "Meeting Invite"; do
  osascript -e "tell application \"System Events\" to delete (every login item whose name is \"$N\")" >/dev/null 2>&1 || true
done
pkill -f "$DIR/src/index.js" 2>/dev/null || true
pkill -f "negd-meeting-invite/src/index.js" 2>/dev/null || true
echo "Nimantran stopped and removed from Applications and Login Items."
