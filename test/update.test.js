'use strict';
// Schedule updates (v2.5): one message about several sessions. All names and numbers are invented.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

process.env.INVITE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'invite-update-'));
const { readUpdate } = require('../src/update');
const store = require('../src/store');
const auto = require('../src/auto');
const senders = require('../src/senders');
const { createMacMail, LIST_SCRIPT, SEND_SCRIPT } = require('../src/senders/mac-mail');
const { createWhatsApp } = require('../src/whatsapp');
const { createFakeWhatsApp } = require('./helpers/fake-whatsapp');

let hasSqlite = true;
try { execFileSync('sqlite3', ['-version']); } catch { hasSqlite = false; }

const UPDATE = `Dear Sirs,

Update on today's (30-12-2099) technical presentations for RFQ 9 – Example AI Services:

❌ Postponed: M/s Alpha Labs (11:00 AM), M/s Beta Systems (12:15 PM) and M/s Gamma Tech (1:45 PM)

✅ Will go ahead: M/s Delta Corp, 3:00 PM – 4:00 PM IST, Example 4th Floor Conference Room, Example Bhawan. You can also join online through the Teams link shared by e-mail.

We will share the revised schedule for the postponed sessions shortly. Sorry for the inconvenience, and thank you for your support.

Regards,
Office PA`;

test('Reading a schedule update', () => {
  const u = readUpdate(UPDATE, new Date('2099-12-30T10:32:00+05:30'));
  assert.equal(u.date, '2099-12-30');
  assert.equal(u.goAhead.length, 1);
  assert.deepEqual(u.goAhead[0], { name: 'M/s Delta Corp', start: '15:00', end: '16:00', endGiven: true, venue: 'Example 4th Floor Conference Room, Example Bhawan',
    note: 'You can also join online through the Teams link shared by e-mail.', title: 'Technical presentation: M/s Delta Corp – RFQ 9 – Example AI Services' });
  assert.deepEqual(u.postponed.map((x) => `${x.name} ${x.start}`), ['M/s Alpha Labs 11:00', 'M/s Beta Systems 12:15', 'M/s Gamma Tech 13:45']);
  // other shapes
  const v = readUpdate("Tomorrow's reviews:\n✅ Budget review 11 am, Room 2\n❌ Cancelled: HR review (3 pm)", new Date('2099-12-29T09:00:00+05:30'));
  assert.equal(v.date, '2099-12-30');
  assert.deepEqual([v.goAhead[0].title, v.goAhead[0].start, v.goAhead[0].venue], ['Budget review', '11:00', 'Room 2']);
  assert.deepEqual(v.cancelled.map((x) => x.name), ['HR review']);
  // a plain invite is not a schedule update
  assert.equal(readUpdate('Review of Example Platform\n30 December 2099\n4:00 – 5:00pm\nRoom 5'), null);
  assert.equal(readUpdate('Meeting postponed, new date will be intimated'), null);
});

