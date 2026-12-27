'use strict';
// Who's watched (v2.1): only chats you approved are watched; suggestions come from people you pick. Made-up WhatsApp file.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

process.env.INVITE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'invite-watch-'));
const watch = require('../src/watch');
const { createWhatsApp } = require('../src/whatsapp');
const { createFakeWhatsApp } = require('./helpers/fake-whatsapp');

let hasSqlite = true;
try { execFileSync('sqlite3', ['-version']); } catch { hasSqlite = false; }

const ASHA = '100000000000001@lid', NEEL = '100000000000002@lid', PRIYA = '100000000000003@lid', KIRAN = '100000000000004@lid';
const LEFT = '100000000000009@lid', OLDCHAT = '919999999999@s.whatsapp.net', BYNUMBER = '918888888888@s.whatsapp.net';
const G1 = '120363000000000011@g.us', G2 = '120363000000000012@g.us', G3 = '120363000000000013@g.us', G4 = '120363000000000014@g.us';
const names = (l) => l.map((x) => x.name);

test('Watched list = only what you added; suggestions come from people you pick', { skip: !hasSqlite && 'sqlite3 not installed' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-wa-watch-'));
  const fake = createFakeWhatsApp(dir)
    .chat(ASHA, 'Asha Example').chat(NEEL, 'Neel Example').chat(PRIYA, 'Priya Nair').chat(OLDCHAT, 'Kiran (old chat)').chat(BYNUMBER, 'Old Contact')
    .chat(G1, 'Programme review').chat(G2, 'Division leads').chat(G3, 'Vendor coordination').chat(G4, 'New task force')
    .member(G1, ASHA, 'Asha').member(G1, PRIYA, 'Priya').member(G1, KIRAN, 'Kiran')
    .member(G2, ASHA, 'Asha').member(G2, KIRAN, 'Kiran').member(G2, LEFT, 'Former member', false)
    .member(G3, NEEL, 'Neel').member(G3, PRIYA, 'Priya');
  const wa = createWhatsApp({ dir, snapshotDir: path.join(dir, 'snap') });

  // asking for suggestions from Asha watches nothing
  watch.addSource({ jid: ASHA, name: 'Asha Example' });
  let l = await watch.resolve(wa);
  assert.equal(watch.isEmpty(), true);
  assert.deepEqual(l.read, []);
  assert.deepEqual(names(l.suggested.groups), ['Division leads', 'Programme review']);
  assert.deepEqual(names(l.suggested.people), ['Asha Example', 'Kiran', 'Priya Nair']);   // the former member is not suggested
  assert.ok(!l.suggested.people.find((p) => p.name === 'Kiran').hasChat);
  assert.deepEqual(l.suggested.people.find((p) => p.name === 'Priya Nair').why, ['In a group shared with Asha Example']);
  watch.remember(l);

  // you approve some: only those are read
  watch.add([{ jid: G1, name: 'Programme review', type: 'group' }, { jid: ASHA, name: 'Asha Example' }], 'Suggested from Asha Example');
  l = await watch.resolve(wa);
  assert.deepEqual(names(l.groups), ['Programme review']);
  assert.deepEqual(names(l.people), ['Asha Example']);
  assert.deepEqual(l.people[0].groups, ['Programme review']);
  assert.deepEqual(l.read.map((c) => c.jid).sort(), [ASHA, G1].sort());
  assert.deepEqual(names(l.suggested.groups), ['Division leads']);                       // the rest stays suggested
  assert.deepEqual(names(l.suggested.people), ['Kiran', 'Priya Nair']);

  // a person in a watched group with no chat to you: listed under "no chat yet"; linking an older chat reads that chat
  watch.add([{ jid: KIRAN, name: 'Kiran' }]);
  l = await watch.resolve(wa);
  assert.deepEqual(names(l.unlinked), ['Kiran']);
  watch.link(KIRAN, OLDCHAT);
  l = await watch.resolve(wa);
  assert.equal(l.unlinked.length, 0);
  assert.ok(l.read.some((c) => c.jid === OLDCHAT));
  assert.equal(l.people.find((p) => p.jid === KIRAN).name, 'Kiran (old chat)');

  // removing always works, even though Asha's suggestions include her; she just becomes a suggestion again
  watch.remove([ASHA]);
  l = await watch.resolve(wa);
  assert.ok(!l.read.some((c) => c.jid === ASHA));
  assert.ok(l.suggested.people.some((p) => p.jid === ASHA));
  watch.remember(l);

  // a new group with Asha: suggested (and noted), never watched on its own
  fake.member(G4, ASHA, 'Asha').member(G4, '100000000000005@lid', 'Meera');
  l = await watch.resolve(wa);
  assert.ok(!l.read.some((c) => c.jid === G4));
  assert.deepEqual(names(watch.remember(l).newSuggestions).sort(), ['Meera', 'New task force']);

  // more sources: suggestions merge and say where they came from
  watch.addSource({ jid: NEEL, name: 'Neel Example' });
  l = await watch.resolve(wa);
  assert.deepEqual(l.suggested.people.find((p) => p.jid === PRIYA).why, ['In a group shared with Asha Example', 'In a group shared with Neel Example']);
  watch.removeSource(NEEL);
  l = await watch.resolve(wa);
  assert.ok(!l.suggested.groups.some((g) => g.jid === G3));

  // preview for the wizard: each marked against the watched list
  const pv = await watch.preview(wa, { jid: ASHA });
  assert.equal(pv.person.status, 'new');
  assert.equal(pv.groups.find((g) => g.jid === G1).status, 'watched');
  assert.deepEqual(pv.groups.find((g) => g.jid === G1).members.map((m) => `${m.name}:${m.status}`).sort(), ['Asha Example:new', 'Kiran (old chat):watched', 'Priya Nair:new']);
  assert.equal(pv.groups.find((g) => g.jid === G4).members.find((m) => m.name === 'Meera').status, 'nochat');

  // a person whose chat is stored by number: you pick their groups
  const pn = await watch.preview(wa, { jid: BYNUMBER });
  assert.equal(pn.pickGroups, true);
  assert.ok(pn.allGroups.some((g) => g.name === 'Vendor coordination'));
  watch.addSource({ jid: BYNUMBER, name: 'Old Contact', groups: [G3] });
  l = await watch.resolve(wa);
  assert.ok(l.suggested.groups.some((g) => g.jid === G3 && g.why.includes('Shared with Old Contact')));

  // a group's members, for "Add from a group's members"
  const g = await watch.members(wa, G3);
  assert.deepEqual(g.members.map((m) => m.name).sort(), ['Neel Example', 'Priya Nair']);
});

test('Earlier lists carry over as watched chats', () => {
  const f = path.join(process.env.INVITE_DATA_DIR, 'watch.json');
  fs.writeFileSync(f, JSON.stringify([{ jid: G1, name: 'Programme review', type: 'group', addedAt: '2026-12-26T10:00:00.000Z' }]));
  assert.deepEqual(watch.rules().items.map((x) => x.jid), [G1]);
  fs.writeFileSync(f, JSON.stringify({ anchors: [{ jid: ASHA, name: 'Asha Example' }], manual: [{ jid: G2, name: 'Division leads', type: 'group' }], removed: [], links: {} }));
  const r = watch.rules();
  assert.deepEqual(r.items.map((x) => x.jid).sort(), [ASHA, G2].sort());
  assert.deepEqual(r.sources.map((x) => x.jid), [ASHA]);
});
