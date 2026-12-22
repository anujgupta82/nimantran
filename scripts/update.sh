#!/bin/bash
# Updates Nimantran from the newest nimantran*.zip in your Downloads folder
# (e.g. nimantran-main.zip from GitHub's "Download ZIP"). Your saved data is kept.
#   bash ~/nimantran/scripts/update.sh
set -euo pipefail
ZIP="$(ls -t "$HOME"/Downloads/nimantran*.zip 2>/dev/null | head -1 || true)"
if [ -z "$ZIP" ]; then
  echo "No nimantran zip found in Downloads. If your browser already unzipped it, run instead:"
  echo "  bash ~/Downloads/<the nimantran folder>/scripts/install.sh"
  exit 1
fi
echo "Using: $ZIP"
TMP="$(mktemp -d)"
unzip -q "$ZIP" -d "$TMP"
SRC="$(dirname "$(dirname "$(ls "$TMP"/*/scripts/install.sh | head -1)")")"
if [ ! -f "$SRC/package.json" ]; then echo "That zip does not contain Nimantran."; exit 1; fi
bash "$SRC/scripts/install.sh"
rm -rf "$TMP"
