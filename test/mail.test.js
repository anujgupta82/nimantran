'use strict';
// Sending through Mac Mail, tested with a stand-in for osascript (the real one exists only on a Mac)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.INVITE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'invite-mail-'));
const { createMacMail, parseAccounts, LIST_SCRIPT, SEND_SCRIPT } = require('../src/senders/mac-mail');
const senders = require('../src/senders');
const { createApp } = require('../src/server');

const MAIL_OUTPUT = 'Google\tme@example.com\tTest User\nNIC\tme@example.gov.in\tTest User\nGoogle\tMe@Example.com\tTest User\n';

test('Mail accounts are listed once each, lower-cased', () => {
  assert.deepEqual(parseAccounts(MAIL_OUTPUT), [
    { account: 'Google', email: 'me@example.com', fullName: 'Test User' },
    { account: 'NIC', email: 'me@example.gov.in', fullName: 'Test User' },
  ]);
  assert.deepEqual(parseAccounts(''), []);
});

function fakeMail() {
  const calls = [];
  const run = async (script, args) => {
    calls.push({ script, args, ics: script === SEND_SCRIPT && args[3] ? fs.readFileSync(args[3], 'utf8') : null });
    return script === LIST_SCRIPT ? MAIL_OUTPUT : 'ok';
  };
  return { calls, mail: createMacMail({ run, outbox: path.join(process.env.INVITE_DATA_DIR, 'outbox') }) };
}

test('Mail is given subject, body, sender, the .ics file, review flag and every recipient', async () => {
  const { calls, mail } = fakeMail();
  await mail.send({ from: { email: 'me@example.gov.in', name: 'Test User' }, to: ['a@b.in', 'c@d.in'], subject: 'S "quoted"', text: 'T', ics: 'BEGIN:VCALENDAR', review: false });
  const send = calls.find((c) => c.script === SEND_SCRIPT);
  assert.deepEqual(send.args.slice(0, 3), ['S "quoted"', 'T', 'Test User <me@example.gov.in>']);
  assert.match(send.args[3], /\.ics$/);
  assert.equal(send.ics, 'BEGIN:VCALENDAR');
  assert.equal(send.args[4], '0');
  assert.deepEqual(send.args.slice(5), ['a@b.in', 'c@d.in']);
});

test('Accounts without email addresses, or none at all, are explained', async () => {
  const none = createMacMail({ run: async () => '#accounts\t0\n', outbox: os.tmpdir() });
  await assert.rejects(none.listAccounts(true), /no accounts set up/);
  const off = createMacMail({ run: async () => '#accounts\t2\n', outbox: os.tmpdir() });
  await assert.rejects(off.listAccounts(true), /2 account\(s\)/);
  assert.deepEqual(parseAccounts('#accounts\t1\nGmail\tsomeone@example.com\t\n').map((a) => a.email), ['someone@example.com']);
});

test('An address that is not an account in Mail is refused', async () => {
  const { mail } = fakeMail();
  await assert.rejects(mail.send({ from: { email: 'someone@else.in' }, to: ['a@b.in'], subject: 's', text: 't', ics: 'x' }), /not an account in Mail/);
});

test('Send through the page: chosen account becomes organiser, counts go up, choice remembered', async () => {
  const { calls, mail } = fakeMail();
  senders.setSender(mail);
  const server = createApp().listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (u, b) => fetch(base + u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json());
  try {
    const acc = await fetch(base + '/api/accounts').then((r) => r.json());
    assert.equal(acc.accounts.length, 2);
    const meeting = { title: 'Meeting on Example Labs', date: '2026-12-24', start: '17:00', end: '18:00', link: 'https://teams.microsoft.com/l/x', participants: 'Ravi Kumar, Asha Verma' };
    const r = await post('/api/send', { meeting, to: ['me@example.com', 'colleague@example.gov.in'], from: 'me@example.gov.in', review: true });
    assert.equal(r.sent, true);
    assert.match(r.message, /open in Mail/);
    const send = calls.find((c) => c.script === SEND_SCRIPT);
    assert.match(send.ics, /ORGANIZER;CN="Test User":mailto:me@example.gov.in/); // name from the Mail account
    assert.equal(send.args[4], '1');
    assert.match(send.ics, /Participants: Ravi Kumar\\, Asha Verma/);
    assert.match(send.args[1], /Participants: Ravi Kumar, Asha Verma/);
    const book = await fetch(base + '/api/book').then((x) => x.json());
    assert.equal(book.settings.sendFrom, 'me@example.gov.in');
    assert.equal(book.settings.reviewInMail, true);
    assert.equal(book.contacts.find((c) => c.email === 'colleague@example.gov.in').count, 1);
    const bad = await post('/api/send', { meeting, to: ['a@b.in'], from: '' });
    assert.match(bad.error, /Send from/);
    const badTime = await post('/api/send', { meeting: { ...meeting, end: '16:00' }, to: ['a@b.in'], from: '' });
    assert.match(badTime.error, /End time/); // details are checked before the account
  } finally { server.close(); }
});

