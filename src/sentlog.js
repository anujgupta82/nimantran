'use strict';
/**
 * A plain-text record of every invite sent: data/sent-log.txt, one line per send, tab-separated:
 *   sent at (ISO) | fingerprint | meeting date and time | title | recipients | invite ID | revision | start | end
 * (lines from before 1.9.0 have only the first five columns)
 * The fingerprint is made from the pasted text (spacing and capitals ignored) plus the names of any
 * dropped files, so pasting the same message again is recognised.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');

const FILE = path.join(store.DATA, 'sent-log.txt');
const HEADER = '# Sent invites. Columns (tab-separated): sent at | fingerprint | meeting | title | sent to | invite ID | revision | start | end\n';

function fingerprint(text, fileNames = []) {
  const t = String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const f = [...fileNames].map((n) => String(n).toLowerCase().trim()).sort().join('|');
  if (!t && !f) return null;
  return crypto.createHash('sha1').update(`${t}\u0000${f}`).digest('hex').slice(0, 16);
}

const clean = (s) => String(s || '').replace(/[\t\r\n]+/g, ' ').trim();
// India time, readable in TextEdit and still a valid date: 2026-12-22T11:39:50+05:30
function nowIST() { return new Date(Date.now() + 330 * 60000).toISOString().slice(0, 19) + '+05:30'; }

function record({ fp, when, title, to, uid = '', seq = 0, start = '', end = '' }) {
  if (!fs.existsSync(FILE)) fs.writeFileSync(FILE, HEADER);
  fs.appendFileSync(FILE, [nowIST(), fp || '-', clean(when), clean(title), to.join(', '), clean(uid), String(seq), clean(start), clean(end)].join('\t') + '\n');
}

function rows() {
  if (!fs.existsSync(FILE)) return [];
  return fs.readFileSync(FILE, 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split('\t'));
}

// Title without "Updated:", "Rescheduled:", "Fwd:" and the like, punctuation, spacing or capitals
function titleKey(t) {
  let s = String(t || '').toLowerCase().trim();
  const lead = /^(updated|update|rescheduled|revised|re|fw|fwd|invitation|invite|reminder)\s*[:\-]\s*/;
  while (lead.test(s)) s = s.replace(lead, '');
  return s.replace(/[^a-z0-9]+/g, ' ').trim();
}

/**
 * The latest invite sent in the last `days` days with the same title but a different date or time:
 * the meeting this one probably updates. Null when there is none, or when the times are the same.
 */
function findEarlier({ title, start, end, days = 30 }) {
  const key = titleKey(title);
  if (!key) return null;
  const since = Date.now() - days * 864e5;
  const hit = rows().reverse().find((p) => p.length >= 9 && p[5] && titleKey(p[3]) === key && Date.parse(p[0]) >= since);
  if (!hit) return null;
  const [at, , when, t, to, uid, seq, s, e] = hit;
  if (s === start && e === end) return null; // the same meeting, not an update
  return { at, when, title: t, to, uid, seq: Number(seq) || 0, start: s, end: e };
}

function find(fp) {
  if (!fp) return [];
  return rows()
    .filter((p) => p.length >= 5 && p[1] === fp)
    .map(([at, , when, title, to]) => ({ at, when, title, to }))
    .reverse(); // newest first
}

module.exports = { fingerprint, record, find, findEarlier, titleKey, FILE };
