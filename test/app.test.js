'use strict';
// The utility's API: reading invites, email IDs, groups, building the invite
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.INVITE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'invite-test-'));
const { createApp } = require('../src/server');
// These tests cover the page without any sending; on a Mac, switch the real Mail sender off for them.
require('../src/senders').setSender(null);

let base, server;
test.before(() => new Promise((ok) => { server = createApp().listen(0, '127.0.0.1', () => { base = `http://127.0.0.1:${server.address().port}`; ok(); }); }));
test.after(() => server.close());
const call = async (method, url, body) => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  try { return { status: r.status, ...JSON.parse(t) }; } catch { return { status: r.status, text: t }; }
};

test('Pasted invite fills the details', async () => {
  const r = await call('POST', '/api/read', { text: 'Meeting with Acme.AI\nWednesday, December 30\n12:00pm – 1:00pm\nO/o Director' });
  const m = r.meetings[0];
  assert.equal(m.status, 'ok');
  assert.equal(m.title, 'Meeting with Acme.AI');
  assert.match(m.date, /^\d{4}-12-30$/);
  assert.equal(m.start, '12:00');
  assert.equal(m.end, '13:00');
  assert.equal(m.venue, 'O/o Director');
});

test('Received date from the page is used for "tomorrow"; description is filled', async () => {
  const r = await call('POST', '/api/read', { text: 'Call with Partner team tomorrow 3 pm\nMeeting ID: 123 456', received: '2026-12-21', receivedSetByUser: true });
  assert.equal(r.meetings[0].date, '2026-12-22');
  assert.equal(r.meetings[0].description, 'Meeting ID: 123 456');
  assert.deepEqual(r.meetings[0].received, { date: '2026-12-21', from: 'user' });
});

test('PDF invite and agenda dropped together read as one meeting', async () => {
  const f = (n) => ({ name: n, mimetype: 'application/pdf', data: fs.readFileSync(path.join(__dirname, 'fixtures', n)).toString('base64') });
  const r = await call('POST', '/api/read', { files: [f('mock-invite-email.pdf'), f('mock-agenda.pdf')] });
  assert.equal(r.meetings.length, 1);
  assert.equal(r.meetings[0].date, '2026-12-18');
  assert.equal(r.meetings[0].start, '16:30');
  assert.equal(r.meetings[0].venue, 'Lecture Hall 2, Example Institute');
});

test('Email IDs: add, edit, delete, and invalid IDs refused', async () => {
  assert.equal((await call('POST', '/api/contacts', { email: 'Me.Test@Example.com', name: 'Me' })).contact.email, 'me.test@example.com');
  assert.equal((await call('POST', '/api/contacts', { email: 'not-an-email' })).status, 400);
  await call('POST', '/api/contacts', { email: 'old@example.gov.in' });
  await call('PUT', '/api/groups/my-ids', { members: ['me.test@example.com', 'old@example.gov.in'] });
  await call('PUT', '/api/contacts/old@example.gov.in', { email: 'new@example.gov.in' });
  let b = await call('GET', '/api/book');
  assert.deepEqual(b.groups.find((g) => g.id === 'my-ids').members, ['me.test@example.com', 'new@example.gov.in']); // renamed inside groups too
  await call('DELETE', '/api/contacts/new@example.gov.in');
  b = await call('GET', '/api/book');
  assert.ok(!b.contacts.some((c) => c.email === 'new@example.gov.in'));
  assert.deepEqual(b.groups.find((g) => g.id === 'my-ids').members, ['me.test@example.com']);
});

test('Groups: create, edit, delete; "My IDs" cannot be deleted', async () => {
  const g = (await call('POST', '/api/groups', { name: 'Project team', members: ['a@x.gov.in', 'b@x.gov.in'] })).group;
  assert.equal((await call('PUT', `/api/groups/${g.id}`, { name: 'Project team', members: ['a@x.gov.in'] })).group.members.length, 1);
  assert.equal((await call('DELETE', `/api/groups/${g.id}`)).ok, true);
  assert.equal((await call('DELETE', '/api/groups/my-ids')).status, 400);
});

