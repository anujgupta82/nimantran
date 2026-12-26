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
    calls.push({ script, args, ics: script === SEND_SCRIPT ? fs.readFileSync(args[2], 'utf8') : null });
    return script === LIST_SCRIPT ? MAIL_OUTPUT : 'ok';
  };
  return { calls, mail: createMacMail({ run, outbox: path.join(process.env.INVITE_DATA_DIR, 'outbox') }) };
}

test('Mail is given subject, sender, the .ics file (named after the meeting), review flag and every recipient', async () => {
  const { calls, mail } = fakeMail();
  await mail.send({ from: { email: 'me@example.gov.in', name: 'Test User' }, to: ['a@b.in', 'c@d.in'], subject: 'Invitation: Review "Q1" @ Tue', ics: 'BEGIN:VCALENDAR', review: false });
  const send = calls.find((c) => c.script === SEND_SCRIPT);
  // only the address: Mail adds the account name itself, quoted (a name passed in went out unquoted and Gmail blocked it)
  assert.deepEqual(send.args.slice(0, 2), ['Invitation: Review "Q1" @ Tue', 'me@example.gov.in']);
  assert.match(send.args[2], /\/Review Q1\.ics$/);
  assert.equal(send.ics, 'BEGIN:VCALENDAR');
  assert.equal(send.args[3], '0');
  assert.deepEqual(send.args.slice(4), ['a@b.in', 'c@d.in']);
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
  await assert.rejects(mail.send({ from: { email: 'someone@else.in' }, to: ['a@b.in'], subject: 's', ics: 'x' }), /not an account in Mail/);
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
    assert.equal(send.args[3], '1');
    assert.match(send.ics, /Participants: Ravi Kumar\\, Asha Verma/);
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

test('The invite email has no text, only the invite file (Gmail blocks script-made text)', () => {
  assert.doesNotMatch(SEND_SCRIPT, /content:/);
  assert.match(SEND_SCRIPT, /make new outgoing message with properties \{subject:theSubject, visible:true\}/);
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
    const to = ['me@example.com', 'me@example.org']; // no .gov address: updated in place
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

test('Update of a rescheduled meeting: what the new message gives wins, what it leaves out is kept from the earlier invite', async () => {
  const { calls, mail } = fakeMail();
  senders.setSender(mail);
  const server = createApp().listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (u, b) => fetch(base + u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json());
  const icsOf = (c) => c.ics.replace(/\r\n /g, '');
  const sends = () => calls.filter((c) => c.script === SEND_SCRIPT);
  try {
    const to = ['me@example.com'];
    // first invite: everything filled in, 13:30–15:00 (1 h 30 min)
    await post('/api/send', { to, from: 'me@example.com', pasted: 'merge first', meeting: {
      title: 'Quarterly example review', date: '2026-12-28', start: '13:30', end: '15:00',
      venue: 'Room 101, Example Bhawan', link: 'https://teams.microsoft.com/meet/1000000000005?p=ExampleOnly',
      participants: 'Ravi Kumar, Priya Nair', description: 'Meeting ID: 100 200 300', endAuto: false } });

    // the reschedule message gives only the new date and start; a new venue is given, nothing else
    const r = await post('/api/send', { to, from: 'me@example.com', pasted: 'merge second', updateChoice: 'update', meeting: {
      title: 'Quarterly example review', date: '2026-12-30', start: '16:00', end: '17:00', endAuto: true,
      venue: 'Room 202, Example Bhawan', link: '', participants: '', description: '' } });
    assert.equal(r.updated, true);
    assert.deepEqual(r.kept, ['online link', 'participants', 'description', 'length (1 h 30 min)']);
    assert.match(r.message, /Kept from the earlier invite: online link, participants, description, length \(1 h 30 min\)/);
    const ics = icsOf(sends()[1]);
    assert.match(ics, /DTSTART:20261230T103000Z/);       // 16:00 IST: from the new message
    assert.match(ics, /DTEND:20261230T120000Z/);         // 17:30 IST: the earlier length, not the 1-hour default
    assert.match(ics, /LOCATION:Room 202\\, Example Bhawan/); // the new venue wins
    assert.match(ics, /teams\.microsoft\.com\/meet\/1000000000005/);
    assert.match(ics, /Participants: Ravi Kumar\\, Priya Nair/);
    assert.match(ics, /Meeting ID: 100 200 300/);

    // an end time given in the new message is used as it is
    const r2 = await post('/api/send', { to, from: 'me@example.com', pasted: 'merge third', updateChoice: 'update', meeting: {
      title: 'Quarterly example review', date: '2026-12-31', start: '10:00', end: '10:30', endAuto: false } });
    assert.ok(!r2.kept.some((k) => k.startsWith('length')));
    assert.match(icsOf(sends()[2]), /DTEND:20261231T050000Z/); // 10:30 IST
    assert.match(icsOf(sends()[2]), /LOCATION:Room 202\\, Example Bhawan/); // kept from the update before it
  } finally { server.close(); }
});

test('Cancel a sent meeting: same invite ID marked cancelled, to the same email IDs; then it is off the list', async () => {
  const { calls, mail } = fakeMail();
  senders.setSender(mail);
  const server = createApp().listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (u, b) => fetch(base + u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json());
  const get = (u) => fetch(base + u).then((r) => r.json());
  const icsOf = (c) => c.ics.replace(/\r\n /g, '');
  const sends = () => calls.filter((c) => c.script === SEND_SCRIPT);
  try {
    const to = ['me@example.com', 'colleague@example.gov.in'];
    await post('/api/send', { to, from: 'me@example.com', pasted: 'cancel first', meeting: {
      title: 'Example steering committee', date: '2099-01-15', start: '11:00', end: '12:00', venue: 'Room 5, Example Bhawan' } });
    const uid = /UID:(\S+)/.exec(icsOf(sends()[0]))[1];

    let list = (await get('/api/sent')).invites;
    const row = list.find((x) => x.uid === uid);
    assert.ok(row, 'the sent invite is in the list');

    // a pasted cancellation message points at it
    const read = await post('/api/read', { text: 'The Example steering committee meeting scheduled for 15 January 2099 at 11 am stands cancelled.' });
    assert.equal(read.meetings[0].cancel, true);
    assert.equal(read.meetings[0].cancelOf.uid, uid);

    const r = await post('/api/cancel', { uid, from: 'me@example.com' });
    assert.equal(r.sent, true); assert.equal(r.cancelled, true);
    const c = sends()[1];
    assert.match(c.args[0], /^Cancelled: Example steering committee @ /);
    assert.deepEqual(c.args.slice(4), to);
    const ics = icsOf(c);
    assert.match(ics, /METHOD:CANCEL/);
    assert.match(ics, /STATUS:CANCELLED/);
    assert.match(ics, new RegExp(`UID:${uid}`));
    assert.match(ics, /SEQUENCE:1/);
    assert.match(ics, /DTSTART:20990115T053000Z/);
    assert.doesNotMatch(ics, /VALARM/);

    list = (await get('/api/sent')).invites;
    assert.ok(!list.some((x) => x.uid === uid), 'a cancelled meeting is off the list');
    await assert.rejects(post('/api/cancel', { uid, from: 'me@example.com' }).then((x) => { if (x.error) throw new Error(x.error); }), /already cancelled/);

    // the same title later at another time is a new meeting, not an update of the cancelled one
    const again = await post('/api/send', { to, from: 'me@example.com', pasted: 'cancel again', meeting: {
      title: 'Example steering committee', date: '2099-01-20', start: '11:00', end: '12:00' } });
    assert.equal(again.sent, true);
    assert.ok(!again.possibleUpdate);
    assert.doesNotMatch(icsOf(sends()[2]), new RegExp(`UID:${uid}`));
  } finally { server.close(); }
});

test('Numbered list pasted on the page: one meeting per item, the date line above shared', async () => {
  senders.setSender(null);
  const server = createApp().listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  try {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/api/read`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '23/12/26\n1.\u2060 \u2060PQ Review with Example Head @4:00pm onwards\n2.\u2060 \u2060Budget review at 11 am, Committee Room\n3) Sync with vendor 6 pm - 6:30 pm' }) }).then((x) => x.json());
    const ms = r.meetings.map((m) => `${m.title}|${m.date}|${m.start}-${m.end}|${m.venue}`).sort();
    assert.deepEqual(ms, ['Budget review|2026-12-23|11:00-12:00|Committee Room', 'PQ Review with Example Head|2026-12-23|16:00-17:00|', 'Sync with vendor|2026-12-23|18:00-18:30|']);
  } finally { server.close(); }
});

test('.gov recipients: an update cancels the old invite and sends a new one (to everyone); Gmail-only stays in place', async () => {
  const { calls, mail } = fakeMail();
  senders.setSender(mail);
  const server = createApp().listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (u, b) => fetch(base + u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json());
  const get = (u) => fetch(base + u).then((r) => r.json());
  const icsOf = (c) => c.ics.replace(/\r\n /g, '');
  const sends = () => calls.filter((c) => c.script === SEND_SCRIPT);
  const uidOf = (c) => /UID:(\S+)/.exec(icsOf(c))[1];
  try {
    const to = ['me@example.com', 'me@example.gov.in'];
    await post('/api/send', { to, from: 'me@example.com', pasted: 'gov first', meeting: { title: 'Example gov review', date: '2099-02-10', start: '10:00', end: '11:00', venue: 'Room 9' } });
    const uid1 = uidOf(sends()[0]);

    // update: 1) cancellation of the old invite to everyone, 2) a new invite with a new ID
    const r = await post('/api/send', { to, from: 'me@example.com', pasted: 'gov second', updateChoice: 'update', meeting: { title: 'Example gov review', date: '2099-02-10', start: '11:00', end: '12:00', endAuto: true } });
    assert.equal(r.sent, true); assert.equal(r.replaced, true);
    assert.match(r.message, /old invite .* was cancelled first/);
    const [cancel, fresh] = sends().slice(1);
    assert.match(icsOf(cancel), /METHOD:CANCEL/);
    assert.equal(uidOf(cancel), uid1);
    assert.deepEqual(cancel.args.slice(4), to);
    assert.match(icsOf(cancel), /DTSTART:20990210T043000Z/); // the old time
    assert.match(icsOf(fresh), /METHOD:REQUEST/);
    assert.notEqual(uidOf(fresh), uid1);
    assert.match(icsOf(fresh), /SEQUENCE:0/);
    assert.match(icsOf(fresh), /DTSTART:20990210T053000Z/);
    assert.match(icsOf(fresh), /LOCATION:Room 9/); // kept from the earlier invite
    assert.match(fresh.args[0], /^Updated: /);
    const uid2 = uidOf(fresh);

    // the next update replaces the new one; the list shows only the latest
    await post('/api/send', { to, from: 'me@example.com', pasted: 'gov third', updateChoice: 'update', meeting: { title: 'Example gov review', date: '2099-02-11', start: '11:00', end: '12:00' } });
    assert.equal(uidOf(sends()[3]), uid2); assert.match(icsOf(sends()[3]), /METHOD:CANCEL/);
    const uid3 = uidOf(sends()[4]);
    const list = (await get('/api/sent')).invites.filter((x) => x.title === 'Example gov review');
    assert.deepEqual(list.map((x) => x.uid), [uid3]);

    // the same meeting resent at the same time to a .gov address: cancel + new as well (no duplicate on .gov calendars)
    const again = await post('/api/send', { to, from: 'me@example.com', pasted: 'gov resend', meeting: { title: 'Example gov review', date: '2099-02-11', start: '11:00', end: '12:00' } });
    assert.equal(again.replaced, true);
    assert.equal(uidOf(sends()[5]), uid3); assert.match(icsOf(sends()[5]), /METHOD:CANCEL/);
    assert.match(sends()[6].args[0], /^Invitation: /);

    // Gmail-only: the usual in-place update, one email
    const n = sends().length;
    await post('/api/send', { to: ['me@example.com'], from: 'me@example.com', pasted: 'gmail first', meeting: { title: 'Example gmail sync', date: '2099-02-12', start: '10:00', end: '11:00' } });
    const g1 = uidOf(sends()[n]);
    await post('/api/send', { to: ['me@example.com'], from: 'me@example.com', pasted: 'gmail second', updateChoice: 'update', meeting: { title: 'Example gmail sync', date: '2099-02-12', start: '15:00', end: '16:00' } });
    assert.equal(sends().length, n + 2);
    assert.equal(uidOf(sends()[n + 1]), g1); assert.match(icsOf(sends()[n + 1]), /SEQUENCE:1/);

    // a meeting cancelled earlier and sent again at the same time gets a new ID (calendars would ignore the old one)
    const before = (await get('/api/sent')).invites.find((x) => x.title === 'Example gmail sync');
    await post('/api/cancel', { uid: before.uid, from: 'me@example.com' });
    await post('/api/send', { to: ['me@example.com'], from: 'me@example.com', pasted: 'gmail third', meeting: { title: 'Example gmail sync', date: '2099-02-12', start: '15:00', end: '16:00' } });
    const last = sends()[sends().length - 1];
    assert.notEqual(uidOf(last), g1); assert.match(icsOf(last), /SEQUENCE:0/); assert.match(last.args[0], /^Invitation: /);
  } finally { server.close(); }
});
