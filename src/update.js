'use strict';
/**
 * "Schedule update" messages: one message about several sessions, some postponed or cancelled, some going ahead.
 *
 *   Update on today's (28-12-2026) technical presentations for RFQ 9 – Example AI Services:
 *   ❌ Postponed: M/s Alpha Labs (11:00 AM), M/s Beta Systems (12:15 PM) and M/s Gamma Tech (1:45 PM)
 *   ✅ Will go ahead: M/s Delta Corp, 3:00 PM – 4:00 PM IST, Example 4th Floor Conference Room, Example Bhawan. …
 *
 * readUpdate(text, received) → null, or { date, subject, kind, goAhead: [item], postponed: [item], cancelled: [item] }
 *   item: { name, start, end, endGiven, venue, note, title }
 * Only messages with a marked line (❌ / ✅ / "Postponed:" / "Will go ahead:" …) count.
 */
const { findWhen } = require('./parser');

const STOP_MARK = /^\s*(?:[❌✖✗🚫⛔🔴]\uFE0F?\s*)?(postponed|deferred|cancell?ed|called off|stands? cancell?ed|not (?:be )?held|on hold)\b\s*[:\-–—]?\s*/iu;
const STOP_EMOJI = /^\s*[❌✖✗🚫⛔🔴]\uFE0F?\s*/u;
const GO_MARK = /^\s*(?:[✅✔☑🟢]\uFE0F?\s*)?(will go ahead|going ahead|go ahead|goes ahead|confirmed|as scheduled|as per schedule|will be held|to be held|on schedule|stands)\b\s*(?:as (?:per )?(?:scheduled|planned))?\s*[:\-–—]?\s*/iu;
const GO_EMOJI = /^\s*[✅✔☑🟢]\uFE0F?\s*/u;
const TIME_RE = /\b\d{1,2}(?:[:.]\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)|\b\d{1,2}[:.]\d{2}\b/i;

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const cut = (s) => clean(s).replace(/^[\s,;:.\-–—]+|[\s,;:.\-–—]+$/g, '');

// "M/s Alpha Labs (11:00 AM)" → { name: 'M/s Alpha Labs', ... }; "M/s Delta Corp, 3:00 PM – 4:00 PM IST, Room 5" handled by goItem
function stopItems(rest, received) {
  return rest.split(/\s*(?:,|;|\band\b|&)\s*(?=[^)]*(?:\(|$))/i).map((part) => {
    const p = clean(part);
    if (!p) return null;
    const w = findWhen(p, received);
    const name = cut(p.replace(/\(.*?\)/g, ' ').replace(TIME_RE, ' ').replace(/\b(?:IST|onwards)\b/gi, ' ').replace(/(\d)\s*hrs?\b/gi, '$1').replace(/[–—-]\s*$/, ''));
    return name ? { name, start: w.start, end: w.end, endGiven: w.endGiven } : null;
  }).filter(Boolean);
}

function goItem(rest, received) {
  // the sentence(s) after the first full stop are notes ("You can also join online through the Teams link …")
  const m = /^(.*?[^\s.])\.(?:\s+|$)([\s\S]*)$/.exec(rest);
  const head = m ? m[1] : rest;
  const note = m ? clean(m[2]) : '';
  const parts = head.split(/\s*,\s*/).map(clean).filter(Boolean);
  const timeAt = parts.findIndex((p) => TIME_RE.test(p));
  const w = findWhen(head, received);
  let name = timeAt > 0 ? parts.slice(0, timeAt).join(', ') : parts[0] || '';
  if (timeAt === 0) name = cut(parts[0].replace(/\(.*?\)/g, ' ').replace(new RegExp(TIME_RE.source, 'gi'), ' ').replace(/[–—-]/g, ' ').replace(/\bIST\b/gi, ' '));
  const venueParts = timeAt >= 0 ? parts.slice(timeAt + 1) : parts.slice(1);
  return { name: cut(name.replace(/\(.*?\)/g, ' ')), start: w.start, end: w.end, endGiven: w.endGiven, venue: venueParts.join(', '), note };
}

