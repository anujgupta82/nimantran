'use strict';
/**
 * Could an invite be missed? Each scenario below is a way an invite might slip through, run end to end on a made-up
 * WhatsApp file: the message must end up SENT (an invite went out) or WAITING (in "Needs your OK"), never dropped.
 * All names, places and numbers are invented.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

process.env.INVITE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'invite-misses-'));
const store = require('../src/store');
const auto = require('../src/auto');
const senders = require('../src/senders');
const { createMacMail, LIST_SCRIPT, SEND_SCRIPT } = require('../src/senders/mac-mail');
const { createWhatsApp } = require('../src/whatsapp');
const { createFakeWhatsApp } = require('./helpers/fake-whatsapp');

let hasSqlite = true;
try { execFileSync('sqlite3', ['-version']); } catch { hasSqlite = false; }

const calls = [];
const unfold = (s) => s.replace(/\r\n /g, '');
senders.setSender(createMacMail({ run: async (script, args) => { if (script === SEND_SCRIPT) calls.push({ subject: args[0], ics: unfold(fs.readFileSync(args[2], 'utf8')) }); return script === LIST_SCRIPT ? 'Gmail\tme@example.com\tTest User\n' : 'ok'; }, outbox: path.join(store.DATA, 'outbox') }));
store.saveGroup({ id: store.MY_IDS, members: ['me@example.com'] });
store.saveSettings({ sendFrom: 'me@example.com' });
const PA = { jid: '100000000000091@lid', name: 'Office PA' };
const SAMPLE_PDF = path.join(__dirname, 'fixtures', 'invite.pdf');

let n = 0;
/** One scenario: a fresh watched group, its messages, one check (trial over). Returns what came of it. */
async function scenario(msgs, { runs = [60], start = Date.parse('2099-12-28T09:00:00+05:30') } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-wa-miss-'));
  const G = `1203630000000${String(++n).padStart(5, '0')}@g.us`;
  const wa = createFakeWhatsApp(dir).chat(G, `Example group ${n}`);
  auto.setWhatsApp(createWhatsApp({ dir, snapshotDir: path.join(dir, 'snap') }));
  auto.saveWatch([{ jid: G, name: `Example group ${n}`, type: 'group' }]);
  const at = (min) => start + min * 60000;
  // fresh state: switched on before the messages, trial over
  // each scenario starts with nothing sent and nothing waiting
  for (const f of ['auto.json', 'watch-cache.json', 'sent-log.txt', 'sent-details.json', 'sources.json', 'handled.json', 'pending.json', 'activity.json']) fs.rmSync(path.join(store.DATA, f), { force: true });
  auto.configure({ enabled: true });
  const s = JSON.parse(fs.readFileSync(path.join(store.DATA, 'auto.json'), 'utf8'));
  Object.assign(s, { trialStart: '2020-01-01T00:00:00.000Z', startedAt: new Date(start - 60000).toISOString(), seen: {}, lastRun: null });
  fs.writeFileSync(path.join(store.DATA, 'auto.json'), JSON.stringify(s));
  fs.writeFileSync(path.join(store.DATA, 'watch-cache.json'), JSON.stringify({ firstSeen: { [G]: new Date(start - 60000).toISOString() } }));
  const before = calls.length;
  const pendingBefore = new Set(auto.pendingList().map((p) => p.id));
  const add = (m) => wa.message({ jid: G, member: m.fromMe ? undefined : PA, ...m, at: at(m.min || 0) });
  for (const m of msgs.filter((x) => !x.late)) add(m);
  const results = [];
  for (const [i, r] of runs.entries()) {
    if (i === 1) for (const m of msgs.filter((x) => x.late)) add(m);       // arrives on this Mac after the first check
    results.push(await auto.run({ now: new Date(at(r)) }));
  }
  const sent = calls.slice(before).map((c) => (/SUMMARY:(.*)/.exec(c.ics) || [])[1] || c.subject);
  const sentIcs = calls.slice(before).map((c) => c.ics);
  const waiting = auto.pendingList().filter((p) => !pendingBefore.has(p.id));
  const waitingTitles = waiting.map((p) => (p.meeting && p.meeting.title) || p.original);
  return { sent, sentIcs, waiting, waitingTitles, caught: sent.length + waiting.length, results, G };
}