test('A schedule update: the session going ahead is sent; postponed ones already sent wait for your OK', { skip: !hasSqlite && 'sqlite3 not installed' }, async () => {
  const calls = [];
  senders.setSender(createMacMail({ run: async (script, args) => { if (script === SEND_SCRIPT) calls.push({ subject: args[0], ics: fs.readFileSync(args[2], 'utf8').replace(/\r\n /g, '') }); return script === LIST_SCRIPT ? 'Gmail\tme@example.com\tTest User\n' : 'ok'; }, outbox: path.join(store.DATA, 'outbox') }));
  store.saveGroup({ id: store.MY_IDS, members: ['me@example.com'] });
  store.saveSettings({ sendFrom: 'me@example.com' });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-wa-update-'));
  const G = '120363000000000081@g.us';
  const PA = { jid: '100000000000081@lid', name: 'Office PA' };
  const wa = createFakeWhatsApp(dir).chat(G, 'Example team internal');
  auto.setWhatsApp(createWhatsApp({ dir, snapshotDir: path.join(dir, 'snap') }));
  auto.saveWatch([{ jid: G, name: 'Example team internal', type: 'group' }]);
  const t0 = Date.now();
  auto.configure({ enabled: true });
  const s = JSON.parse(fs.readFileSync(path.join(store.DATA, 'auto.json'), 'utf8'));
  s.trialStart = new Date(t0 - 5 * 864e5).toISOString();
  fs.writeFileSync(path.join(store.DATA, 'auto.json'), JSON.stringify(s));
  const at = (min) => t0 + min * 60000;

  // earlier: the Alpha Labs presentation was sent
  wa.message({ jid: G, member: PA, at: at(1), text: 'Technical presentation: M/s Alpha Labs – RFQ 9\n30 December 2099\n11:00 am – 12:00 pm\nVenue: Room 5' });
  await auto.run({ now: new Date(at(20)) });
  assert.equal(calls.length, 1);

  wa.message({ jid: G, member: PA, at: at(30), text: UPDATE });
  const r = await auto.run({ now: new Date(at(50)) });
  // Delta Corp goes out on its own
  assert.equal(r.done, 1, JSON.stringify([r, auto.pendingList().map((p) => p.reason), auto.activity().slice(-3)]));
  assert.match(calls[1].ics, /SUMMARY:Technical presentation: M\/s Delta Corp – RFQ 9 – Example AI Services/);
  assert.match(calls[1].ics, /DTSTART:20991230T093000Z/);
  assert.match(calls[1].ics, /LOCATION:Example 4th Floor Conference Room\\, Example Bhawan/);
  // Alpha Labs (in your calendar) waits: mark postponed / cancel; Beta and Gamma (not in your calendar) are noted
  const pending = auto.pendingList();
  assert.equal(pending.length, 1);
  assert.equal(pending[0].intent, 'postpone');
  assert.match(pending[0].target.title, /Alpha Labs/);
  assert.ok(auto.activity().some((a) => a.type === 'skipped' && /Beta Systems \(12:15\), M\/s Gamma Tech \(13:45\)/.test(a.detail)));

  // you mark it postponed; a look-back over the same message brings nothing back
  await auto.decide(pending[0].id, { action: 'postpone' });
  assert.match(calls[2].ics, /SUMMARY:POSTPONED: Technical presentation: M\/s Alpha Labs/);
  const lb = await auto.run({ now: new Date(at(60)), lookback: { days: 1 } });
  assert.equal(lb.waiting, 0);
  assert.equal(auto.pendingList().length, 0);
  assert.equal(calls.length, 3);
});

test('A message too new to read: looked at again by itself once it is 5 minutes old', { skip: !hasSqlite && 'sqlite3 not installed' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-wa-followup-'));
  const G = '120363000000000082@g.us';
  const wa = createFakeWhatsApp(dir).chat(G, 'Example quick group');
  auto.setWhatsApp(createWhatsApp({ dir, snapshotDir: path.join(dir, 'snap') }));
  auto.saveWatch([{ jid: G, name: 'Example quick group', type: 'group' }]);
  const t0 = Date.now() + 864e5;  // a fresh day, after the other test's checks
  wa.message({ jid: G, member: { jid: '100000000000082@lid', name: 'Office PA' }, at: t0, text: 'Example vendor review 31 December 2099 2 pm, Room 7' });
  let r = await auto.run({ now: new Date(t0 + 2 * 60000) });          // 2 minutes later: too new
  assert.equal(r.held, 1);
  assert.equal(r.read, 0);
  assert.ok(Date.parse(r.followUp) >= t0 + 5 * 60000);
  assert.equal(auto.followUpDue(new Date(t0 + 3 * 60000)), false);
  assert.equal(auto.followUpDue(new Date(t0 + 6 * 60000)), true);
  r = await auto.run({ now: new Date(t0 + 6 * 60000), why: 'follow-up' });
  assert.equal(r.read, 1);
  assert.equal(r.held, 0);
  assert.equal(r.done, 1);
  assert.equal(auto.followUpDue(new Date(t0 + 7 * 60000)), false);
});

