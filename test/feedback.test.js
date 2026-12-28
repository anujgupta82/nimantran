'use strict';
// Feedback (v2.8): "not an invite" stops similar messages being asked about; missed invites can be checked and saved.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

process.env.INVITE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'invite-feedback-'));
const store = require('../src/store');
const auto = require('../src/auto');
const feedback = require('../src/feedback');
const senders = require('../src/senders');
const { createMacMail, LIST_SCRIPT, SEND_SCRIPT } = require('../src/senders/mac-mail');
const { createWhatsApp } = require('../src/whatsapp');
const { createFakeWhatsApp } = require('./helpers/fake-whatsapp');

let hasSqlite = true;
try { execFileSync('sqlite3', ['-version']); } catch { hasSqlite = false; }

test('Similar messages', () => {
  assert.ok(feedback.similarity('Next Monday 3 pm sync with Example team', 'Next Monday 3 pm sync with the Example team!') >= feedback.SIMILAR);
  assert.ok(feedback.similarity('Next Monday 3 pm sync with Example team', 'Budget review 30 Dec 4 pm, Room 5') < feedback.SIMILAR);
});

test('"Not an invite": similar messages are not asked about again; clear invites still go out; undo asks again', { skip: !hasSqlite && 'sqlite3 not installed' }, async () => {
  const calls = [];
  senders.setSender(createMacMail({ run: async (script, args) => { if (script === SEND_SCRIPT) calls.push(args[0]); return script === LIST_SCRIPT ? 'Gmail\tme@example.com\tTest User\n' : 'ok'; }, outbox: path.join(store.DATA, 'outbox') }));
  store.saveGroup({ id: store.MY_IDS, members: ['me@example.com'] });
  store.saveSettings({ sendFrom: 'me@example.com' });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-wa-fb-'));
  const G = '120363000000000095@g.us';
  const PA = { jid: '100000000000095@lid', name: 'Office PA' };
  const wa = createFakeWhatsApp(dir).chat(G, 'Example staff group');
  auto.setWhatsApp(createWhatsApp({ dir, snapshotDir: path.join(dir, 'snap') }));
  auto.saveWatch([{ jid: G, name: 'Example staff group', type: 'group' }]);
  const t0 = Date.now();
  auto.configure({ enabled: true });
  const s = JSON.parse(fs.readFileSync(path.join(store.DATA, 'auto.json'), 'utf8'));
  s.trialStart = '2020-01-01T00:00:00.000Z';
  fs.writeFileSync(path.join(store.DATA, 'auto.json'), JSON.stringify(s));
  const at = (min) => t0 + min * 60000;

  const weekly = 'Canteen committee notice: tea service timings change, new menu from next Monday 3 pm onwards. Example staff welfare team';
  wa.message({ jid: G, member: PA, at: at(1), text: weekly });
  await auto.run({ now: new Date(at(20)) });
  let p = auto.pendingList();
  assert.equal(p.length, 1, 'waits the first time');
  const d = await auto.decide(p[0].id, { action: 'notInvite', reason: 'An announcement or circular', note: 'canteen notices', suppress: true });
  assert.equal(d.done, true);
  assert.equal(auto.pendingList().length, 0);
  const fb = feedback.list();
  assert.equal(fb.length, 1);
  assert.deepEqual([fb[0].kind, fb[0].reason, fb[0].note, fb[0].chat, fb[0].suppress], ['not-invite', 'An announcement or circular', 'canteen notices', 'Example staff group', true]);
  assert.match(fb[0].text, /Canteen committee/);
  // Activity: how it ended
  assert.ok(auto.activityView().some((a) => a.type === 'waiting' && a.outcome === 'notinvite'));

  // a similar notice: not asked about; noted in Activity
  wa.message({ jid: G, member: PA, at: at(30), text: weekly.replace('next Monday 3 pm', 'next Tuesday 4 pm') });
  await auto.run({ now: new Date(at(50)) });
  assert.equal(auto.pendingList().length, 0);
  assert.ok(auto.activity().some((a) => a.type === 'skipped' && /much like a message you marked "not an invite"/.test(a.detail)));

  // a clear invite is still sent, whatever it looks like
  wa.message({ jid: G, member: PA, at: at(60), text: 'Canteen committee meeting 30 December 2099 3 pm, Conference Room 2' });
  await auto.run({ now: new Date(at(80)) });
  assert.equal(calls.length, 1);

  // undo: asked again
  feedback.remove(fb[0].id);
  wa.message({ jid: G, member: PA, at: at(90), text: weekly.replace('next Monday 3 pm', 'next Wednesday 3 pm') });
  await auto.run({ now: new Date(at(110)) });
  assert.equal(auto.pendingList().length, 1);
});

test('Report a missed invite: see how it is read now; save it; export', () => {
  const r = auto.explain('Budget review 30 Dec 2099 4 pm, Room 5');
  assert.equal(r.verdict, 'sure');
  assert.equal(r.meeting.title, 'Budget review');
  assert.equal(auto.explain('Ok noted').verdict, 'ignore');
  feedback.add({ kind: 'missed', text: 'Example message that was missed', why: '– Would be ignored: Not an invite' });
  const txt = feedback.exportText();
  assert.match(txt, /MISSED \(should have been picked up\)/);
  assert.match(txt, /Example message that was missed/);
  assert.match(txt, /check before sharing/);
});
