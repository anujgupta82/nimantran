'use strict';
/**
 * Invites often arrive as a burst of messages from one person, e.g.
 *   [PDF: forwarded invitation email] [PDF: agenda] [list of names] ["Sir please do the registration"]
 * planJobs() decides which messages belong to one meeting.
 *
 * items: [{ id, ts (unix seconds), kind: 'text' | 'document', name?, text }] from ONE chat, any order.
 * Returns jobs: [{ ids, parseText, originalText, attachments, receivedAt, allowAllDay }]
 *
 * Rules
 *  1. Messages more than `gapMinutes` apart start a new burst.
 *  2. Inside a burst, every message that is a complete invite on its own becomes its own meeting,
 *     except that complete invites on the same day are merged (an invitation PDF + an agenda PDF).
 *  3. The other messages (names list, instructions, an agenda without a date...) are attached to the
 *     first meeting of the burst. If there is no complete invite, the whole burst is read together.
 */
const { parse, fmtIST } = require('./parser');

const DOC_LIMIT = 3500;

function originalOf(items) {
  return items.map((it) => (it.kind === 'document'
    ? `📎 ${it.name || 'attachment'}${it.text ? ':\n' + (it.text.length > DOC_LIMIT ? it.text.slice(0, DOC_LIMIT) + ' …' : it.text) : (it.error ? ` (${it.error})` : '')}`
    : it.text)).join('\n\n');
}

function job(items) {
  const sorted = [...items].sort((a, b) => a.ts - b.ts);
  return {
    ids: sorted.map((i) => i.id),
    parseText: sorted.map((i) => i.text).filter(Boolean).join('\n\n'),
    originalText: originalOf(sorted),
    attachments: sorted.filter((i) => i.kind === 'document').map((i) => i.name),
    receivedAt: new Date(sorted[0].ts * 1000),
    allowAllDay: sorted.some((i) => i.kind === 'document' && i.text),
  };
}

function splitBursts(items, gapMinutes) {
  const sorted = [...items].sort((a, b) => a.ts - b.ts);
  const bursts = [];
  for (const it of sorted) {
    const cur = bursts[bursts.length - 1];
    if (cur && it.ts - cur[cur.length - 1].ts <= gapMinutes * 60) cur.push(it); else bursts.push([it]);
  }
  return bursts;
}

function planJobs(items, { gapMinutes = 2 } = {}) {
  const jobs = [];
  for (const burst of splitBursts(items, gapMinutes)) {
    if (burst.length === 1) { jobs.push(job(burst)); continue; }
    // clusters of complete invites: merged only when same day AND (a document is involved or same start time)
    const clusters = []; // { day, start, hasDoc, items }
    const separate = [];
    const fragments = [];
    for (const it of burst) {
      const p = parse(it.text || '', { ref: new Date(it.ts * 1000), allowAllDay: false });
      if (p.status === 'change') separate.push(it);
      else if (p.status === 'ok') {
        const day = fmtIST(p.start).date;
        const isDoc = it.kind === 'document';
        const c = clusters.find((x) => x.day === day && (x.hasDoc || isDoc || x.start === p.start.getTime()));
        if (c) { c.items.push(it); c.hasDoc = c.hasDoc || isDoc; } else clusters.push({ day, start: p.start.getTime(), hasDoc: isDoc, items: [it] });
      } else fragments.push(it);
    }
    separate.forEach((it) => jobs.push(job([it])));
    const groups = clusters.map((c) => c.items);
    if (!groups.length) { if (fragments.length) jobs.push(job(fragments)); continue; }
    groups.forEach((g, i) => jobs.push(job(i === 0 ? [...g, ...fragments] : g)));
  }
  return jobs;
}

module.exports = { planJobs };
