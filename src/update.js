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
const { findWhen, dropOldDate } = require('./parser');

const STOP_MARK = /^\s*(?:[❌✖✗🚫⛔🔴]\uFE0F?\s*)?(postponed|deferred|cancell?ed|called off|stands? cancell?ed|not (?:be )?held|on hold)\b\s*[:\-–—]?\s*/iu;
const STOP_EMOJI = /^\s*[❌✖✗🚫⛔🔴]\uFE0F?\s*/u;
const GO_MARK = /^\s*(?:[✅✔☑🟢]\uFE0F?\s*)?(will go ahead|going ahead|go ahead|goes ahead|confirmed|as scheduled|as per schedule|will be held|to be held|on schedule|stands)\b\s*(?:as (?:per )?(?:scheduled|planned))?\s*[:\-–—]?\s*/iu;
const GO_EMOJI = /^\s*[✅✔☑🟢]\uFE0F?\s*/u;
const TIME_RE = /\b\d{1,2}(?:[:.]\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)|\b\d{1,2}[:.]\d{2}\b/i;

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const cut = (s) => clean(s).replace(/^[\s,;:.\-–—]+|[\s,;:.\-–—]+$/g, '');

// "M/s Alpha Labs (11:00 AM)" → { name: 'M/s Alpha Labs', ... }; "M/s Delta Corp, 3:00 PM – 4:00 PM IST, Room 5" handled by goItem
// where a postponed session goes: "… to 30 Dec, 4 PM", "… → 4:00 PM", "… now at 5 pm"
const NEW_AT_RE = /\s(?:to|till|until|now(?:\s+(?:at|on))?|shifted\s+to|moved\s+to|rescheduled\s+to|→|->|=>)\s/i;
function newWhen(text, received) {
  const m = NEW_AT_RE.exec(` ${text} `);
  if (!m) return { newDate: null, newStart: null, newEnd: null, newEndGiven: false };
  const w = findWhen(` ${text} `.slice(m.index + m[0].length), received);
  return { newDate: w.date, newDateKind: w.dateKind, newStart: w.start, newEnd: w.end, newEndGiven: w.endGiven };
}
// "M/s Alpha Labs (11:00 AM), M/s Beta Systems (12:15 PM) to 30 Dec, 4 PM and M/s Gamma Tech (1:45 PM)": one item each. A comma
// followed by a time or a date ("30 Dec, 4 PM") stays inside its item.
function stopItems(rest, received, lineNew = null) {
  return rest.split(/\s*(?:,|;|\band\b|&)\s*(?=[^)]*(?:\(|$))(?!\s*\d)/i).map((part) => {
    let p = clean(part);
    if (!p) return null;
    // "(11:00 AM → 4:00 PM)": an arrow inside the brackets gives the new time
    p = p.replace(/\(([^)]*?)\s*(?:→|->|=>)\s*([^)]*)\)/, '($1) → $2');
    const nw = newWhen(p.replace(/\(.*?\)/g, ' '), received);
    const oldText = NEW_AT_RE.test(` ${p.replace(/\(.*?\)/g, ' ')} `) ? (/\((.*?)\)/.exec(p) || [])[1] || p.split(NEW_AT_RE)[0] : p;
    const w = findWhen(oldText, received);
    const bare = p.replace(/\(.*?\)/g, ' ').split(NEW_AT_RE)[0];
    const name = cut(bare.replace(new RegExp(TIME_RE.source, 'gi'), ' ').replace(/\b(?:IST|onwards)\b/gi, ' ').replace(/(\d)\s*hrs?\b/gi, '$1').replace(/[–—-]\s*$/, ''));
    const n = nw.newDate || nw.newStart ? nw : (lineNew || nw);
    return name ? { name, start: w.start, end: w.end, endGiven: w.endGiven, ...n } : null;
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
      // "Postponed to 2 January 2027: M/s A (11:00 AM), M/s B (12:15 PM)" — a new date or time for the whole line
      let rest = body.replace(STOP_EMOJI, '').replace(STOP_MARK, '');
      let lineNew = null;
      const head = /^(?:to|till|until)\s+([^:]{3,60}):\s*([\s\S]*)$/i.exec(rest);
      if (head) { const w = findWhen(head[1], received); if (w.date || w.start) lineNew = { newDate: w.date, newDateKind: w.dateKind, newStart: w.start, newEnd: w.end, newEndGiven: w.endGiven }; rest = head[2]; }
      for (const it of stopItems(rest, received, lineNew)) out[x.kind].push({ ...it, title: titleFor(it.name) });
    }
  }
  return out.goAhead.length + out.postponed.length + out.cancelled.length ? out : null;
}

/**
 * A list of meetings, one per line, under a heading such as "Tomorrow's meetings:" / "Schedule for 30 Dec:".
 *   Tomorrow's meetings:
 *   11:00 AM – Budget review (Room 2)
 *   3:00 PM – HR review (Room 4)
 * Returns the same shape as readUpdate (all sessions "going ahead"), or null. An agenda of one meeting is not a list.
 */
