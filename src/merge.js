'use strict';
// Rescheduled meetings: the new message wins for everything it says; what it leaves out comes from the invite sent before.

const KEEP = [
  ['venue', 'venue'],
  ['link', 'online link'],
  ['participants', 'participants'],
  ['description', 'description'],
  ['organiserName', 'organiser'],
];
const toMin = (t) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const toTime = (x) => String(Math.floor(x / 60) % 24).padStart(2, '0') + ':' + String(x % 60).padStart(2, '0');

/**
 * now: the details on the page (endAuto = the end time was not in the message, it was set to 1 hour)
 * before: the details of the invite sent earlier, or null
 * Returns { meeting, kept: ['venue', 'online link', 'length (1 h 30 min)'] }
 */
function mergeUpdate(now, before) {
  const meeting = { ...now };
  const kept = [];
  if (!before) return { meeting, kept };
  for (const [k, label] of KEEP) {
    if (!String(meeting[k] || '').trim() && String(before[k] || '').trim()) { meeting[k] = before[k]; kept.push(label); }
  }
  // no end time in the new message: keep the meeting as long as it was
  const s = toMin(meeting.start), bs = toMin(before.start), be = toMin(before.end);
  if (!meeting.allDay && meeting.endAuto && s != null && !before.allDay && bs != null && be != null) {
    const length = (be - bs + 1440) % 1440;
    if (length > 0 && length !== 60) {
      meeting.end = toTime(s + length);
      kept.push(`length (${Math.floor(length / 60) ? Math.floor(length / 60) + ' h' : ''}${length % 60 ? ' ' + (length % 60) + ' min' : ''})`.replace('( ', '('));
    }
  }
  return { meeting, kept };
}

module.exports = { mergeUpdate };
