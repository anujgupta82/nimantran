'use strict';
// Run with: npm test
const test = require('node:test');
const assert = require('node:assert');
const { parse, fmtIST } = require('../src/parser');

// Reference "received at" time: 18-12-2026 15:55 IST
const ref = new Date('2026-12-18T15:55:00+05:30');
const when = (p) => `${fmtIST(p.start).date} ${fmtIST(p.start).time}-${fmtIST(p.end).time}`;

test('Sample 1: Teams standup with year and AM on start only', () => {
  const p = parse(`Standup Update Meeting with DEPT-TEAM-FAQ Chatbot
Time -  10:30AM-11:30 18 December 2026 Friday
https://teams.microsoft.com/meet/1000000000001?p=ExampleLinkA1`, { ref });
  assert.equal(p.status, 'ok');
  assert.equal(p.title, 'Standup Update Meeting with DEPT-TEAM-FAQ Chatbot');
  assert.equal(when(p), '18-12-2026 10:30-11:30');
  assert.equal(p.platform, 'Microsoft Teams');
  assert.match(p.location, /^https:\/\/teams\.microsoft\.com\/meet\//);
  assert.deepEqual(p.warnings, []);
});

test('Sample 2: no year, pm on end only, long Teams link with underscores', () => {
  const p = parse(`Meeting on Example Labs
Thursday, 17 December
5:00 – 6:00pm
Join - https://teams.microsoft.com/l/meetup-join/19%3ameeting_EXAMPLEMEETING0000000000%40thread.v2/0?context=%7b%22Tid%22%3a%2200000000-0000-0000-0000-000000000000%22%2c%22Oid%22%3a%2200000000-0000-0000-0000-000000000001%22%7d`, { ref });
  assert.equal(p.status, 'ok');
  assert.equal(p.title, 'Meeting on Example Labs');
  assert.equal(when(p), '17-12-2026 17:00-18:00');
  assert.ok(p.link.includes('meeting_EXAMPLEMEETING'));
  assert.ok(p.link.endsWith('%7d'));
});

test('Sample 3: physical venue, month-first date', () => {
  const p = parse(`Meeting with Ms Asha Verma, JS, Finance
Wednesday, December 16
3:00pm – 4:00pm
Room No. 1234, 6th Floor, Example Bhawan - I, New Delhi, Entry gate 2, Example Road`, { ref });
  assert.equal(p.status, 'ok');
  assert.equal(p.title, 'Meeting with Ms Asha Verma, JS, Finance');
  assert.equal(when(p), '16-12-2026 15:00-16:00');
  assert.match(p.location, /^Room No\. 1234, 6th Floor, Example Bhawan/);
});

test('Sample 4: O/o venue and attendee list', () => {
  const p = parse(`Meeting with Acme.AI
Wednesday, December 30
12:00pm – 1:00pm
O/o Director
Ms Priya Nair, Ms Meera, Mr Ravi, Mr Karan`, { ref });
  assert.equal(p.status, 'ok');
  assert.equal(p.title, 'Meeting with Acme.AI');
  assert.equal(when(p), '30-12-2026 12:00-13:00');
  assert.equal(p.location, 'O/o Director');
  assert.equal(p.attendees, 'Ms Priya Nair, Ms Meera, Mr Ravi, Mr Karan');
});

test('One-line invite with DD/MM/YYYY and single time', () => {
  const p = parse('Review meeting on Document Portal RFQ on 22/12/2026 at 3 pm in Main Conference Room', { ref });
  assert.equal(p.status, 'ok');
  assert.equal(when(p), '22-12-2026 15:00-16:00');
  assert.match(p.title, /^Review meeting on Document Portal RFQ/);
  assert.ok(p.warnings.some((w) => /end time/.test(w)));
});

test('Tomorrow and 24-hour hrs format', () => {
  const p = parse('*VC with Partner Ministry*\nTomorrow 1500 hrs to 1600 hrs\nhttps://meet.google.com/abc-defg-hij', { ref });
  assert.equal(p.status, 'ok');
  assert.equal(p.title, 'VC with Partner Ministry');
  assert.equal(when(p), '19-12-2026 15:00-16:00');
  assert.equal(p.platform, 'Google Meet');
});

test('Range crossing noon: 11:30 - 1 pm', () => {
  const p = parse('Discussion on Demand System\n5 January\n11:30 - 1 pm', { ref });
  assert.equal(p.status, 'ok');
  assert.equal(when(p), '05-01-2027 11:30-13:00'); // next upcoming 5 Jan
});

test('Reschedule is not auto-added', () => {
  const p = parse('Meeting with Acme.AI is postponed to 2 January, 3pm', { ref });
  assert.equal(p.status, 'change');
});

test('Invite-like message without a time is flagged', () => {
  const p = parse('Meeting with JS sir on 21 December, timing will be shared', { ref });
  assert.equal(p.status, 'incomplete');
});

test('Ordinary chat is ignored', () => {
  assert.equal(parse('Ok sir, noted. Will share the file by evening.', { ref }).status, 'none');
  assert.equal(parse('Please call me at 9876543210', { ref }).status, 'none');
});

test('Formal invite with greeting and labelled fields', () => {
  const p = parse(`Dear Sir,
A meeting is scheduled under the chairmanship of the Director, Example Division
Date: 23.12.2026
Time: 11:00 AM
Venue: Conference Room, 4th Floor, Example Bhawan`, { ref });
  assert.equal(p.status, 'ok');
  assert.equal(p.title, 'A meeting is scheduled under the chairmanship of the Director, Example Division');
  assert.equal(when(p), '23-12-2026 11:00-12:00');
  assert.equal(p.location, 'Conference Room, 4th Floor, Example Bhawan');
});

test('Venue moved out of a one-line title', () => {
  const p = parse('Review meeting on Document Portal RFQ on 22/12/2026 at 3 pm in Main Conference Room', { ref });
  assert.equal(p.title, 'Review meeting on Document Portal RFQ');
  assert.equal(p.location, 'Main Conference Room');
});

test('A comma-separated list of names is read as participants, not the venue', () => {
  const p = parse(`Budget review, project fund ask - Tentative
Thursday, 24 December
4:45 – 5:30pm
Ravi Kumar, Priya Nair, Meera Iyer, Karan Shah, Asha Verma.`, { ref });
  assert.equal(p.status, 'ok');
  assert.equal(p.title, 'Budget review, project fund ask - Tentative');
  assert.equal(when(p), '24-12-2026 16:45-17:30');
  assert.equal(p.location, null);
  assert.equal(p.attendees, 'Ravi Kumar, Priya Nair, Meera Iyer, Karan Shah, Asha Verma');
});

test('A venue with commas is still a venue', () => {
  const p = parse('Review meeting\n24 December\n3:00pm – 4:00pm\nConference Room, Example Bhawan, New Delhi', { ref });
  assert.equal(p.location, 'Conference Room, Example Bhawan, New Delhi');
  assert.equal(p.attendees, null);
});

const today = new Date('2026-12-22T11:10:00+05:30');

test('Meeting ID and passcode go to the description', () => {
  const p = parse(`Review of Example Platform
Tuesday, 22 December
5:00 – 6:00pm

Join: https://teams.microsoft.com/meet/1000000000002?p=ExampleLinkB2
Meeting ID: 100 200 300 400 500
Passcode: Pass1234`, { ref: today });
  assert.equal(p.title, 'Review of Example Platform');
  assert.equal(p.description, 'Meeting ID: 100 200 300 400 500\nPasscode: Pass1234');
  assert.equal(p.platform, 'Microsoft Teams');
});

const SENTENCE_INVITE = `Sir, this called is set up for tomorrow with Anand from Example Systems to discuss understand their technical capabilities, performance benchmarks and commercial models, and seek inputs on framework.

Date: 22/12/2026
Time: 12:30 p.m.
Meeting Link: https://teams.microsoft.com/meet/1000000000003?p=ExampleLinkC3
Meeting ID: 900 800 700 600 50
Passcode: Pass5678`;

test('Title is built from the sentence, never from "Meeting ID:"', () => {
  const p = parse(SENTENCE_INVITE, { ref: today });
  assert.equal(p.title, 'Meeting with Anand from Example Systems');
  assert.match(p.description, /^Sir, this called is set up/);
  assert.match(p.description, /Meeting ID: 900 800 700 600 50\nPasscode: Pass5678$/);
});

test('A written date beats "tomorrow", with a note when they disagree', () => {
  const p = parse(SENTENCE_INVITE, { ref: today });
  assert.equal(when(p), '22-12-2026 12:30-13:30');
  assert.ok(p.warnings.some((w) => /says "tomorrow" \(23-12-2026 counted from 22-12-2026\).*written date was used/.test(w)));
});

test('"Tomorrow" counts from the received date chosen on the page', () => {
  const p = parse('Call with Partner team tomorrow 3 pm', { ref: new Date('2026-12-21T12:00:00+05:30'), receivedSetByUser: true });
  assert.equal(when(p), '22-12-2026 15:00-16:00');
  assert.ok(p.warnings.some((w) => /"tomorrow" counted from 21-12-2026/.test(w)));
});

test('A WhatsApp timestamp gives the received date and is not read as the meeting time', () => {
  const p = parse('[21/12/26, 6:45 PM] Anil PS: Meeting with JS sir tomorrow at 11 am in Room 1012, Example Bhawan', { ref: today });
  assert.equal(when(p), '22-12-2026 11:00-12:00');
  assert.deepEqual(p.received, { date: '2026-12-21', from: 'whatsapp' });
  assert.equal(p.title, 'Meeting with JS sir');
  assert.equal(p.location, 'Room 1012, Example Bhawan');
  const android = parse('21/12/26, 6:45 pm - Anil PS: Review meeting tomorrow 4:00 – 5:00pm', { ref: today });
  assert.equal(when(android), '22-12-2026 16:00-17:00');
});

test('A received date set by hand wins over the WhatsApp timestamp', () => {
  const p = parse('[21/12/26, 6:45 PM] Anil PS: Review meeting tomorrow 4 pm', { ref: new Date('2026-12-20T12:00:00+05:30'), receivedSetByUser: true });
  assert.equal(when(p), '21-12-2026 16:00-17:00');
});

test('An agenda row with "and" is not a list of participants', () => {
  const p = parse('Review meeting\n24 December\n3:00pm – 4:00pm\nArrival and Registration of Participants', { ref: today });
  assert.equal(p.attendees, null);
  const q = parse('Review meeting\n24 December\n3:00pm – 4:00pm\nRavi Kumar and Priya Nair', { ref: today });
  assert.equal(q.attendees, 'Ravi Kumar and Priya Nair');
});

test('One-line invite with commas and a bare weekday: Thursday, 1 hour, venue', () => {
  const ref = new Date('2026-12-23T05:26:00Z'); // Wed 23-12-2026, 10:56 IST
  const r = parse('Discussion on Example Platform bid , Thursday 12 PM, CEO Office', { ref });
  assert.equal(r.status, 'ok');
  assert.equal(r.title, 'Discussion on Example Platform bid');
  assert.equal(r.start.toISOString(), '2026-12-24T06:30:00.000Z'); // Thu 12:00 IST
  assert.equal(r.end.toISOString(), '2026-12-24T07:30:00.000Z');
  assert.equal(r.physicalLocation, 'CEO Office');
  assert.match(r.warnings.join(' '), /"Thursday" taken as Thursday 24-12-2026/);
  assert.match(r.warnings.join(' '), /No end time given; set to 1 hour/);
});

test('One-line invite with next Wednesday, 1 hour', () => {
  const r = parse('Review meeting next Wednesday 3 pm', { ref: new Date('2026-12-23T05:26:00Z') });
  assert.equal(r.title, 'Review meeting');
  assert.equal(r.start.toISOString(), '2026-12-30T09:30:00.000Z'); // "next" skips today: Wed 30-12, 15:00 IST
  assert.equal(r.end.toISOString(), '2026-12-30T10:30:00.000Z');
});

test('One-line invite with abbreviated weekday (Wed) and 1-hour default', () => {
  const r = parse('Sync meeting Wed 11 am', { ref: new Date('2026-12-23T05:26:00Z') });
  assert.equal(r.title, 'Sync meeting');
  assert.equal(r.start.toISOString(), '2026-12-23T05:30:00.000Z'); // a weekday that is today means today
  assert.equal(r.end.toISOString(), '2026-12-23T06:30:00.000Z');
});
test('No date at all: title, time and venue still read; the date is left to the person', () => {
  const r = parse('Discussion on Example Platform bid, 12 PM, CEO Office', { ref: new Date('2026-12-23T05:26:00Z') });
  assert.equal(r.status, 'incomplete');
  assert.equal(r.noDate, true);
  assert.equal(r.title, 'Discussion on Example Platform bid');
  assert.equal(r.physicalLocation, 'CEO Office');
});

test('Commas inside a date or a long sentence are not split', () => {
  const r = parse('Meeting with Ravi, Priya and Meera on Friday 4 pm', { ref: new Date('2026-12-23T05:26:00Z') });
  assert.equal(r.title, 'Meeting with Ravi, Priya and Meera');
  assert.equal(parse('Review on December 24, 2026, 3 pm, Room 5', { ref: new Date('2026-12-23T05:26:00Z') }).start.toISOString(), '2026-12-24T09:30:00.000Z');
});

test('WhatsApp list item: number, invisible marks, "@" and "onwards" stay out of the title', () => {
  const r = parse('23/12/26\n1.\u2060 \u2060PQ Review with Example Head @4:00pm onwards', { ref: new Date('2026-12-23T05:31:00Z') });
  assert.equal(r.status, 'ok');
  assert.equal(r.title, 'PQ Review with Example Head');
  assert.equal(r.start.toISOString(), '2026-12-23T10:30:00.000Z'); // 16:00 IST
  assert.equal(r.end.toISOString(), '2026-12-23T11:30:00.000Z');
});

test('Numbered WhatsApp list item: number prefix, time and venue', () => {
  const s = parse('2) Budget review at 3 pm sharp, Committee Room', { ref: new Date('2026-12-23T05:31:00Z') });
  assert.equal(s.status, 'incomplete');
  assert.equal(s.title, 'Budget review');
  assert.equal(s.physicalLocation, 'Committee Room');
});

test('Agenda: column headings and session rows are never the title', () => {
  const t = 'Agenda\nTime Session Speaker / Moderator\n04:30 PM – 05:00 PM\nArrival and Registration of Participants\n05:00 PM – 05:05 PM\nWelcome and Inaugural Remarks Dean, School of Computing\n06:30 PM – 07:00 PM\nVote of Thanks followed by High Tea';
  const r = parse(t, { ref: new Date('2026-12-23T05:31:00Z') });
  assert.equal(r.status, 'incomplete');
  assert.equal(r.title, 'Agenda');
});

test('"Updated:", "Rescheduled:" and "Postponed:" are not part of the title; the message is read normally', () => {
  const ref = new Date('2026-12-23T05:31:00Z');
  const u = parse('Updated: Discussion on Example bid\nTuesday, 29 December 2026\n3:15 – 4:15pm', { ref });
  assert.equal(u.status, 'ok'); assert.equal(u.title, 'Discussion on Example bid');
  assert.equal(parse('Rescheduled: Review meeting\n30 December 2026, 4 pm', { ref }).title, 'Review meeting');
  assert.equal(parse('Postponed - Budget review on 31 December 2026 at 11 am', { ref }).title, 'Budget review');
  assert.equal(parse('Cancelled: Review meeting 30 December 2026 4 pm', { ref }).status, 'change'); // still held back
});

test('Google Calendar copy: comma in the title, names line, Teams boilerplate', () => {
  const text = 'GPU procurement update, Example Fund ask\nThursday, 24 December\n1:15 – 2:00pm\nRavi Kumar, Priya Nair, Meera Iyer, Arun Rao, Deepa Shah\n\n\nMicrosoft Teams meeting\nJoin:https://teams.microsoft.com/meet/1000000000003?p=ExampleOnly\nMeeting ID:100 200 300 400 500\nPasscode:Pass0000';
  const r = parse(text, { ref: new Date('2026-12-23T06:56:00Z') });
  assert.equal(r.title, 'GPU procurement update, Example Fund ask');
  assert.equal(r.attendees, 'Ravi Kumar, Priya Nair, Meera Iyer, Arun Rao, Deepa Shah');
  assert.equal(r.description, 'Meeting ID:100 200 300 400 500\nPasscode:Pass0000');
  assert.equal(r.start.toISOString(), '2026-12-24T07:45:00.000Z'); // 13:15 IST
});

test('A job title after a name goes in brackets; plain names and existing brackets stay as they are', () => {
  const r = parse('Review meeting\n24 December 3 pm\nRavi Kumar Vice President\nMeera Iyer\nKaran\nSunil Rao Joint Secretary\nAmit Shah CEO\nNisha Paul (Director)', { ref: new Date('2026-12-23T06:00:00Z') });
  assert.equal(r.attendees, 'Ravi Kumar (Vice President), Meera Iyer, Karan, Sunil Rao (Joint Secretary), Amit Shah (CEO), Nisha Paul (Director)');
});

test('"O/o ..." at the end of a title is the venue', () => {
  const r = parse('Review of PQ Platform O/o Example Head\nWednesday, 23 December⋅4:00 – 5:00pm\nJoin:https://teams.microsoft.com/meet/1000000000007?p=ExampleOnly', { ref: new Date('2026-12-23T06:07:00Z') });
  assert.equal(r.title, 'Review of PQ Platform');
  assert.equal(r.physicalLocation, 'O/o Example Head');
});

test('Cancellation messages: held back, with the meeting they are about', () => {
  const ref = new Date('2026-12-23T06:00:00Z');
  for (const [t, title] of [
    ['Cancelled: Quarterly example review\n30 December 2026, 4 pm', 'Quarterly example review'],
    ['The meeting on Budget review scheduled for 31 December 2026 at 11 am stands cancelled.', 'Budget review'],
    ['Budget review - cancelled', 'Budget review'],
  ]) {
    const r = parse(t, { ref });
    assert.equal(r.status, 'change'); assert.equal(r.cancel, true); assert.equal(r.title, title);
  }
  assert.ok(!parse('Meeting with Acme.AI is postponed to 2 January, 3pm', { ref }).cancel);
});

test('Numbered list: split only when there are 2+ items that each have a time', () => {
  const { splitNumbered } = require('../src/parser');
  assert.equal(splitNumbered('23/12/26\n1. Review at 11 am\n2. Sync at 4 pm').length, 2);
  assert.equal(splitNumbered('23/12/26\n1. Review at 11 am\n2. Bring the report').length, 1);
  assert.equal(splitNumbered('1. Review at 11 am').length, 1);
});