test('Postponed to a new date or time: a tentative invite there; no new time: nothing', { skip: !hasSqlite && 'sqlite3 not installed' }, async () => {
  const calls = [];
  senders.setSender(createMacMail({ run: async (script, args) => { if (script === SEND_SCRIPT) calls.push(fs.readFileSync(args[2], 'utf8').replace(/\r\n /g, '')); return script === LIST_SCRIPT ? 'Gmail\tme@example.com\tTest User\n' : 'ok'; }, outbox: path.join(store.DATA, 'outbox') }));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-wa-tentative-'));
  const G = '120363000000000083@g.us';
  const PA = { jid: '100000000000083@lid', name: 'Office PA' };
  const wa = createFakeWhatsApp(dir).chat(G, 'Example vendor group');
  auto.setWhatsApp(createWhatsApp({ dir, snapshotDir: path.join(dir, 'snap') }));
  auto.saveWatch([{ jid: G, name: 'Example vendor group', type: 'group' }]);
  const t0 = Date.now() + 3 * 864e5;
  const at = (min) => t0 + min * 60000;
  // Hotel Labs was sent earlier (11:00, Room 9)
  wa.message({ jid: G, member: PA, at: at(1), text: 'Technical presentation: M/s Hotel Labs – RFQ 7\n29 December 2099\n11:00 am – 12:00 pm\nVenue: Room 9' });
  await auto.run({ now: new Date(at(20)) });
  const sentBefore = calls.length;
  const hotelUid = /UID:(\S+)/.exec(calls[sentBefore - 1])[1];
  wa.message({ jid: G, member: PA, at: at(30), text: [
    "Update on today's (29-12-2099) technical presentations for RFQ 7 – Example Services:",
    '',
    '❌ Postponed: M/s Echo Labs (11:00 AM) to 31 Dec 2099, 4 PM, M/s Foxtrot (12:15 PM) to 5:30 PM, M/s Hotel Labs (11:00 AM → 6:00 PM) and M/s Golf Tech (1:45 PM)',
    '',
    '✅ Will go ahead: M/s India Corp, 3:00 PM – 4:00 PM IST, Room 5.',
  ].join('\n') });
  const r = await auto.run({ now: new Date(at(50)) });
  const fresh = calls.slice(sentBefore);
  const by = (name) => fresh.find((c) => c.includes(`M/s ${name}`));
  // Echo: new date and time, tentative, keeps its reminder
  assert.match(by('Echo Labs'), /DTSTART:20991231T103000Z/);
  assert.match(by('Echo Labs'), /STATUS:TENTATIVE/);
  assert.match(by('Echo Labs'), /VALARM/);
  // Foxtrot: new time only, same day, an hour long
  assert.match(by('Foxtrot'), /DTSTART:20991229T120000Z/);
  assert.match(by('Foxtrot'), /DTEND:20991229T130000Z/);
  assert.match(by('Foxtrot'), /STATUS:TENTATIVE/);
  // Hotel Labs: sent before, so that same invite moves to 18:00 (tentative), keeping its venue
  assert.match(by('Hotel Labs'), new RegExp(`UID:${hotelUid}`));
  assert.match(by('Hotel Labs'), /DTSTART:20991229T123000Z/);
  assert.match(by('Hotel Labs'), /LOCATION:Room 9/);
  assert.match(by('Hotel Labs'), /STATUS:TENTATIVE/);
  // India Corp goes ahead as normal; Golf Tech (no new time, not in your calendar): nothing
  assert.match(by('India Corp'), /STATUS:CONFIRMED/);
  assert.equal(by('Golf Tech'), undefined);
  assert.equal(fresh.length, 4);
  assert.equal(r.waiting, 0);
});

const RESCHEDULED = `Dear Sirs,

The RFQ 9 – Example AI Services presentations by M/s Echo Labs, M/s Foxtrot and M/s Golf Tech have been rescheduled from 28-12-2099 to Wednesday, 30-12-2099, in the same time slots:

• M/s Echo Labs – 11:00 AM – 12:00 PM
• M/s Foxtrot – 12:15 PM – 1:15 PM
• M/s Golf Tech – 1:45 PM – 2:45 PM (subject to the bidder's confirmation)

📍 Online: The Teams link already shared by e-mail will continue to work.

Regards,
Office PA`;