// "Update on today's (28-12-2026) technical presentations for RFQ 9 – Example AI Services:"
function subjectOf(header) {
  let h = clean(header).replace(/[:.]\s*$/, '');
  h = h.replace(/^(?:dear\s+\w+[,.]?\s*)?/i, '').replace(/^(?:(?:an?\s+)?update|revised schedule|schedule update|status|important)\s*(?:on|for|regarding|re|of)?\s*[:\-–]?\s*/i, '');
  h = h.replace(/\((?:[^)]*\d[^)]*)\)/g, ' ').replace(/\b(?:today|tomorrow)'?s\b/gi, ' ').replace(/\bon\s+\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\b/gi, ' ');
  h = clean(h);
  const m = /^(.*?)\s+(?:for|of|on|regarding)\s+(.+)$/i.exec(h);
  let kind = m ? m[1] : h;
  const topic = m ? m[2] : '';
  kind = clean(kind.replace(/\bthe\b/gi, ' ')).replace(/(presentation|session|meeting|review|demo|interview|discussion|call)s\b/i, '$1');
  kind = kind ? kind[0].toUpperCase() + kind.slice(1) : 'Meeting';
  return { kind, topic };
}

function readUpdate(text, received = new Date()) {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  const marked = [];
  lines.forEach((line, i) => {
    if (STOP_MARK.test(line) || STOP_EMOJI.test(line)) marked.push({ i, kind: /cancel|called off|not (?:be )?held/i.test(line) ? 'cancelled' : 'postponed' });
    else if (GO_MARK.test(line) || GO_EMOJI.test(line)) marked.push({ i, kind: 'go' });
  });
  // a schedule update has a marked line with a time, and either both kinds or two or more sessions
  const withTime = marked.filter((x) => TIME_RE.test(lines[x.i]));
  if (!withTime.length) return null;
  const kinds = new Set(marked.map((x) => (x.kind === 'go' ? 'go' : 'stop')));
  const stopCount = marked.filter((x) => x.kind !== 'go').reduce((n, x) => n + stopItems(lines[x.i].replace(STOP_EMOJI, '').replace(STOP_MARK, ''), received).length, 0);
  if (kinds.size < 2 && stopCount < 2 && marked.length < 2) return null;

  // the header: the text before the first marked line, without the greeting
  const before = lines.slice(0, marked[0].i).map(clean).filter((l) => l && !/^(dear|hi|hello|respected)\b.{0,30}[,.]?$/i.test(l));
  const header = before.join(' ');
  const hw = findWhen(header, received);
  const { kind, topic } = subjectOf(header);
  // "Review: Budget review" reads badly: when the name already says what it is, the name is enough
  const kindWord = kind.split(' ').pop().toLowerCase();
  const titleFor = (name) => {
    const head = name.toLowerCase().includes(kindWord) ? name : `${kind}: ${name}`;
    return topic ? `${head} – ${topic}` : head;
  };
  const out = { date: hw.date, dateKind: hw.dateKind, kind, subject: topic, goAhead: [], postponed: [], cancelled: [] };
  for (const x of marked) {
    // a marked item can run over to the next lines until a blank line or the next marked line
    const next = marked.find((y) => y.i > x.i);
    let body = [lines[x.i]];
    for (let j = x.i + 1; j < (next ? next.i : lines.length) && clean(lines[j]); j++) body.push(lines[j]);
    body = clean(body.join(' '));
    if (x.kind === 'go') {
      const it = goItem(body.replace(GO_EMOJI, '').replace(GO_MARK, ''), received);
      if (it.name || it.start) out.goAhead.push({ ...it, title: titleFor(it.name || 'session') });
    } else {
      for (const it of stopItems(body.replace(STOP_EMOJI, '').replace(STOP_MARK, ''), received)) out[x.kind].push({ ...it, title: titleFor(it.name) });
    }
  }
  return out.goAhead.length + out.postponed.length + out.cancelled.length ? out : null;
}

module.exports = { readUpdate };
