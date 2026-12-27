'use strict';
// Look back (v2.2): read the last few days of the watched chats again. Everything found waits for your OK. Invented data.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

process.env.INVITE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'invite-lookback-'));
const store = require('../src/store');
const auto = require('../src/auto');
const senders = require('../src/senders');
const { createMacMail, LIST_SCRIPT, SEND_SCRIPT } = require('../src/senders/mac-mail');
const { createWhatsApp } = require('../src/whatsapp');
const { createFakeWhatsApp } = require('./helpers/fake-whatsapp');

let hasSqlite = true;
try { execFileSync('sqlite3', ['-version']); } catch { hasSqlite = false; }

const GROUP = '120363000000000051@g.us';
const PA = { jid: '100000000000051@lid', name: 'Office PA' };

test('Look back: past days again, everything waits, nothing dealt with comes back', { skip: !hasSqlite && 'sqlite3 not installed' }, async () => {
  const calls = [];
  senders.setSender(createMacMail({ run: async (script, args) => { if (script === SEND_SCRIPT) calls.push(args[0]); return script === LIST_SCRIPT ? 'Gmail\tme@example.com\tTest User\n' : 'ok'; }, outbox: path.join(store.DATA, 'outbox') }));
  store.saveGroup({ id: store.MY_IDS, members: ['me@example.com'] });
  store.saveSettings({ sendFrom: 'me@example.com' });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-wa-lookback-'));
  const wa = createFakeWhatsApp(dir).chat(GROUP, 'Example Division group');
  auto.setWhatsApp(createWhatsApp({ dir, snapshotDir: path.join(dir, 'snap') }));
  auto.saveWatch([{ jid: GROUP, name: 'Example Division group', type: 'group' }]);

  const now = Date.now();
  const ago = (days) => now - days * 864e5;
  auto.configure({ enabled: true });
  const s = JSON.parse(fs.readFileSync(path.join(store.DATA, 'auto.json'), 'utf8'));
  s.trialStart = new Date(ago(10)).toISOString();             // trial over
  s.startedAt = new Date(ago(1)).toISOString();               // switched on yesterday: older messages not read so far
  fs.writeFileSync(path.join(store.DATA, 'auto.json'), JSON.stringify(s));
  const cache = path.join(store.DATA, 'watch-cache.json');
  fs.writeFileSync(cache, JSON.stringify({ at: new Date(ago(1)).toISOString(), firstSeen: { [GROUP]: new Date(ago(1)).toISOString() }, suggested: [], counts: {} }));

  wa.message({ jid: GROUP, member: PA, at: ago(9.5), text: 'Old planning meeting 30 December 2099 10 am, Room 1' });     // older than 7 days
  wa.message({ jid: GROUP, member: PA, at: ago(5), text: 'Programme review 30 December 2099 4 pm, Room 5' });           // future: waits
  wa.message({ jid: GROUP, member: PA, at: ago(4), text: 'Weekly sync 1 January 2020 4 pm, Room 2' });                   // already over
  wa.message({ jid: GROUP, member: PA, at: ago(3), text: 'Vendor call 31 December 2099 11 am, Room 3' });               // you will ignore it
  wa.message({ jid: GROUP, member: PA, at: ago(2), text: 'Good morning all' });
  wa.message({ jid: GROUP, member: PA, at: now - 6 * 3600e3, text: 'Budget review 29 December 2099 3 pm, Committee Room' }); // after switching on

  // the normal check reads only from switching on: the budget review goes out on its own
  let r = await auto.run({ now: new Date(now) });
  assert.equal(r.done, 1);
  assert.equal(calls.length, 1);

  // look back 7 days: the future invites wait; the one already over is left out; the sent one isn't repeated
  r = await auto.run({ now: new Date(now), lookback: { days: 7 } });
  assert.equal(r.lookback, 7);
  let pending = auto.pendingList();
  assert.deepEqual(pending.map((p) => p.meeting.title).sort(), ['Programme review', 'Vendor call']);
  assert.ok(pending.every((p) => /looking back 7 days/.test(p.reason) && p.lookback));
  assert.equal(r.past, 1);
  assert.equal(r.done, 0);
  assert.equal(calls.length, 1, 'a look-back sends nothing on its own');

  // you ignore one; looking back again brings back neither it nor a second copy of the other
  await auto.decide(pending.find((p) => p.meeting.title === 'Vendor call').id, { action: 'ignore' });
  r = await auto.run({ now: new Date(now), lookback: { days: 7 } });
  pending = auto.pendingList();
  assert.deepEqual(pending.map((p) => p.meeting.title), ['Programme review']);
  assert.equal(r.waiting, 0);
  assert.ok(r.already >= 3, `already: ${r.already}`);

  // meetings already over, when you ask for them
  r = await auto.run({ now: new Date(now), lookback: { days: 7, includePast: true } });
  assert.deepEqual(auto.pendingList().map((p) => p.meeting.title).sort(), ['Programme review', 'Weekly sync']);

  // 10 days reaches the oldest one; the limits
  await auto.run({ now: new Date(now), lookback: { days: 10 } });
  assert.ok(auto.pendingList().some((p) => p.meeting.title === 'Old planning meeting'));
  await assert.rejects(auto.run({ lookback: { days: 0 } }), /between 1 and 30/);
  await assert.rejects(auto.run({ lookback: { days: 31 } }), /between 1 and 30/);

  // Activity says what each look-back found; the next normal check carries on as before
  assert.ok(auto.activity().some((a) => a.type === 'lookback' && /Looked back 7 days/.test(a.title)));
  r = await auto.run({ now: new Date(now + 3600e3) });
  assert.equal(r.done, 0);
  assert.equal(calls.length, 1);
});
