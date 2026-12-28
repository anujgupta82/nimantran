'use strict';
// Automatic mode (v2.0): made-up WhatsApp chat file + a stand-in for Mail. All names and numbers are invented.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

process.env.INVITE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'invite-auto-'));
const store = require('../src/store');
const auto = require('../src/auto');
const senders = require('../src/senders');
const { createMacMail, LIST_SCRIPT, SEND_SCRIPT } = require('../src/senders/mac-mail');
const { createWhatsApp } = require('../src/whatsapp');
const { createFakeWhatsApp } = require('./helpers/fake-whatsapp');
const { parse } = require('../src/parser');
const { meetingFromParse } = require('../src/meeting');

let hasSqlite = true;
try { execFileSync('sqlite3', ['-version']); } catch { hasSqlite = false; }

const GROUP = '120363000000000001@g.us';
const RAVI = '911111111111@s.whatsapp.net';
const FAMILY = '912222222222@s.whatsapp.net';
const PRIYA = { jid: '913333333333@s.whatsapp.net', name: 'Priya Nair' };

function fields(text, ref = new Date('2026-12-23T06:00:00Z')) {
  return meetingFromParse(parse(text, { ref, receivedSetByUser: true }), { originalText: text, attachments: [] });
}
const verdict = (text, opts) => auto.classify(fields(text, opts), text, false).verdict;

test('Sure / unsure / ignore', () => {
  assert.equal(verdict('Review of Example Platform\n24 December 2026\n4:00 – 5:00pm\nJoin: https://teams.microsoft.com/meet/1000000000002?p=Ex'), 'sure');
  assert.equal(verdict('Budget review tomorrow 11 am, Committee Room'), 'sure');           // tomorrow: the message date is exact
  assert.equal(verdict('Sync with vendor Thursday 3 pm, Room 5'), 'unsure');                 // which Thursday?
  assert.equal(verdict('Discussion on Example bid, 12 PM, CEO Office'), 'unsure');           // no date
  assert.equal(verdict('Meeting with Example team is postponed to 2 January 2027, 3pm'), 'unsure');
  assert.equal(verdict('Can we meet tomorrow at 3 pm?'), 'unsure');                          // a question about a meeting: asked, never dropped
  assert.equal(verdict('Any update on the file?'), 'ignore');                                // a question, no meeting
  // meeting words and a time are never dropped silently, even with "share the …" (once read as a deadline)
  assert.notEqual(verdict('Presentations today 3 pm. We will share the revised schedule shortly.'), 'ignore');
  assert.equal(verdict('Please submit the report by 5 pm on 24 December 2026'), 'ignore');   // a deadline
  assert.equal(verdict('Meeting starts in 10 mins'), 'ignore');                              // a reminder
  assert.equal(verdict('Ok sir, noted'), 'ignore');
  assert.equal(verdict('Lunch at 1 pm tomorrow?'), 'ignore');
});

test('Schedule: weekdays and weekends in IST; a missed time runs once', () => {
  const s = auto.DEFAULT_SCHEDULE;
  // Monday 28-12-2026 09:30 IST -> last due 08:00, next 10:00
  const mon = new Date('2026-12-28T04:00:00Z');
  assert.equal(auto.latestDue(mon, s).toISOString(), '2026-12-28T02:30:00.000Z');
  assert.equal(auto.nextRun(mon, s).toISOString(), '2026-12-28T04:30:00.000Z');
  // Saturday 26-12-2026 11:00 IST -> last due 10:00, next 14:00
  const sat = new Date('2026-12-26T05:30:00Z');
  assert.equal(auto.latestDue(sat, s).toISOString(), '2026-12-26T04:30:00.000Z');
  assert.equal(auto.nextRun(sat, s).toISOString(), '2026-12-26T08:30:00.000Z');
  // Monday 07:00 IST: nothing since Sunday 22:00
  assert.equal(auto.latestDue(new Date('2026-12-28T01:30:00Z'), s).toISOString(), '2026-12-27T16:30:00.000Z');
  assert.deepEqual(auto.cleanSchedule('8:00, 10, 22.00'), ['08:00', '10:00', '22:00']);
  assert.throws(() => auto.cleanSchedule('25:00'), /not a time/);
});

