'use strict';
// Replies to an invite (v2.2): new time, postponed, cancelled. Always wait for the user's OK. All data is invented.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

process.env.INVITE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'invite-replies-'));
const store = require('../src/store');
const auto = require('../src/auto');
const senders = require('../src/senders');
const { createMacMail, LIST_SCRIPT, SEND_SCRIPT } = require('../src/senders/mac-mail');
const { createWhatsApp } = require('../src/whatsapp');
const { createFakeWhatsApp } = require('./helpers/fake-whatsapp');

let hasSqlite = true;
try { execFileSync('sqlite3', ['-version']); } catch { hasSqlite = false; }

const GROUP = '120363000000000021@g.us';
const PA = { jid: '100000000000031@lid', name: 'Office PA' };
const HEAD = { jid: '100000000000032@lid', name: 'Division Head' };
const uidOf = (ics) => /UID:(\S+)/.exec(ics)[1];

test('What a reply says', () => {
  const at = new Date('2026-12-27T16:18:00+05:30');
  const cases = {
    'We will have this meeting later @all, I will separately discuss the RTI in the evening over phone': 'postpone',
    'Postponed. New date will be intimated': 'postpone',
    'Moved to 5 pm': 'update',
    'Postponed to 30 December 4 pm': 'update',
    'Shifted to tomorrow 11 am': 'update',
    '5 pm instead': 'update',
    'This stands cancelled': 'cancel',
    'Meeting will not be held today': 'cancel',
    'Noted': null,
    'Will attend': null,
    'I will join at 4 pm': null,
    'Please share the deck before the meeting': null,
  };
  for (const [t, want] of Object.entries(cases)) assert.equal(auto.replyIntent(t, at), want, t);
  // not a reply: only clear wording, and the day named before "postponed" is the old day
  assert.equal(auto.replyIntent("Tomorrow's review meeting is postponed", at, true), 'postpone');
  assert.equal(auto.replyIntent('Agenda to be shared later. Meeting 30 Dec 4 pm', at, true), null);
});

