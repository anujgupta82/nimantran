#!/bin/bash
# Sends 4 test invites that differ ONLY in where the meeting link sits, to find what Gmail blocks.
# Uses Nimantran's own invite builder and the same Mail steps as Nimantran.
#
#   bash ~/nimantran/scripts/link-test.sh  <send-from address>  <send-to address>  ["<link>"]  ["<title>"]
#
# Optional: your own meeting link and title (in quotes), to test exactly the invite that failed.
#
# Then look at the send-to inbox (and the send-from inbox for "Message blocked" bounces).
set -e
FROM="$1"; TO="$2"; LINK="${3:-https://teams.microsoft.com/meet/1000000000009?p=ExampleOnly}"; TITLE="${4:-Nimantran link test}"
if [ -z "$FROM" ] || [ -z "$TO" ]; then
  echo "Usage: bash ~/nimantran/scripts/link-test.sh <send-from address> <send-to address>"; exit 1
fi
DIR="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$(mktemp -d "${TMPDIR:-/tmp}/nimantran-linktest.XXXXXX")"

FROM="$FROM" TO="$TO" OUT="$OUT" LINK="$LINK" TITLE="$TITLE" node -e '
const { buildInvite } = require(process.argv[1] + "/src/invite");
const fs = require("fs");
const link = process.env.LINK;
const opts = { organiserName: "Link Test", organiserEmail: process.env.FROM };
const variants = {
  "A no link": {},
  "B link in description only": { description: "Join: " + link },
  "C link as location (what Nimantran does now)": { link },
  "D link without https": { description: "Join: " + link.replace(/^https?:\/\//, "") },
};
let i = 0;
for (const [name, extra] of Object.entries(variants)) {
  const m = { title: process.env.TITLE + " " + name.slice(0, 1), date: "2026-12-31", start: String(10 + i) + ":00", end: String(10 + i) + ":30", organiserName: "Link Test", ...extra };
  const inv = buildInvite(m, [process.env.TO], opts);
  fs.writeFileSync(process.env.OUT + "/" + "ABCD"[i] + ".ics", inv.ics);
  fs.writeFileSync(process.env.OUT + "/" + "ABCD"[i] + ".subject", "Link test " + name);
  i++;
}
' "$DIR"

for X in A B C D; do
  SUBJECT="$(cat "$OUT/$X.subject")"
  osascript - "$SUBJECT" "$FROM" "$OUT/$X.ics" "$TO" <<'EOF'
on run argv
  set theFile to (POSIX file (item 3 of argv)) as alias
  tell application "Mail"
    set m to make new outgoing message with properties {subject:(item 1 of argv), visible:true}
    tell m
      set sender to (item 2 of argv)
      make new to recipient at end of to recipients with properties {address:(item 4 of argv)}
      tell content to make new attachment with properties {file name:theFile} at after the last paragraph
    end tell
    delay 2
    send m
  end tell
end run
EOF
  echo "Sent: $SUBJECT"
  sleep 5
done
echo
echo "Done. In 2-3 minutes, check $TO for the 4 \"Link test\" emails,"
echo "and $FROM for any \"Message blocked\" bounce. Tell me which of A, B, C, D arrived."
