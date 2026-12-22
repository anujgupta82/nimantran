'use strict';
/**
 * Sends invites through the Mail app on this Mac (AppleScript via osascript).
 * - listAccounts(): every email address of every enabled account in Mail
 * - send(): a new email from the chosen address, the .ics invite attached; sent at once, or opened
 *   in Mail for you to check and press Send yourself (review = true)
 * The first time, macOS asks whether "node" may control "Mail": click OK.
 */
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

// Lists every enabled account. Some accounts (e.g. Gmail added through macOS Internet Accounts) report
// no "email addresses"; for those the login name is used when it is an email address.
// The first line, "#accounts<TAB>n", says how many accounts Mail has, to explain an empty list.
const LIST_SCRIPT = `
tell application "Mail"
  set allAccounts to every account
  set out to "#accounts" & tab & (count of allAccounts) & linefeed
  repeat with a in allAccounts
    set isOn to true
    try
      set isOn to enabled of a
    end try
    if isOn then
      set accName to ""
      try
        set accName to name of a
      end try
      set fullName to ""
      try
        set fullName to full name of a
      end try
      set addrs to {}
      try
        set addrs to email addresses of a
      end try
      if (count of addrs) is 0 then
        try
          set u to user name of a
          if u contains "@" then set addrs to {u}
        end try
      end if
      repeat with e in addrs
        set out to out & accName & tab & (e as text) & tab & fullName & linefeed
      end repeat
    end if
  end repeat
  return out
end tell`;

// Arguments arrive as argv, never pasted into the script text, so nothing in a title can break it.
const SEND_SCRIPT = `
on run argv
  set theSubject to item 1 of argv
  set theBody to item 2 of argv
  set theSender to item 3 of argv
  set filePath to item 4 of argv
  set reviewFirst to ((item 5 of argv) is "1")
  set recips to items 6 thru -1 of argv
  tell application "Mail"
    -- With an invite file: the file ONLY, no email text. Text made by a script gets wrapped by Mail in its
    -- "link preview" layout, and Gmail blocks that (DKIM did not pass). The meeting details are in the invite.
    -- Always visible: some macOS versions drop attachments from hidden drafts.
    if filePath is not "" then
      set m to make new outgoing message with properties {subject:theSubject, visible:true}
    else
      set m to make new outgoing message with properties {subject:theSubject, content:theBody & return & return, visible:true}
    end if
    tell m
      set sender to theSender
      repeat with r in recips
        make new to recipient at end of to recipients with properties {address:(r as text)}
      end repeat
      if filePath is not "" then
        set theFile to (POSIX file filePath) as alias
        tell content to make new attachment with properties {file name:theFile} at after the last paragraph
      end if
    end tell
    delay 2
    if reviewFirst then
      activate
    else
      send m
    end if
  end tell
  return "ok"
end run`;

function osascript(script, args = [], timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    execFile('/usr/bin/osascript', ['-e', script, ...args], { timeout: timeoutMs }, (err, stdout, stderr) => {
      if (err) return reject(new Error(explain(String(stderr || err.message))));
      resolve(String(stdout));
    });
  });
}

function explain(msg) {
  if (/-1743|not allowed|Not authorized/i.test(msg)) {
    return 'macOS has not allowed this utility to control Mail. Open System Settings → Privacy & Security → Automation, find "Nimantran", and switch on "Mail". If "Nimantran" isn\'t listed, run the update (guide: Installing a newer version) so the utility runs inside the Nimantran app, then click ↻ Refresh.';
  }
  if (/-600|isn.t running|Application isn/i.test(msg)) return 'Mail could not be opened. Open the Mail app once, then try again.';
  return 'Mail reported a problem: ' + msg.trim().split('\n').pop();
}

function parseAccounts(out) {
  const seen = new Set();
  return String(out).split(/\r?\n/).filter((l) => !l.startsWith('#')).map((l) => l.split('\t')).filter((p) => p.length >= 2 && p[1].includes('@'))
    .map(([account, email, fullName]) => ({ account: account.trim(), email: email.trim().toLowerCase(), fullName: (fullName || '').trim() }))
    .filter((a) => (seen.has(a.email) ? false : seen.add(a.email)));
}

function createMacMail({ run = osascript, outbox } = {}) {
  let cache = { at: 0, list: null };
  return {
    name: 'Mac Mail',
    async listAccounts(fresh = false) {
      if (!fresh && cache.list && Date.now() - cache.at < 60000) return cache.list;
      const out = await run(LIST_SCRIPT, [], 120000); // long enough to answer macOS's permission question
      const list = parseAccounts(out);
      if (!list.length) {
        const n = Number((/#accounts\t(\d+)/.exec(out) || [])[1] || 0);
        throw new Error(n
          ? `Mail has ${n} account(s), but none is switched on with an email address. In Mail → Settings → Accounts, check each account is enabled.`
          : 'Mail has no accounts set up. Add your Gmail or NIC account in Mail → Settings → Accounts, then click ↻ Refresh.');
      }
      cache = { at: Date.now(), list };
      return list;
    },
    async send({ from, to, subject, text, ics, review }) {
      const accounts = await this.listAccounts();
      const acc = accounts.find((a) => a.email === String(from.email || '').toLowerCase());
      if (!acc) throw new Error(`"${from.email}" is not an account in Mail on this Mac. Pick one from the Send from list.`);
      let file = '';
      if (ics) { // no ics = a plain email (the "Add to Google Calendar" backup)
        const dir = path.join(outbox, Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
        fs.mkdirSync(dir, { recursive: true });
        const base = String(subject || '').replace(/^Invitation:\s*/, '').replace(/\s*@.*$/, '')
          .replace(/[^A-Za-z0-9 _.-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'invite';
        file = path.join(dir, `${base}.ics`);
        fs.writeFileSync(file, ics);
      }
      const name = from.name || acc.fullName;
      const sender = name ? `${name.replace(/[<>"]/g, '')} <${acc.email}>` : acc.email;
      await run(SEND_SCRIPT, [subject, text, sender, file, review ? '1' : '0', ...to], 90000);
      return { message: review ? `The invite is open in Mail. Check it and press Send there (from ${acc.email}).` : `Invite sent from ${acc.email} to ${to.join(', ')}` };
    },
  };
}

// remove invite files older than a day
function cleanOutbox(outbox) {
  try {
    for (const d of fs.readdirSync(outbox)) {
      const p = path.join(outbox, d);
      if (Date.now() - fs.statSync(p).mtimeMs > 864e5) fs.rmSync(p, { recursive: true, force: true });
    }
  } catch { /* nothing to clean */ }
}

module.exports = { createMacMail, parseAccounts, cleanOutbox, LIST_SCRIPT, SEND_SCRIPT };