// [name, messages, at least this many invites caught (sent or waiting), what one of them should look like]
const CASES = [
  ['Government circular wording', [{ text: 'A meeting will be held under the chairmanship of Secretary, Example Ministry on 30.12.2099 at 11:00 AM in Committee Room, Example Bhawan. All officers are requested to attend.' }], 1, /30.12.2099|Secretary|meeting/i],
  ['Dotted date, "Room No."', [{ text: 'Review meeting on 30.12.2099 at 11:00 AM in Room No. 4009' }], 1, /Review meeting/],
  ['No meeting word: a visit', [{ text: 'Visit of Secretary to Example Bhawan on 30 Dec 2099 at 11 am' }], 1, /Visit/],
  ['24-hour "1100 hrs"', [{ text: 'Budget review on 30th Dec 2099, 1100 hrs, Room 2' }], 1, /Budget review/],
  ['"12 noon"', [{ text: 'Budget review 30 December 2099 at 12 noon, Room 2' }], 1, /Budget review/],
  ['"3:30 to 4:30 PM", month first', [{ text: 'Budget review Dec 30, 2099 3:30 to 4:30 PM' }], 1, /Budget review/],
  ['Slashed date, 24-hour range', [{ text: 'Budget review 30/12/2099 15:00-16:00' }], 1, /Budget review/],
  ['Outlook "When:" forward', [{ text: 'Subject: Example review\nWhen: Wednesday, December 30, 2099 3:00 PM-4:00 PM (UTC+05:30) Chennai, Kolkata, Mumbai, New Delhi.\nWhere: Microsoft Teams Meeting' }], 1, /Example review/],
  ['Google Calendar forward', [{ text: 'Example review\nWednesday 30 Dec 2099 · 3:00 – 4:00pm\nTime zone: Asia/Kolkata\nGoogle Meet joining info\nVideo call link: https://meet.google.com/abc-defg-hij' }], 1, /Example review/],
  ['Teams invite with no date', [{ text: 'Microsoft Teams meeting\nJoin on your computer, mobile app or room device\nhttps://teams.microsoft.com/l/meetup-join/19%3ameeting_x\nMeeting ID: 400 000 000 000\nPasscode: Ex1mpl' }], 1, null],
  ['No am/pm', [{ text: 'Example review meeting tomorrow at 4' }], 1, null],
  ['"Kindly attend … today at 4 pm"', [{ text: 'Kindly attend the Example review meeting today at 4 pm in Room 5' }], 1, /Example review/],
  ['Day after tomorrow', [{ text: 'Day after tomorrow 11 am review with Example vendor' }], 1, null],
  ['Next Monday', [{ text: 'Next Monday 3 pm sync with Example team' }], 1, null],
  ['Several meetings, one per line', [{ text: "Tomorrow's meetings:\n11:00 AM – Budget review (Room 2)\n3:00 PM – HR review (Room 4)" }], 2, /HR review/],
  ['Two invites a minute apart', [{ text: 'Budget review 30 Dec 2099 11 am, Room 2' }, { min: 1, text: 'HR review 30 Dec 2099 3 pm, Room 4' }], 2, /HR review/],
  ['Invite split over two messages', [{ text: 'Example steering committee meeting' }, { min: 1, text: '30 Dec 2099, 4 pm, Room 5' }], 1, /steering/i],
  ['Photo with a caption', [{ image: { caption: 'Example workshop on 30 Dec 2099 at 10 am, Hall 2' } }], 1, /workshop/i],
  ['PDF not downloaded yet', [{ doc: { name: 'Invitation.pdf' } }], 1, null],
  ['Posted by you', [{ fromMe: true, text: 'Example planning meeting 30 Dec 2099 4 pm, Room 5' }], 1, /planning/],
  ['WhatsApp formatting and a struck-out time', [{ text: '*Example review meeting*\n_30 Dec 2099_\n~11 am~ 12 noon\nRoom 5' }], 1, /Example review/],
  ['Asked as a question', [{ text: 'Can we have the Example review meeting on 30 Dec 2099 at 4 pm?' }], 1, null],
  ['"Rescheduled" with nothing earlier', [{ text: 'Example review meeting rescheduled to 30 Dec 2099 4 pm' }], 1, null],
  ['A reminder for a meeting never received', [{ text: 'Reminder: Example review today at 4 pm, Room 5' }], 1, /Example review/],
  ['Meeting and a deadline together', [{ text: 'Pre-bid meeting on 30 Dec 2099 at 11 am, Room 5. Last date of submission 5 Jan 2100.' }], 1, /Pre-bid/],
  ['Two days', [{ text: 'Example workshop 30-31 Dec 2099, 10 am to 5 pm, Hall 2' }], 1, /workshop/i],
  ['Only a time', [{ text: 'Meeting at 4 pm' }], 1, null],
  ['Emoji lines', [{ text: 'Example review\n📅 30 Dec 2099\n⏰ 4 PM\n📍 Room 5' }], 1, /Example review/],
  ['A long agenda', [{ text: 'Example quarterly review\n30 December 2099, 11:00 am – 1:00 pm\nCommittee Room\n\nAgenda:\n' + Array.from({ length: 60 }, (_, i) => `${i + 1}) Item about example topic number ${i + 1}`).join('\n') }], 1, /quarterly review/],
];

