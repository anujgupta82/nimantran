'use strict';
/**
 * Your feedback on what Nimantran picked up (v2.8), kept on this Mac only (data/feedback.json; never in git).
 *
 *  - "Not an invite": a message that should never have waited for your OK. With `suppress`, messages much like it
 *    (same words, mostly) are not asked about again. A clear invite is still sent, even if it looks alike.
 *  - "Missed": a message Nimantran should have picked up, with how it read it at the time.
 *
 * Entries: { id, at, kind: 'not-invite' | 'missed', reason, note, text, chat, sender, why, suppress }
 * The export (a text file) is for sharing with whoever maintains Nimantran, so each case becomes a test.
 */
const fs = require('fs');
const path = require('path');

const dataDir = () => process.env.INVITE_DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = () => path.join(dataDir(), 'feedback.json');
const SIMILAR = 0.6;   // share of distinct words in common for "a message much like it"

function list() { try { return JSON.parse(fs.readFileSync(FILE(), 'utf8')); } catch { return []; } }
function save(l) { fs.mkdirSync(dataDir(), { recursive: true }); fs.writeFileSync(FILE(), JSON.stringify(l, null, 2), { mode: 0o600 }); return l; }

function add(entry) {
  const l = list();
  const e = { id: 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), at: new Date().toISOString(), suppress: false, ...entry };
  l.push(e);
  save(l.slice(-500));
  return e;
}
function remove(id) { return save(list().filter((e) => e.id !== id)); }

const STOP = new Set('the and for with this that from are was were will has have had you your our all any can may not but its into than then them they their there here also very more most such only just over been being would should could please kindly dear team sir madam regards thanks thank'.split(' '));
function words(text) {
  return new Set(String(text || '').toLowerCase().replace(/https?:\/\/\S+/g, ' ').match(/[a-z\u0900-\u097f]{3,}/g)?.filter((w) => !STOP.has(w)) || []);
}
function similarity(a, b) {
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return 0;
  let both = 0;
  for (const w of A) if (B.has(w)) both++;
  return both / (A.size + B.size - both);
}
/** A "not an invite" entry (with suppress) that this message is much like, or null. */
function likeNotInvite(text) {
  let best = null;
  for (const e of list()) {
    if (e.kind !== 'not-invite' || !e.suppress) continue;
    const s = similarity(text, e.text);
    if (s >= SIMILAR && (!best || s > best.score)) best = { ...e, score: s };
  }
  return best;
}

/** All feedback as a plain-text file. It holds message text: check it before sharing. */
function exportText() {
  const l = list();
  const out = [`Nimantran feedback, exported ${new Date().toISOString()}`, `${l.length} item(s). Contains message text from your WhatsApp: check before sharing.`, ''];
  l.forEach((e, i) => {
    out.push(`=== ${i + 1}. ${e.kind === 'missed' ? 'MISSED (should have been picked up)' : 'NOT AN INVITE (should not have been picked up)'} · ${e.at}`);
    if (e.reason) out.push(`Reason: ${e.reason}`);
    if (e.note) out.push(`Note: ${e.note}`);
    if (e.chat || e.sender) out.push(`From: ${[e.chat, e.sender].filter(Boolean).join(' · ')}`);
    if (e.why) out.push(`Nimantran said: ${e.why}`);
    out.push('--- message ---', e.text || '', '');
  });
  return out.join('\n');
}

module.exports = { list, add, remove, likeNotInvite, similarity, exportText, SIMILAR };