test('Automatic run: watched chats only, 5-minute wait, trial, then sure ones go out on their own', { skip: !hasSqlite && 'sqlite3 not installed' }, async () => {
  const calls = [];
  senders.setSender(createMacMail({ run: async (script, args) => { if (script === SEND_SCRIPT) calls.push({ subject: args[0], to: args.slice(4), ics: fs.readFileSync(args[2], 'utf8') }); return script === LIST_SCRIPT ? 'Gmail\tme@example.com\tTest User\n' : 'ok'; }, outbox: path.join(store.DATA, 'outbox') }));
  store.saveGroup({ id: store.MY_IDS, members: ['me@example.com', 'me@example.org'] });
  store.saveSettings({ sendFrom: 'me@example.com' });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-wa-'));
  const wa = createFakeWhatsApp(dir).chat(GROUP, 'Example Division group').chat(RAVI, 'Ravi Kumar').chat(FAMILY, 'Family');
  auto.setWhatsApp(createWhatsApp({ dir, snapshotDir: path.join(dir, 'snap') }));

  // chat names are listed for picking; no messages
  const names = (await auto.whatsapp().listChats()).map((c) => c.name).sort();
  assert.deepEqual(names, ['Example Division group', 'Family', 'Ravi Kumar']);
  auto.saveWatch([{ jid: GROUP, name: 'Example Division group' }, { jid: RAVI, name: 'Ravi Kumar' }]);

  const t0 = Date.now();
  auto.configure({ enabled: true });                       // from now on; 3-day trial starts
  const at = (min) => t0 + min * 60000;

  wa.message({ jid: GROUP, member: PRIYA, at: at(1), text: 'Review of Example Platform\n30 December 2099\n4:00 – 5:00pm\nJoin: https://teams.microsoft.com/meet/1000000000002?p=Ex' });
  wa.message({ jid: GROUP, member: PRIYA, at: at(20), text: 'Ok noted' });
  wa.message({ jid: RAVI, at: at(30), text: 'Sync with vendor Thursday 3 pm, Room 5' });
  wa.message({ jid: FAMILY, at: at(31), text: 'Family dinner meeting 30 December 2099 8 pm at home' }); // not watched: never read
  wa.message({ jid: RAVI, at: at(58), text: 'Budget review 31 December 2099 11 am, Committee Room' }); // only 2 minutes old at run time

  // run at t0 + 60 min, during the trial: everything waits for the user's OK
  let r = await auto.run({ now: new Date(at(60)) });
  assert.equal(r.error, null);
  assert.equal(calls.length, 0, 'nothing is sent during the trial');
  let pending = auto.pendingList();
  assert.deepEqual(pending.map((p) => p.meeting.title).sort(), ['Review of Example Platform', 'Sync with vendor']);
  const review = pending.find((p) => p.meeting.title === 'Review of Example Platform');
  assert.equal(review.trial, true);
  assert.equal(review.chat, 'Example Division group');
  assert.equal(review.sender, 'Priya Nair');
  assert.match(review.original, /Review of Example Platform/);
  assert.match(pending.find((p) => p.meeting.title === 'Sync with vendor').reason, /weekday/);
  assert.ok(!pending.some((p) => /Family|Budget/.test(p.original)), 'unwatched chat and too-new message are not there');

  // the user sends the trial one, and ignores the other
  const d = await auto.decide(review.id, { action: 'send' });
  assert.equal(d.done, true);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].to, ['me@example.com', 'me@example.org']);
  await auto.decide(pending.find((p) => p.meeting.title === 'Sync with vendor').id, { action: 'ignore' });
  assert.equal(auto.pendingList().length, 0);

  // trial over: the next run sends the sure one (now old enough) on its own
  const s = JSON.parse(fs.readFileSync(path.join(store.DATA, 'auto.json'), 'utf8'));
  s.trialStart = new Date(t0 - 4 * 864e5).toISOString();
  fs.writeFileSync(path.join(store.DATA, 'auto.json'), JSON.stringify(s));
  r = await auto.run({ now: new Date(at(120)) });
  assert.equal(r.done, 1);
  assert.equal(calls.length, 2);
  assert.match(calls[1].subject, /^Invitation: Budget review @ /);
  assert.ok(!calls.some((c) => /Family/.test(c.subject)));

  // the same invite forwarded again later: already in the calendar, nothing sent
  wa.message({ jid: RAVI, at: at(130), text: 'Budget review 31 December 2099 11 am, Committee Room' });
  // and a clear cancellation of the first meeting: cancelled on its own
  wa.message({ jid: GROUP, member: PRIYA, at: at(140), text: 'Review of Example Platform scheduled for 30 December 2099 stands cancelled.' });
  // and a PDF invitation (with its agenda) from Ravi
  wa.message({ jid: RAVI, at: at(150), doc: { file: path.join(__dirname, 'fixtures', 'mock-invite-email.pdf'), name: 'Invitation.pdf' } });
  wa.message({ jid: RAVI, at: at(150.5), doc: { file: path.join(__dirname, 'fixtures', 'mock-agenda.pdf'), name: 'Agenda.pdf' } });
  r = await auto.run({ now: new Date(at(200)) });
  assert.equal(r.skipped, 1, 'the forwarded repeat is skipped');
  const cancel = calls.find((c) => /^Cancelled: Review of Example Platform/.test(c.subject));
  assert.ok(cancel, 'the clear cancellation went out');
  assert.match(cancel.ics, /METHOD:CANCEL/);
  const act = auto.activity().map((a) => a.type);
  for (const t of ['sent', 'skipped', 'cancelled', 'ignored', 'waiting']) assert.ok(act.includes(t), `activity has "${t}"`);

  // a second run with nothing new does nothing
  const n = calls.length;
  r = await auto.run({ now: new Date(at(260)) });
  assert.equal(calls.length, n);
  assert.equal(r.done + r.waiting + r.skipped, 0);
});

test('WhatsApp not installed: a clear message, nothing else happens', async () => {
  const wa = createWhatsApp({ dir: path.join(os.tmpdir(), 'no-such-whatsapp'), snapshotDir: path.join(os.tmpdir(), 'nimantran-snap-x') });
  const c = await wa.check();
  assert.equal(c.ok, false);
  assert.equal(c.code, 'not-installed');
  assert.match(c.message, /Install WhatsApp/);
});

test('The copy of the WhatsApp chat file is deleted straight after each read', { skip: !hasSqlite && 'sqlite3 not installed' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-wa2-'));
  createFakeWhatsApp(dir).chat(GROUP, 'Example Division group').message({ jid: GROUP, member: PRIYA, at: Date.now() - 600000, text: 'Hello' });
  const snap = path.join(dir, 'snap');
  const w = createWhatsApp({ dir, snapshotDir: snap });
  await w.listChats();
  await w.messages([GROUP], new Date(Date.now() - 864e5));
  assert.deepEqual(fs.readdirSync(snap), []);
});