for (const [name, msgs, want, like] of CASES) {
  test(`Not missed: ${name}`, { skip: !hasSqlite && 'sqlite3 not installed' }, async () => {
    const r = await scenario(msgs);
    assert.ok(r.caught >= want, `${name}: caught ${r.caught} (sent: ${JSON.stringify(r.sent)}, waiting: ${JSON.stringify(r.waitingTitles)}), result ${JSON.stringify(r.results[0])}`);
    if (like) assert.ok([...r.sent, ...r.waitingTitles].some((t) => like.test(t)), `${name}: ${JSON.stringify([...r.sent, ...r.waitingTitles])}`);
  });
}

test('Not missed: a message that reaches this Mac late (the sender was offline)', { skip: !hasSqlite && 'sqlite3 not installed' }, async () => {
  // first check reads a message from 10:20; then a message sent at 10:05 arrives on this Mac
  const r = await scenario([{ min: 20, text: 'Good morning all' }, { min: 5, late: true, text: 'Example review meeting 30 Dec 2099 4 pm, Room 5' }], { runs: [40, 60] });
  assert.equal(r.caught, 1, JSON.stringify(r.results));
});

test('Not missed: two messages with the same time', { skip: !hasSqlite && 'sqlite3 not installed' }, async () => {
  const r = await scenario([{ min: 5, text: 'Good morning all' }, { min: 5, late: true, text: 'Example review meeting 30 Dec 2099 4 pm, Room 5' }], { runs: [20, 40] });
  assert.equal(r.caught, 1, JSON.stringify(r.results));
});

test('Not missed: a phone with its clock ahead', { skip: !hasSqlite && 'sqlite3 not installed' }, async () => {
  // the message says 12:00 but it is 10:20 on this Mac: it should not wait two hours
  const r = await scenario([{ min: 180, text: 'Example review meeting 30 Dec 2099 4 pm, Room 5' }], { runs: [80] });
  assert.equal(r.caught, 1, JSON.stringify(r.results));
});

