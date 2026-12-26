'use strict';
// Invites that arrive as several messages: PDFs + names list + instruction (mock files in test/fixtures)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { extractText } = require('../src/extract');
const { planJobs } = require('../src/bundler');
const { parse, fmtIST } = require('../src/parser');

const fx = (f) => ({ mimetype: 'application/pdf', filename: f, data: fs.readFileSync(path.join(__dirname, 'fixtures', f)).toString('base64') });
const ts = (hhmm) => Math.floor(new Date(`2026-12-18T${hhmm}:00+05:30`).getTime() / 1000);
const when = (p) => p.allDay ? `${fmtIST(p.start).date} all day` : `${fmtIST(p.start).date} ${fmtIST(p.start).time}-${fmtIST(p.end).time}`;
const parseJob = (j) => parse(j.parseText, { ref: j.receivedAt, allowAllDay: j.allowAllDay });

let email, agenda;
test.before(async () => {
  email = (await extractText(fx('mock-invite-email.pdf'))).text;
  agenda = (await extractText(fx('mock-agenda.pdf'))).text;
});

test('Screenshot case: invitation PDF + agenda PDF + names + instruction -> one meeting', () => {
  const items = [
    { id: 'a', ts: ts('12:23'), kind: 'document', name: 'Fwd_ Invitation to the address by Dr. Asha Rao.pdf', text: email },
    { id: 'b', ts: ts('12:23'), kind: 'document', name: 'Agenda.pdf', text: agenda },
    { id: 'c', ts: ts('12:23'), kind: 'text', text: 'Ravi Kumar Vice President\nMeera Iyer\nKaran\nSunil Rao\nAmit Shah\nNisha Paul' },
    { id: 'd', ts: ts('12:25'), kind: 'text', text: 'Sir please do the registration mentioned in email' },
  ];
  const jobs = planJobs(items);
  assert.equal(jobs.length, 1);
  assert.deepEqual(jobs[0].attachments, ['Fwd_ Invitation to the address by Dr. Asha Rao.pdf', 'Agenda.pdf']);
  const p = parseJob(jobs[0]);
  assert.equal(p.status, 'ok');
  assert.equal(p.title, 'Invitation to the address by Dr. Asha Rao, Founder of Example AI');
  assert.equal(when(p), '18-12-2026 16:30-19:00'); // not the email's "sent" time 12-12-2026 10:33
  assert.equal(p.location, 'Lecture Hall 2, Example Institute');
  assert.match(p.attendees, /^Ravi Kumar \(Vice President\), Meera Iyer, Karan/);
  assert.deepEqual(p.otherLinks, ['https://forms.example.com/register-123']);
  assert.match(jobs[0].originalText, /Sir please do the registration/);
});

test('Invitation PDF alone (no time anywhere) -> all-day event on the right date', () => {
  const jobs = planJobs([{ id: 'a', ts: ts('12:23'), kind: 'document', name: 'invite.pdf', text: email }]);
  const p = parseJob(jobs[0]);
  assert.equal(p.status, 'ok');
  assert.equal(when(p), '18-12-2026 all day');
});

test('Agenda alone (no date) is not added', () => {
  const jobs = planJobs([{ id: 'b', ts: ts('12:23'), kind: 'document', name: 'Agenda.pdf', text: agenda }]);
  assert.notEqual(parseJob(jobs[0]).status, 'ok');
});

test('Two different meetings sent back to back stay separate', () => {
  const jobs = planJobs([
    { id: 'a', ts: ts('10:00'), kind: 'text', text: 'Meeting on Document Portal RFQ\n22 December\n11:00 - 12:00' },
    { id: 'b', ts: ts('10:01'), kind: 'text', text: 'VC with Partner Ministry\n22 December\n3 pm - 4 pm' },
    { id: 'c', ts: ts('10:02'), kind: 'text', text: 'Please attend sir' },
  ]);
  assert.equal(jobs.length, 2);
  assert.deepEqual(jobs.map((j) => when(parseJob(j))), ['22-12-2026 11:00-12:00', '22-12-2026 15:00-16:00']);
  assert.match(jobs[0].originalText, /Please attend sir/);
});

test('Messages far apart are read separately', () => {
  const jobs = planJobs([
    { id: 'a', ts: ts('10:00'), kind: 'text', text: 'Meeting on Document Portal RFQ' },
    { id: 'b', ts: ts('10:30'), kind: 'text', text: '22 December 11:00 - 12:00' },
  ]);
  assert.equal(jobs.length, 2);
});

test('A PDF with no text (scanned) is reported, not guessed', async () => {
  const r = await extractText({ mimetype: 'application/pdf', filename: 'x.pdf', data: Buffer.from('%PDF-1.4\n%%EOF').toString('base64') });
  assert.equal(r.text, '');
  assert.ok(r.error);
});

test('Description from a PDF: lines broken by the page edge are rejoined, registration link kept', () => {
  const jobs = planJobs([
    { id: 'a', ts: ts('12:23'), kind: 'document', name: 'invite.pdf', text: email },
    { id: 'b', ts: ts('12:23'), kind: 'document', name: 'Agenda.pdf', text: agenda },
  ]);
  const p = parseJob(jobs[0]);
  assert.match(p.description, /an address by Dr\. Asha Rao on 18th December 2026 at Lecture Hall 2, Example Institute\./);
  assert.match(p.description, /Registration: https:\/\/forms\.example\.com\/register-123/);
});
