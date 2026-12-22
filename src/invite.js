'use strict';
// Turns the details typed or checked on the page into an invite: event times, .ics, subject and email text.
const crypto = require('crypto');
const { istToDate, describeWhen } = require('./parser');
const { buildICS } = require('./ics');

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const URL_RE = /https?:\/\/[^\s<>"']+/gi;

// Web links stay OUT of the email text. When the text holds a link, Mail switches the email to its
// "link preview" layout, and Gmail blocked those emails (DKIM did not pass). The links stay inside the invite.
function withoutLinks(text) {
  return String(text || '').replace(URL_RE, '(link in the attached invite)');
}

function platformName(url) {
  if (/teams\.(microsoft|live)\.com/i.test(url)) return 'Microsoft Teams';
  if (/meet\.google\.com/i.test(url)) return 'Google Meet';
  if (/zoom\.us/i.test(url)) return 'Zoom';
  if (/webex\.com/i.test(url)) return 'Webex';
  return 'online meeting';
}
const gcalStamp = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
const istDay = (d) => new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10).replace(/-/g, '');
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * m: { title, date 'YYYY-MM-DD', start 'HH:MM', end 'HH:MM', allDay, venue, link, organiserName, original }
 * settings: { organiserName, organiserEmail, update: { uid, seq } }  (update: replace an invite sent earlier)
 * Returns { ev, ics, subject, text } or throws an Error naming what is wrong.
 */
function buildInvite(m, to, settings = {}) {
  const title = String(m.title || '').trim();
  if (!title) throw new Error('Add a title');
  const d = DATE_RE.exec(String(m.date || ''));
  if (!d) throw new Error('Add a date');
  const [y, mo, day] = [Number(d[1]), Number(d[2]) - 1, Number(d[3])];
  let start, end;
  if (m.allDay) {
    start = istToDate(y, mo, day, 0, 0);
    end = istToDate(y, mo, day + 1, 0, 0);
  } else {
    const s = TIME_RE.exec(String(m.start || ''));
    const e = TIME_RE.exec(String(m.end || ''));
    if (!s) throw new Error('Add a start time');
    if (!e) throw new Error('Add an end time');
    start = istToDate(y, mo, day, Number(s[1]), Number(s[2]));
    end = istToDate(y, mo, day, Number(e[1]), Number(e[2]));
    if (end <= start) throw new Error('End time must be after the start time');
  }
  if (!to || !to.length) throw new Error('Add at least one email ID to send to');

  const venue = String(m.venue || '').trim();
  const participants = String(m.participants || '').trim();
  const description = String(m.description || '').trim().slice(0, 6000);
  const link = String(m.link || '').trim();
  const organiser = {
    name: String(m.organiserName || settings.organiserName || '').trim(),
    email: settings.organiserEmail || '',
  };
  const descParts = [];
  if (link) descParts.push(`Join: ${link}`);
  if (venue && link) descParts.push(`Venue: ${venue}`);
  if (organiser.name) descParts.push(`Organiser: ${organiser.name}`);
  if (participants) descParts.push(`Participants: ${participants}`);
  if (description) descParts.push(`\n${description}`);

  const key = crypto.createHash('sha1').update(`${title.toLowerCase()}|${start.toISOString()}`).digest('hex');
  const ev = {
    uid: settings.update ? settings.update.uid : `${key}@nimantran`,
    sequence: settings.update ? settings.update.seq : 0,
    title, start, end, allDay: Boolean(m.allDay),
    location: venue || link || '',
    description: descParts.join('\n'),
  };
  const when = describeWhen(start, end, ev.allDay);
  const ics = buildICS(ev, { method: 'REQUEST', organizer: organiser, attendees: to });
  const subject = `${settings.update ? 'Updated' : 'Invitation'}: ${title} @ ${when}`;
  const details = [
    title,
    `When: ${when}`,
    venue ? `Where: ${venue}` : null,
    link ? `Join: ${platformName(link)} link is in the invite` : null,
    organiser.name ? `Organiser: ${organiser.name}` : null,
    participants ? `Participants: ${participants}` : null,
    description ? `\n${withoutLinks(description)}` : null,
  ].filter((x) => x !== null).join('\n');
  const text = `${details}\n\nOpen the attached invite to add this meeting to your calendar.`;

  // Backup for Gmail addresses: an "Add to Google Calendar" link instead of the invite file
  const q = new URLSearchParams({
    action: 'TEMPLATE',
    text: title,
    dates: ev.allDay ? `${istDay(start)}/${istDay(end)}` : `${gcalStamp(start)}/${gcalStamp(end)}`,
    details: ev.description.slice(0, 1500),
    location: ev.location,
    ctz: 'Asia/Kolkata',
  });
  const gcalUrl = `https://calendar.google.com/calendar/render?${q.toString()}`;
  const linkText = `Add this meeting to your Google Calendar (one click):\n${gcalUrl}\n\n${details}`;
  return { ev, ics, subject, text, when, gcalUrl, linkText };
}

module.exports = { buildInvite };