const LIST_HEAD_RE = /\b(meetings|reviews|sessions|calls|presentations|discussions|syncs|engagements|appointments|programmes|programs|events|schedule)\b/i;
function readList(text, received = new Date()) {
  const lines = String(text || '').replace(/\r/g, '').split('\n').map((l) => l.replace(/^\s*(?:[-•*▪►➤]|\d{1,2}[.)])\s+/, '').trim());
  const timed = lines.map((l, i) => ({ l, i })).filter(({ l }) => TIME_RE.test(l) && /[a-z]{3,}/i.test(l.replace(new RegExp(TIME_RE.source, 'gi'), ' ').replace(/\b(?:am|pm|ist|to|hrs?)\b/gi, ' ')));
  if (timed.length < 2) return null;
  const header = lines.slice(0, timed[0].i).filter(Boolean).filter((l) => !/^(dear|hi|hello|respected)\b.{0,30}[,.]?$/i.test(l)).join(' ');
  if (!LIST_HEAD_RE.test(header) || /\bagenda\b/i.test(header)) return null;
  const hw = findWhen(header, received);
  // the date it moved from ("rescheduled from 28-12-2026 to …"), to find invites already sent for these sessions
  const fromM = /\bfrom\s+([^\n]{4,40}?)\s+to\b/i.exec(header);
  const oldDate = fromM && /\b(re-?schedul\w*|moved|shifted|postponed|preponed|deferred)\b/i.test(header) ? findWhen(fromM[1], received).date : null;
  // what the sessions are ("The RFQ 9 – Example Services presentations by …" / "technical presentations for RFQ 9 – …")
  const KIND_RE = /(presentation|meeting|review|session|demo|interview|discussion|call|briefing|workshop)s?\b/i;
  let kind = '', topic = '';
  const before = /^(?:dear\s+\w+[,.]?\s*)?(?:the\s+)?(.{3,90}?)\s+((?:technical\s+)?(?:presentation|meeting|review|session|demo|interview|discussion|briefing|workshop)s?)\b\s+(?:by|of|with|for)\b/i.exec(dropOldDate(header));
  if (before && /[a-z]{3,}/i.test(before[1]) && !/\b(today|tomorrow|yesterday|following|these|our|the)\b'?s?$/i.test(before[1].trim())) {
    kind = before[2]; topic = cut(before[1].replace(/\b(?:today|tomorrow)'?s\b/gi, ' '));
  } else if (KIND_RE.test(header)) {
    const sj = subjectOf(header);
    if (sj.topic && !/\b(today|tomorrow|date|week)\b/i.test(sj.topic)) { kind = sj.kind; topic = sj.topic; }
  }
  kind = kind ? kind.replace(/s$/i, '') : '';
  kind = kind ? kind[0].toUpperCase() + kind.slice(1).toLowerCase() : '';
  const titled = (name) => {
    if (!topic) return name;
    const head = !kind || name.toLowerCase().includes(kind.split(' ').pop().toLowerCase()) ? name : `${kind}: ${name}`;
    return `${head} – ${topic}`;
  };
  // lines after the list ("📍 Online: the Teams link already shared will continue to work"): the place, and a note
  const lastItem = timed[timed.length - 1].i;
  const after = lines.slice(lastItem + 1);
  const signOff = after.findIndex((l) => /^(regards|thanks|thank you|warm regards|best regards|best|sincerely|yours)\b/i.test(l));
  const foot = (signOff >= 0 ? after.slice(0, signOff) : after).filter(Boolean).slice(0, 3);
  const placeLine = foot.find((l) => /^\s*(?:📍|venue\s*:|place\s*:|location\s*:|online\s*:)/iu.test(l));
  const footVenue = placeLine ? cut(placeLine.replace(/^\s*📍\s*/u, '').replace(/^(?:venue|place|location)\s*:\s*/i, ''))
    .replace(/^online\s*:\s*.*\b(teams|meet|zoom|webex)\b.*$/i, (m, app) => `Online (${app[0].toUpperCase() + app.slice(1)} link shared by e-mail)`) : '';
  const footNote = foot.filter((l) => !/^\s*[-–—]+\s*$/.test(l)).join('\n');
  const items = timed.map(({ l }) => {
    const w = findWhen(l, received);
    let venue = (/\(([^)]*)\)\s*$/.exec(l) || [])[1] || '';
    let line = l.replace(/\(([^)]*)\)\s*$/, ' ');
    // "Budget review 11 am, Room 2": what follows the comma after the time is the place
    const m = !venue && new RegExp(`^(.*?(?:${TIME_RE.source}).*?),\\s*(.+)$`, 'i').exec(line);
    if (m && !TIME_RE.test(m[2])) { venue = cut(m[2]); line = m[1]; }
    // "(subject to the bidder's confirmation)", "(tentative)", "TBC": not confirmed yet → a tentative invite
    const tentative = /\b(subject to|tentative(?:ly)?|tbc|to be confirmed|provisional)\b/i.test(l);
    line = line.replace(/\((?:[^)]*\b(?:subject to|tentative|tbc|to be confirmed|provisional)\b[^)]*)\)/gi, ' ');
    if (tentative && /\b(subject to|tentative|tbc|to be confirmed|provisional)\b/i.test(venue)) venue = '';
    const title = cut(line.replace(new RegExp(TIME_RE.source, 'gi'), ' ').replace(/\b(?:IST|onwards)\b/gi, ' ')
      .replace(/^\s*(?:[–—\-:]|to)\s*|\s*(?:[–—\-:]|to)\s*(?=[–—\-:])/gi, ' ').replace(/^\W+/, ''));
    const conf = tentative ? (/\(([^)]*\b(?:subject to|tentative|tbc|to be confirmed|provisional)\b[^)]*)\)/i.exec(l) || [])[1] : '';
    return { name: title, title: titled(title), start: w.start, end: w.end, endGiven: w.endGiven, venue: venue || footVenue,
      note: [conf ? `Tentative: ${conf}.` : '', footNote].filter(Boolean).join('\n'), date: w.date, tentative };
  }).filter((x) => x.title && x.start);
  if (items.length < 2) return null;
  const date = hw.date || (items.every((x) => x.date && x.date === items[0].date) ? items[0].date : null);
  return { date, dateKind: hw.date ? hw.dateKind : 'written', oldDate, kind, subject: topic, goAhead: items, postponed: [], cancelled: [], list: true };
}

module.exports = { readUpdate, readList };
