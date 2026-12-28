'use strict';
// Turns the details typed or checked on the page into an invite: event times, .ics and email subject.
// The email carries no text, only the invite file: Gmail blocks script-made email text from Mail (DKIM).
const crypto = require('crypto');
const { istToDate, describeWhen } = require('./parser');
const { buildICS } = require('./ics');

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const POSTPONED_RE = /^\s*postponed\s*[:\-–]\s*/i;

/**
 * m: { title, date 'YYYY-MM-DD', start 'HH:MM', end 'HH:MM', allDay, venue, link, organiserName, original }
 * settings: { organiserName, organiserEmail, update: { uid, seq } }  (update: replace an invite sent earlier)
 * Returns { ev, ics, subject, when } or throws an Error naming what is wrong.
 */
function buildInvite(m, to, settings = {}) {
  // a postponed meeting keeps its slot, labelled "POSTPONED:", shown as free time and with no reminder
  const postponed = Boolean(m.postponed);
  const bare = String(m.title || '').trim().replace(POSTPONED_RE, '').trim();
  if (!bare) throw new Error('Add a title');
  const title = postponed ? `POSTPONED: ${bare}` : bare;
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
    start = istToDate(y, mo, day, Number(s[1]), Number(s[2]));
    // no end time: 1 hour by default
    end = e ? istToDate(y, mo, day, Number(e[1]), Number(e[2])) : new Date(start.getTime() + 60 * 60000);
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

  const key = crypto.createHash('sha1').update(`${bare.toLowerCase()}|${start.toISOString()}`).digest('hex');
  const ev = {
    uid: settings.update ? settings.update.uid : `${key}@nimantran`,
    sequence: settings.update ? settings.update.seq : 0,
    title, start, end, allDay: Boolean(m.allDay), postponed, tentative: Boolean(m.tentative) && !postponed,
    location: venue || link || '',
    description: descParts.join('\n'),
  };
  const when = describeWhen(start, end, ev.allDay);
  const ics = buildICS(ev, { method: settings.cancel ? 'CANCEL' : 'REQUEST', organizer: organiser, attendees: to });
  const subject = settings.cancel ? `Cancelled: ${bare} @ ${when}` : postponed ? `Postponed: ${bare} (was ${when})` : m.tentative ? `Tentative: ${title} @ ${when}` : `${settings.update ? 'Updated' : 'Invitation'}: ${title} @ ${when}`;
  return { ev, ics, subject, when };
}

module.exports = { buildInvite };