const meeting = { title: 'Meeting with Acme.AI', date: '2026-12-30', start: '12:00', end: '13:00', venue: 'O/o Director', link: '', organiserName: 'Test User' };

test('Send with no sending account set up: invite is built, nothing counted as sent', async () => {
  const r = await call('POST', '/api/send', { meeting, to: ['me.test@example.com', 'colleague@example.in'] });
  assert.equal(r.sent, false);
  assert.equal(r.notConfigured, true);
  const b = await call('GET', '/api/book');
  assert.equal(b.contacts.find((c) => c.email === 'me.test@example.com').count, 0);
});

test('Mistakes in the details are reported', async () => {
  assert.match((await call('POST', '/api/send', { meeting: { ...meeting, end: '11:00' }, to: ['a@b.in'] })).error, /End time/);
  assert.match((await call('POST', '/api/send', { meeting, to: [] })).error, /at least one email/);
  assert.match((await call('POST', '/api/send', { meeting: { ...meeting, title: '' }, to: ['a@b.in'] })).error, /title/);
});

test('Invite file has the right time (IST), venue and every recipient', async () => {
  const r = await call('POST', '/api/ics', { meeting, to: ['a@b.in', 'c@d.in'] });
  assert.match(r.text, /DTSTART:20261230T063000Z/); // 12:00 IST
  assert.match(r.text, /LOCATION:O\/o Director/);
  assert.equal((r.text.match(/^ATTENDEE/gm) || []).length, 2);
  assert.match(r.text, /ORGANIZER;CN="Test User"/);
  const d = await call('POST', '/api/ics', { meeting: { ...meeting, description: 'Meeting ID: 111 222\nPasscode: Pass0000' }, to: ['a@b.in'] });
  assert.match(d.text.replace(/\r\n /g, ''), /DESCRIPTION:.*Meeting ID: 111 222\\nPasscode: Pass0000/);
  const all = await call('POST', '/api/ics', { meeting: { ...meeting, allDay: true }, to: ['a@b.in'] });
  assert.match(all.text, /DTSTART;VALUE=DATE:20261230/);
  assert.match(all.text, /DTEND;VALUE=DATE:20261231/);
});

test('Requests from other host names are refused', async () => {
  const http = require('http');
  const status = await new Promise((ok, bad) => {
    http.get({ host: '127.0.0.1', port: server.address().port, path: '/api/book', headers: { Host: 'evil.example' } }, (r) => { r.resume(); ok(r.statusCode); }).on('error', bad);
  });
  assert.equal(status, 403);
});

test('Page read without a date still returns title, times and venue, date empty', async () => {
  const r = await call('POST', '/api/read', { text: 'Discussion on Example Platform bid, 12 PM, CEO Office' });
  const m = r.meetings[0];
  assert.equal(m.status, 'incomplete'); assert.equal(m.noDate, true);
  assert.equal(m.title, 'Discussion on Example Platform bid');
  assert.equal(m.date, ''); assert.equal(m.start, '12:00'); assert.equal(m.end, '13:00'); assert.equal(m.venue, 'CEO Office');
});

test('No end time: the invite lasts 1 hour', async () => {
  const { buildInvite } = require('../src/invite');
  const inv = buildInvite({ title: 'Example review', date: '2026-12-24', start: '16:00', end: '' }, ['me@example.com']);
  assert.equal(inv.ev.start.toISOString(), '2026-12-24T10:30:00.000Z');
  assert.equal(inv.ev.end.toISOString(), '2026-12-24T11:30:00.000Z');
  assert.throws(() => buildInvite({ title: 'Example review', date: '2026-12-24', start: '16:00', end: '15:00' }, ['me@example.com']), /after the start/);
});
