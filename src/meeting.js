'use strict';
// A reading (from the parser) turned into the meeting fields shown on the page and used for sending.
const { fmtIST } = require('./parser');
const { buildInvite } = require('./invite');
const sentlog = require('./sentlog');

// "Reminder: Budget review" → "Budget review"
// … and "Review meeting moved to" → "Review meeting" (the change words belong to the message, not the title)
const bareTitle = (t) => (t ? String(t).replace(/^\s*(?:gentle\s+)?reminder\s*[:\-–—]\s*/i, '')
  .replace(/\s+(?:(?:has|have)\s+been\s+|is\s+|are\s+|now\s+)?(?:re-?scheduled|moved|shifted|postponed|preponed|deferred|changed)(?:\s+(?:to|from|on))?\s*$/i, '').trim() || t : t);
function meetingFromParse(p, job) {
  const base = { original: job.originalText, files: job.attachments, received: p.received || null };
  if (p.status !== 'ok' && !p.noDate) return { ...base, status: p.status, reason: p.reason || null, cancel: Boolean(p.cancel), title: bareTitle(p.title) || null };
  const s = fmtIST(p.start), e = fmtIST(p.end);
  return {
    ...base,
    status: p.noDate ? 'incomplete' : 'ok',
    reason: p.noDate ? p.reason : undefined,
    noDate: Boolean(p.noDate),
    title: bareTitle(p.title),
    date: p.noDate ? '' : s.iso.slice(0, 10),
    start: p.allDay ? '' : s.time,
    end: p.allDay ? '' : e.time,
    allDay: Boolean(p.allDay),
    endGiven: Boolean(p.endGiven),
    dateKind: p.dateKind,
    venue: p.physicalLocation || '',
    link: p.link || '',
    participants: p.attendees || '',
    description: p.description || '',
    warnings: p.warnings,
  };
}

// An invite sent earlier that this meeting probably updates (same title, other date or time)
function earlierFor(m) {
  try {
    const { ev } = buildInvite(m, ['check@example.invalid']);
    return sentlog.findEarlier({ title: ev.title, start: ev.start.toISOString(), end: ev.end.toISOString() });
  } catch { return null; }
}

module.exports = { meetingFromParse, earlierFor };