test('Replies: postponed, then moved, then cancelled; each only with your OK', { skip: !hasSqlite && 'sqlite3 not installed' }, async () => {
  const calls = [];
  senders.setSender(createMacMail({ run: async (script, args) => { if (script === SEND_SCRIPT) calls.push({ subject: args[0], to: args.slice(4), ics: fs.readFileSync(args[2], 'utf8') }); return script === LIST_SCRIPT ? 'Gmail\tme@example.com\tTest User\n' : 'ok'; }, outbox: path.join(store.DATA, 'outbox') }));
  store.saveGroup({ id: store.MY_IDS, members: ['me@example.com', 'me@example.org'] });
  store.saveSettings({ sendFrom: 'me@example.com' });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-wa-replies-'));
  const wa = createFakeWhatsApp(dir).chat(GROUP, 'Example Division group');
  auto.setWhatsApp(createWhatsApp({ dir, snapshotDir: path.join(dir, 'snap') }));
  auto.saveWatch([{ jid: GROUP, name: 'Example Division group', type: 'group' }]);
  const t0 = Date.now();
  auto.configure({ enabled: true });
  const s = JSON.parse(fs.readFileSync(path.join(store.DATA, 'auto.json'), 'utf8'));
  s.trialStart = new Date(t0 - 4 * 864e5).toISOString();           // trial over: sure invites go out on their own
  fs.writeFileSync(path.join(store.DATA, 'auto.json'), JSON.stringify(s));
  const at = (min) => t0 + min * 60000;

  // the invite goes out on its own
  wa.message({ jid: GROUP, member: PA, at: at(1), id: 'INVITE000000000001', text: 'Dear all,\n\nExample review & RTI\n30 December 2099\n4:00 – 5:00pm\nVenue: Room 5' });
  wa.message({ jid: GROUP, member: HEAD, at: at(1.5), text: 'Yes mam 👍🏻' });   // a short reply in the same burst: not part of the invite
  wa.message({ jid: GROUP, member: PA, at: at(10), id: 'HELLO0000000000001', text: 'Good morning all' });
  let r = await auto.run({ now: new Date(at(30)) });
  assert.equal(r.done, 1);
  const uid = uidOf(calls[0].ics);
  assert.match(calls[0].ics, /SUMMARY:Example review & RTI\r?\n/);

  // a reply saying "later": waits for your OK, about that meeting; "Noted" and a reply to small talk change nothing
  wa.message({ jid: GROUP, member: HEAD, at: at(40), replyTo: 'INVITE000000000001', text: 'We will have this meeting later @all, I will separately discuss the RTI in the evening over phone' });
  wa.message({ jid: GROUP, member: PA, at: at(41), replyTo: 'INVITE000000000001', text: 'Noted' });
  wa.message({ jid: GROUP, member: PA, at: at(42), replyTo: 'HELLO0000000000001', text: 'Morning! Will call later' });
  r = await auto.run({ now: new Date(at(60)) });
  assert.equal(calls.length, 1, 'nothing sent without your OK');
  let pending = auto.pendingList();
  assert.equal(pending.length, 1, JSON.stringify(pending.map((p) => [p.kind, p.intent, p.original, p.reason])));
  const post = pending[0];
  assert.equal(post.kind, 'reply');
  assert.equal(post.intent, 'postpone');
  assert.equal(post.target.uid, uid);
  assert.equal(post.target.guessed, false);
  assert.equal(post.sender, 'Division Head');
  assert.match(post.quoted.text, /Example review & RTI/);
  assert.match(post.reason, /postponed, no new time/);

  // you mark it postponed: same invite, labelled, tentative, free time, no reminder
  let d = await auto.decide(post.id, { action: 'postpone' });
  assert.equal(d.done, true);
  assert.equal(calls.length, 2);
  assert.match(calls[1].subject, /^Postponed: Example review & RTI \(was /);
  assert.match(calls[1].ics, /SUMMARY:POSTPONED: Example review & RTI/);
  assert.match(calls[1].ics, /STATUS:TENTATIVE/);
  assert.match(calls[1].ics, /TRANSP:TRANSPARENT/);
  assert.doesNotMatch(calls[1].ics, /VALARM/);
  assert.equal(uidOf(calls[1].ics), uid);
  assert.match(calls[1].ics, /SEQUENCE:1/);
  assert.deepEqual(calls[1].to, ['me@example.com', 'me@example.org']);

  // a new time comes as a reply to the same invite: the same invite moves, title back, reminder back
  wa.message({ jid: GROUP, member: HEAD, at: at(70), replyTo: 'INVITE000000000001', text: 'Moved to 31 December 2099 3 pm' });
  await auto.run({ now: new Date(at(90)) });
  pending = auto.pendingList();
  assert.equal(pending.length, 1);
  assert.equal(pending[0].intent, 'update');
  assert.deepEqual([pending[0].meeting.title, pending[0].meeting.date, pending[0].meeting.start, pending[0].meeting.end, pending[0].meeting.venue],
    ['Example review & RTI', '2099-12-31', '15:00', '16:00', 'Room 5']);
  d = await auto.decide(pending[0].id, { action: 'send' });
  assert.equal(d.done, true);
  assert.match(calls[2].ics, /SUMMARY:Example review & RTI\r?\n/);
  assert.match(calls[2].ics, /STATUS:CONFIRMED/);
  assert.match(calls[2].ics, /VALARM/);
  assert.equal(uidOf(calls[2].ics), uid);
  assert.match(calls[2].ics, /SEQUENCE:2/);

  // with a .gov address among the recipients, the update is cancel-then-resend (new invite ID): replies still find it
  store.saveSettings({ replaceDomains: 'example.org' });
  wa.message({ jid: GROUP, member: HEAD, at: at(80), replyTo: 'INVITE000000000001', text: 'Shifted to 3:30 pm' });
  await auto.run({ now: new Date(at(95)) });
  d = await auto.decide(auto.pendingList()[0].id, { action: 'send' });
  assert.equal(d.done, true);
  assert.match(calls[3].ics, /METHOD:CANCEL/);
  const uid2 = uidOf(calls[4].ics);
  assert.notEqual(uid2, uid);
  assert.match(calls[4].ics, /DTSTART:20991231T100000Z/);          // 15:30 IST
  store.saveSettings({ replaceDomains: '' });

  // then it is called off, in a reply to the reply
  const replyKey = auto.pendingList().length;
  assert.equal(replyKey, 0);
  wa.message({ jid: GROUP, member: HEAD, at: at(100), replyTo: 'INVITE000000000001', text: 'This stands cancelled' });
  await auto.run({ now: new Date(at(120)) });
  pending = auto.pendingList();
  assert.equal(pending[0].intent, 'cancel');
  assert.equal(pending[0].target.uid, uid2);
  d = await auto.decide(pending[0].id, { action: 'cancel' });
  assert.match(calls[5].ics, /METHOD:CANCEL/);
  assert.equal(uidOf(calls[5].ics), uid2);

  // not a reply, but clearly about a meeting sent before: waits, matched by title
  wa.message({ jid: GROUP, member: PA, at: at(130), id: 'INVITE000000000002', text: 'Budget review 31 December 2099 11 am, Committee Room' });
  await auto.run({ now: new Date(at(150)) });
  assert.equal(calls.length, 7);
  wa.message({ jid: GROUP, member: HEAD, at: at(160), text: 'Budget review meeting is postponed' });
  await auto.run({ now: new Date(at(180)) });
  pending = auto.pendingList();
  assert.equal(pending.length, 1);
  assert.equal(pending[0].intent, 'postpone');
  assert.equal(pending[0].target.title, 'Budget review');
  assert.equal(pending[0].target.guessed, true);
  assert.ok(pending[0].choices.some((c) => c.title === 'Budget review'));
  await auto.decide(pending[0].id, { action: 'ignore' });

  // a reply to an invite that is itself still waiting: shown on that invite's card
  wa.message({ jid: GROUP, member: PA, at: at(190), id: 'INVITE000000000003', text: 'Sync with vendor Thursday 3 pm, Room 5' });
  await auto.run({ now: new Date(at(210)) });
  wa.message({ jid: GROUP, member: HEAD, at: at(220), replyTo: 'INVITE000000000003', text: 'Postponed, new date will be intimated' });
  await auto.run({ now: new Date(at(240)) });
  pending = auto.pendingList();
  assert.equal(pending.length, 1);
  assert.equal(pending[0].kind, 'invite');
  assert.equal(pending[0].replies.length, 1);
  assert.equal(pending[0].replies[0].intent, 'postpone');
  assert.equal(calls.length, 7, 'still nothing sent without your OK');
  // Activity says how each waiting item ended, or that it is still waiting
  const view = auto.activityView();
  const waits = view.filter((a) => a.type === 'waiting');
  assert.ok(waits.some((a) => a.outcome === 'postponed'));
  assert.ok(waits.some((a) => a.outcome === 'updated'));
  assert.ok(waits.some((a) => a.outcome === 'cancelled'));
  assert.ok(waits.some((a) => a.outcome === 'ignored'));
  assert.ok(waits.some((a) => a.open && a.pendingId === pending[0].id));
  assert.ok(Date.parse(view[0].at) >= Date.parse(view[view.length - 1].at), 'newest first');
  const types = auto.activity().map((a) => a.type);
  for (const t of ['postponed', 'updated', 'cancelled', 'waiting']) assert.ok(types.includes(t), `activity has "${t}"`);
});