test('Not missed: one unreadable file does not stop the rest', { skip: !hasSqlite && 'sqlite3 not installed' }, async () => {
  const r = await scenario([{ min: 1, doc: { name: 'Broken.pdf', asDir: true } }, { min: 10, text: 'Example review meeting 30 Dec 2099 4 pm, Room 5' }]);
  assert.ok(r.sent.some((t) => /Example review/.test(t)), JSON.stringify(r));
  assert.equal(r.results[0].error, null);
});

test('Not missed: the same weekly message again next week', { skip: !hasSqlite && 'sqlite3 not installed' }, async () => {
  const text = 'Weekly sync tomorrow 4 pm, Room 2';
  const r = await scenario([{ min: 0, text }, { min: 7 * 24 * 60, late: true, text }], { runs: [10, 7 * 24 * 60 + 10] });
  assert.equal(r.sent.length, 2, JSON.stringify(r));
  assert.notEqual(/DTSTART:(\S+)/.exec(r.sentIcs[0])[1], /DTSTART:(\S+)/.exec(r.sentIcs[1])[1]);
});

test('Not missed: same title on another day is not taken as a move of the first meeting', { skip: !hasSqlite && 'sqlite3 not installed' }, async () => {
  const r = await scenario([{ min: 0, text: 'Project review 29 Dec 2099 11 am, Room 2' }, { min: 30, late: true, text: 'Project review 31 Dec 2099 11 am, Room 2' }], { runs: [10, 50] });
  // either both are in calendars, or the second waits for "is this an update?" — the first is never moved silently
  const cancelledOrMoved = r.sentIcs.slice(1).some((ics) => /METHOD:CANCEL/.test(ics) || /SEQUENCE:[1-9]/.test(ics));
  assert.ok(!cancelledOrMoved || r.waiting.length, JSON.stringify(r.sent));
  assert.ok(r.caught >= 2, JSON.stringify(r));
});

test('Still ignored (not invites)', { skip: !hasSqlite && 'sqlite3 not installed' }, async () => {
  // an announcement with a date in one sentence and "call the helpdesk" in another is not a meeting
  const announcement = 'Dear Team,\nWe are pleased to share that Example Office is onboarding an example meal card under employee welfare. *This benefit will be effective from 04.01.2100.*\nAs part of this welfare benefit, an amount of *Rs. 500* will be added to your wallet.\n1. Wide acceptance at restaurants and 1,50,000+ outlets.\n2. For any queries, call the helpdesk.';
  const r = await scenario([{ text: 'Ok noted, thanks' }, { min: 3, text: 'Good morning all 🙏' }, { min: 6, text: 'Please share the file by EOD' }, { min: 9, text: 'Meeting starts in 10 mins' }, { min: 12, text: announcement }]);
  assert.equal(r.caught, 0, JSON.stringify(r));
});

test('A warning when WhatsApp on the Mac is closed or has received nothing for a day', { skip: !hasSqlite && 'sqlite3 not installed' }, async () => {
  auto.setAppCheck(() => false);
  let r = await scenario([{ text: 'Good morning all' }]);
  assert.match(r.results[0].health.warning, /not open on this Mac/);
  auto.setAppCheck(() => true);
  r = await scenario([{ text: 'Good morning all' }], { runs: [3 * 24 * 60] });
  assert.match(r.results[0].health.warning, /No new WhatsApp message has reached this Mac for 3 days/);
  r = await scenario([{ text: 'Good morning all' }], { runs: [60] });
  assert.equal(r.results[0].health.warning, null);
  auto.setAppCheck(null);
});

test('A reminder for a meeting already in your calendar is not sent twice', { skip: !hasSqlite && 'sqlite3 not installed' }, async () => {
  const r = await scenario([{ text: 'Example audit review 30 Dec 2099 4 pm, Room 5' }, { min: 30, late: true, text: 'Reminder: Example audit review on 30 Dec 2099 at 4 pm, Room 5' }], { runs: [10, 50] });
  assert.equal(r.sent.length, 1, JSON.stringify(r.sent));
  assert.equal(r.waiting.length, 0);
  assert.equal(r.results[1].skipped, 1);
});