test('Sending the same pasted invite twice asks first; the log is a plain text file', async () => {
  const { mail } = fakeMail();
  senders.setSender(mail);
  const sentlog = require('../src/sentlog');
  const server = createApp().listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (u, b) => fetch(base + u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json());
  try {
    const pasted = 'Review of Example Platform\nTuesday, 29 December\n5:00 – 6:00pm';
    const meeting = { title: 'Review of Example Platform', date: '2026-12-29', start: '17:00', end: '18:00' };
    const body = { meeting, to: ['me@example.com'], from: 'me@example.com', pasted, fileNames: [] };

    assert.deepEqual((await post('/api/read', { text: pasted })).alreadySent, []);
    assert.equal((await post('/api/send', body)).sent, true);

    // same text again, with different spacing and capitals: flagged on reading and on sending
    const again = '  review of EXAMPLE platform\n\nTuesday, 29 December\n5:00 –   6:00PM ';
    const read = await post('/api/read', { text: again });
    assert.equal(read.alreadySent.length, 1);
    assert.equal(read.alreadySent[0].to, 'me@example.com');
    const second = await post('/api/send', { ...body, pasted: again });
    assert.equal(second.sent, false);
    assert.equal(second.duplicate, true);

    // confirmed: it goes out and is logged again
    assert.equal((await post('/api/send', { ...body, pasted: again, confirmResend: true })).sent, true);
    assert.equal((await post('/api/read', { text: pasted })).alreadySent.length, 2);

    // a different invite is not flagged
    assert.deepEqual((await post('/api/read', { text: 'Another meeting\n30 December\n3 pm' })).alreadySent, []);

    const all = fs.readFileSync(sentlog.FILE, 'utf8').trim().split('\n');
    assert.match(all[0], /^# Sent invites/);
    const log = all.filter((l) => l.includes('Review of Example Platform')); // other tests in this file log too
    assert.equal(log.length, 2);
    assert.match(log[0], /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+05:30\t/);
    assert.match(log[0], /\tTue 29-12-2026, 17:00–18:00 IST\tReview of Example Platform\tme@example.com\t[0-9a-f]{40}@nimantran\t0\t2026-12-29T11:30:00.000Z\t2026-12-29T12:30:00.000Z$/);
  } finally { server.close(); }
});

test('Email text carries no web links (they stay in the invite); Gmail backup sends a Google Calendar link', async () => {
  const { calls, mail } = fakeMail();
  senders.setSender(mail);
  const server = createApp().listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (u, b, m = 'POST') => fetch(base + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json());
  try {
    const meeting = { title: 'Link check meeting', date: '2026-12-30', start: '11:00', end: '11:30',
      link: 'https://teams.microsoft.com/meet/1000000000009?p=ExampleOnly', description: 'Meeting ID: 1\nRegister at https://forms.example.com/x' };
    const to = ['me@example.com', 'someone@gmail.com', 'colleague@example.gov.in'];

    // default: one email to everyone, invite attached, no links in the text
    await post('/api/send', { meeting, to, from: 'me@example.com', pasted: 'link check 1' });
    let sends = calls.filter((c) => c.script === SEND_SCRIPT);
    assert.equal(sends.length, 1);
    assert.doesNotMatch(sends[0].args[1], /https?:\/\//);
    assert.match(sends[0].args[1], /Join: Microsoft Teams link is in the invite/);
    assert.match(sends[0].args[1], /Register at \(link in the attached invite\)/);
    assert.match(sends[0].ics.replace(/\r\n /g, ''), /LOCATION:https:\/\/teams\.microsoft\.com\/meet\/1000000000009/);
    assert.deepEqual(sends[0].args.slice(5), to);

    // backup on: Gmail addresses get a plain email with the Google Calendar link, others get the invite
    await post('/api/settings', { gmailLink: true }, 'PUT');
    calls.length = 0;
    const r = await post('/api/send', { meeting, to, from: 'me@example.com', pasted: 'link check 2' });
    sends = calls.filter((c) => c.script === SEND_SCRIPT);
    assert.equal(sends.length, 2);
    assert.deepEqual(sends[0].args.slice(5), ['me@example.com', 'colleague@example.gov.in']);
    assert.notEqual(sends[0].args[3], '');
    assert.deepEqual(sends[1].args.slice(5), ['someone@gmail.com']);
    assert.equal(sends[1].args[3], ''); // no attachment
    assert.match(sends[1].args[1], /calendar\.google\.com\/calendar\/render\?action=TEMPLATE&text=Link\+check\+meeting&dates=20261230T053000Z%2F20261230T060000Z/);
    assert.match(r.message, /Add to Google Calendar" link to someone@gmail.com/);
    await post('/api/settings', { gmailLink: false }, 'PUT');
  } finally { server.close(); }
});

test('With an invite file, Mail gets no email text (Gmail blocks script-made text); the file is named after the meeting', () => {
  assert.match(SEND_SCRIPT, /if filePath is not "" then\s+set m to make new outgoing message with properties \{subject:theSubject, visible:true\}/);
});

test('A changed time for a title sent before asks first, then updates the same meeting (same ID, next revision)', async () => {
  const { calls, mail } = fakeMail();
  senders.setSender(mail);
  const server = createApp().listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (u, b) => fetch(base + u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json());
  const icsOf = (c) => c.ics.replace(/\r\n /g, '');
  const sends = () => calls.filter((c) => c.script === SEND_SCRIPT);
  try {
    const first = { title: 'Discussion on Example bid', date: '2026-12-29', start: '13:30', end: '14:30' };
    const to = ['me@example.com', 'me@example.gov.in'];
    let r = await post('/api/send', { meeting: first, to, from: 'me@example.com', pasted: 'Discussion on Example bid 1:30 – 2:30pm' });
    assert.equal(r.sent, true);
    const uid = /UID:(\S+)/.exec(icsOf(sends()[0]))[1];

    // the reschedule, pasted later: read shows the earlier one, send asks
    const moved = { ...first, start: '15:15', end: '16:15' };
    const read = await post('/api/read', { text: 'Updated: Discussion on Example bid\nTuesday, 29 December 2026\n3:15 – 4:15pm' });
    assert.equal(read.meetings[0].earlier.uid, uid);
    const ask = await post('/api/send', { meeting: moved, to, from: 'me@example.com', pasted: 'moved 3:15' });
    assert.equal(ask.sent, false);
    assert.equal(ask.possibleUpdate.uid, uid);
    assert.equal(sends().length, 1);

    r = await post('/api/send', { meeting: moved, to, from: 'me@example.com', pasted: 'moved 3:15', updateChoice: 'update' });
    assert.equal(r.sent, true); assert.equal(r.updated, true);
    let ics = icsOf(sends()[1]);
    assert.match(ics, new RegExp(`UID:${uid}`));
    assert.match(ics, /SEQUENCE:1/);
    assert.match(ics, /DTSTART:20261229T094500Z/);
    assert.match(sends()[1].args[0], /^Updated: Discussion on Example bid/);

    // moved again: same ID, revision 2
    r = await post('/api/send', { meeting: { ...first, start: '16:00', end: '17:00' }, to, from: 'me@example.com', pasted: 'moved 4pm', updateChoice: 'update' });
    assert.match(icsOf(sends()[2]), new RegExp(`UID:${uid}[\\s\\S]*SEQUENCE:2`));

    // "send as a new meeting" keeps a separate ID
    r = await post('/api/send', { meeting: { ...first, start: '18:00', end: '18:30' }, to, from: 'me@example.com', pasted: 'separate 6pm', updateChoice: 'new' });
    assert.doesNotMatch(icsOf(sends()[3]), new RegExp(`UID:${uid}`));
    assert.match(icsOf(sends()[3]), /SEQUENCE:0/);

    // same title, same time again: not an update, no question
    r = await post('/api/send', { meeting: { ...first, start: '18:00', end: '18:30' }, to, from: 'me@example.com', pasted: 'separate 6pm again' });
    assert.equal(r.sent, true);
  } finally { server.close(); }
});

test('Titles match despite "Updated:" / "Fwd:" prefixes, capitals and punctuation', () => {
  const { titleKey } = require('../src/sentlog');
  assert.equal(titleKey('Updated: Discussion on Inference-bid'), titleKey('discussion on inference bid'));
  assert.equal(titleKey('Fwd: Re: Review meeting.'), 'review meeting');
});