test('"Rescheduled from 28-12 to 30-12": the new date, full titles, the place, tentative when "subject to confirmation"', () => {
  const { readList } = require('../src/update');
  const u = readList(RESCHEDULED, new Date('2099-12-28T12:53:00+05:30'));
  assert.equal(u.date, '2099-12-30');
  assert.equal(u.oldDate, '2099-12-28');
  assert.deepEqual(u.goAhead.map((x) => [x.title, x.start, x.end, x.tentative]), [
    ['Presentation: M/s Echo Labs – RFQ 9 – Example AI Services', '11:00', '12:00', false],
    ['Presentation: M/s Foxtrot – RFQ 9 – Example AI Services', '12:15', '13:15', false],
    ['Presentation: M/s Golf Tech – RFQ 9 – Example AI Services', '13:45', '14:45', true],
  ]);
  assert.equal(u.goAhead[0].venue, 'Online (Teams link shared by e-mail)');
  assert.doesNotMatch(u.goAhead[0].note, /Office PA|Regards/);
  // a single message too; and a plain range is still a range
  const { findWhen } = require('../src/parser');
  assert.equal(findWhen('Review meeting moved from 29 Dec to 31 Dec 2099, 4 pm', new Date('2099-12-28T09:00:00+05:30')).date, '2099-12-31');
  assert.equal(findWhen('Workshop from 28 Dec to 30 Dec 2099, 10 am', new Date('2099-12-28T09:00:00+05:30')).date, '2099-12-28');
});

test('A rescheduled list: invites sent for the old date move to the new one; the rest are new', { skip: !hasSqlite && 'sqlite3 not installed' }, async () => {
  const calls = [];
  senders.setSender(createMacMail({ run: async (script, args) => { if (script === SEND_SCRIPT) calls.push(fs.readFileSync(args[2], 'utf8').replace(/\r\n /g, '')); return script === LIST_SCRIPT ? 'Gmail\tme@example.com\tTest User\n' : 'ok'; }, outbox: path.join(store.DATA, 'outbox') }));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-wa-resched-'));
  const G = '120363000000000084@g.us';
  const PA = { jid: '100000000000084@lid', name: 'Office PA' };
  const wa = createFakeWhatsApp(dir).chat(G, 'Example bid group');
  auto.setWhatsApp(createWhatsApp({ dir, snapshotDir: path.join(dir, 'snap') }));
  auto.saveWatch([{ jid: G, name: 'Example bid group', type: 'group' }]);
  const t0 = Date.now() + 6 * 864e5;
  const at = (min) => t0 + min * 60000;
  // Echo Labs was sent for 28-12 at 11:00
  wa.message({ jid: G, member: PA, at: at(1), text: 'Presentation: M/s Echo Labs – RFQ 9\n28 December 2099\n11:00 am – 12:00 pm\nVenue: Room 9' });
  await auto.run({ now: new Date(at(20)) });
  const echoUid = /UID:(\S+)/.exec(calls[calls.length - 1])[1];
  const before = calls.length;
  wa.message({ jid: G, member: PA, at: at(30), text: RESCHEDULED });
  const r = await auto.run({ now: new Date(at(50)) });
  const fresh = calls.slice(before);
  assert.equal(fresh.length, 3, JSON.stringify(r));
  const by = (n) => fresh.find((c) => c.includes(`M/s ${n}`));
  assert.match(by('Echo Labs'), new RegExp(`UID:${echoUid}`));          // moved, not a second invite
  assert.match(by('Echo Labs'), /DTSTART:20991230T053000Z/);
  assert.match(by('Echo Labs'), /SEQUENCE:1/);
  assert.match(by('Foxtrot'), /DTSTART:20991230T064500Z/);
  assert.match(by('Foxtrot'), /STATUS:CONFIRMED/);
  assert.match(by('Golf Tech'), /DTSTART:20991230T081500Z/);
  assert.match(by('Golf Tech'), /STATUS:TENTATIVE/);
  assert.match(by('Golf Tech'), /subject to the bidder's confirmation/);
});
