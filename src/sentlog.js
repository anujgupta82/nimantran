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

function record({ fp, when, title, to, uid = '', seq = 0, start = '', end = '', cancelled = false }) {
  if (!fs.existsSync(FILE)) fs.writeFileSync(FILE, HEADER);
  const cols = [nowIST(), fp || '-', clean(when), clean(title), to.join(', '), clean(uid), String(seq), clean(start), clean(end)];
  if (cancelled) cols.push('cancelled');
  fs.appendFileSync(FILE, cols.join('\t') + '\n');
}

// The latest line for each invite ID, newest first: { at, when, title, to, uid, seq, start, end, cancelled }
function latestByUid() {
  const seen = new Map();
  for (const p of rows()) {
    if (p.length < 9 || !p[5]) continue;
    seen.set(p[5], { at: p[0], when: p[2], title: p[3], to: p[4], uid: p[5], seq: Number(p[6]) || 0, start: p[7], end: p[8], cancelled: p[9] === 'cancelled' });
  }
  return [...seen.values()].reverse();
}
const isCancelled = (uid) => { const l = latestByUid().find((x) => x.uid === uid); return Boolean(l && l.cancelled); };

// The same meeting (title, start and end) already sent and not cancelled: a resend of it
function findSameActive({ title, start, end }) {
  const key = titleKey(title);
  return latestByUid().find((x) => !x.cancelled && titleKey(x.title) === key && x.start === start && x.end === end) || null;
}
const uidUsed = (uid) => latestByUid().some((x) => x.uid === uid);

// Invites still on calendars that a cancellation could take off: not cancelled, not long past
function cancellable({ pastDays = 1 } = {}) {
  const since = Date.now() - pastDays * 864e5;
  return latestByUid().filter((x) => !x.cancelled && Date.parse(x.end || x.start) >= since)
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}
// The sent invite a "Cancelled: <title>" message is about (same title; the next one coming up, else the latest)
function findForCancel(title) {
  const key = titleKey(title);
  if (!key) return null;
  // the same title, or the sent title found as whole words inside the message's
  const hits = cancellable().filter((x) => { const k = titleKey(x.title); return k && (k === key || ` ${key} `.includes(` ${k} `) || ` ${k} `.includes(` ${key} `)); });
  return hits[0] || null;
}

function rows() {
  if (!fs.existsSync(FILE)) return [];
  return fs.readFileSync(FILE, 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split('\t'));
}

// Title without "Updated:", "Rescheduled:", "Fwd:" and the like, punctuation, spacing or capitals
function titleKey(t) {
  let s = String(t || '').toLowerCase().trim();
  const lead = /^(updated|update|rescheduled|revised|re|fw|fwd|invitation|invite|reminder|postponed)\s*[:\-]\s*/;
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
  if (!hit || isCancelled(hit[5])) return null; // a cancelled meeting is not updated: a new invite is sent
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

// The details of each invite as last sent, by invite ID, so an update can keep what the new message leaves out
const DETAILS = path.join(path.dirname(FILE), 'sent-details.json');
const DETAIL_KEYS = ['title', 'allDay', 'date', 'start', 'end', 'venue', 'link', 'participants', 'description', 'organiserName'];
function readDetails() { try { return JSON.parse(fs.readFileSync(DETAILS, 'utf8')); } catch { return {}; } }
function saveDetails(uid, m) {
  if (!uid) return;
  const all = readDetails();
  all[uid] = Object.fromEntries(DETAIL_KEYS.map((k) => [k, m[k] ?? '']));
  fs.writeFileSync(DETAILS, JSON.stringify(all, null, 2));
}
function details(uid) { return readDetails()[uid] || null; }

// Which WhatsApp messages each invite came from (data/sources.json: { messageKey: inviteId }), so a reply to that
// message can be matched to the invite
const SOURCES = path.join(path.dirname(FILE), 'sources.json');
function readSources() { try { return JSON.parse(fs.readFileSync(SOURCES, 'utf8')); } catch { return {}; } }
function linkSources(keys, uid) {
  if (!uid) return;
  const all = readSources();
  for (const k of [].concat(keys || []).flatMap((x) => String(x).split('|')).filter(Boolean)) all[k] = uid;
  fs.writeFileSync(SOURCES, JSON.stringify(all, null, 2));
}
const uidForSource = (key) => readSources()[key] || null;
// an invite replaced by a new one (cancel-then-resend for some .gov calendars): its messages now point to the new one
function remapSources(oldUid, newUid) {
  if (!oldUid || !newUid || oldUid === newUid) return;
  const all = readSources();
  let changed = false;
  for (const k of Object.keys(all)) if (all[k] === oldUid) { all[k] = newUid; changed = true; }
  if (changed) fs.writeFileSync(SOURCES, JSON.stringify(all, null, 2));
}
// the latest row of an invite, shaped like findEarlier's answer; null if unknown or cancelled
function active(uid) {
  const r = latestByUid().find((x) => x.uid === uid);
  return r && !r.cancelled ? r : null;
}

module.exports = { linkSources, uidForSource, remapSources, active, fingerprint, record, find, findEarlier, titleKey, saveDetails, details, cancellable, findForCancel, findSameActive, uidUsed, latestByUid, FILE, DETAILS };
