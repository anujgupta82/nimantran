'use strict';
// Builds the iCalendar (.ics) text of a meeting invite.

function utc(d) {
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}
function istDate(d) { // YYYYMMDD of the date in India time
  return new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10).replace(/-/g, '');
}
function esc(s) {
  return String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}
// Fold lines to 73 bytes as RFC 5545 requires (multi-byte safe)
function fold(line) {
  const out = [];
  let cur = '';
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch) > 73) { out.push(cur); cur = ' ' + ch; } else cur += ch;
  }
  out.push(cur);
  return out.join('\r\n');
}

/**
 * ev: { uid, sequence, title, start, end, allDay, location, description, postponed }
 * postponed: tentative, shown as free time, no reminder; tentative: a new time not yet confirmed (keeps its reminder)
 * An update keeps the uid and raises sequence, so calendars move the meeting instead of adding a copy.
 * opts.method: 'REQUEST' for an emailed invite (default), 'CANCEL' to take a sent invite off calendars
 *   (same uid, higher sequence), or undefined for a plain event file
 * opts.organizer: { email, name }   opts.attendees: [email, ...]
 */
function buildICS(ev, opts = { method: 'REQUEST' }) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Nimantran//Meeting Invite//EN',
    'CALSCALE:GREGORIAN',
  ];
  if (opts.method) lines.push(`METHOD:${opts.method}`);
  lines.push(
    'BEGIN:VEVENT',
    `UID:${ev.uid}`,
    `DTSTAMP:${utc(new Date())}`,
    ev.allDay ? `DTSTART;VALUE=DATE:${istDate(ev.start)}` : `DTSTART:${utc(ev.start)}`,
    ev.allDay ? `DTEND;VALUE=DATE:${istDate(ev.end)}` : `DTEND:${utc(ev.end)}`,
    `SUMMARY:${esc(ev.title)}`,
  );
  if (ev.location) lines.push(`LOCATION:${esc(ev.location)}`);
  if (ev.description) lines.push(`DESCRIPTION:${esc(ev.description)}`);
  if (opts.method === 'REQUEST' || opts.method === 'CANCEL') {
    const org = opts.organizer || {};
    const cn = org.name ? `;CN="${String(org.name).replace(/["\\;:,]/g, ' ')}"` : '';
    lines.push(`ORGANIZER${cn}:mailto:${org.email || 'organiser@invalid'}`);
    for (const a of opts.attendees || []) {
      lines.push(`ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:${a}`);
    }
  }
  lines.push(
    `SEQUENCE:${Number(ev.sequence) || 0}`,
    opts.method === 'CANCEL' ? 'STATUS:CANCELLED' : ev.postponed || ev.tentative ? 'STATUS:TENTATIVE' : 'STATUS:CONFIRMED',
    ev.postponed ? 'TRANSP:TRANSPARENT' : 'TRANSP:OPAQUE',
  );
  if (opts.method !== 'CANCEL' && !ev.postponed) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Reminder', 'TRIGGER:-PT15M', 'END:VALARM');
  lines.push(
    'END:VEVENT',
    'END:VCALENDAR',
  );
  return lines.map(fold).join('\r\n') + '\r\n';
}

module.exports = { buildICS };
