'use strict';
/**
 * Automatic mode (v2.0): on a schedule, read new messages from the WATCHED WhatsApp chats only, find invites,
 *   - SURE   -> send / update / cancel on its own (to "My IDs"), noted in Activity
 *   - UNSURE -> "Needs your OK": nothing is sent without the user's click
 *   - not an invite -> ignored (not stored)
 * Rules agreed with the user:
 *   - a message is acted on only once it is at least 5 minutes old (a sender may delete it)
 *   - first 3 days after switching on: a trial, every invite waits for the user's OK
 *   - "sure" = clear title + a written date (or today / tomorrow) + a time; a bare weekday, anything missing,
 *     a mid-sentence change or a possible cancellation is "unsure"
 *   - past dates are sent anyway; Activity is kept for 30 days
 * Files in data/: watch.json (+ watch-cache.json), auto.json, pending.json, activity.json
 */
const fs = require('fs');
const path = require('path');
const store = require('./store');
const sentlog = require('./sentlog');
const { parse, splitNumbered } = require('./parser');
const { planJobs } = require('./bundler');
const { extractText } = require('./extract');
const { meetingFromParse, earlierFor } = require('./meeting');
const { buildInvite } = require('./invite');
const { sendMeeting, cancelMeeting } = require('./actions');
const { createWhatsApp } = require('./whatsapp');

const SETTLE_MIN = 5;          // wait this long after a message arrives
const BURST_MIN = 2;           // messages this close together belong together (a PDF + its agenda)
const KEEP_DAYS = 30;          // Activity kept this long
const DEFAULT_SCHEDULE = {
  weekday: ['08:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '18:00', '20:00', '22:00'],
  weekend: ['10:00', '14:00', '18:00', '22:00'],
};

const file = (name) => path.join(store.DATA, name);
function readJson(name, fallback) { try { return JSON.parse(fs.readFileSync(file(name), 'utf8')); } catch { return fallback; } }
function writeJson(name, v) { const f = file(name); fs.writeFileSync(f + '.tmp', JSON.stringify(v, null, 2), { mode: 0o600 }); fs.renameSync(f + '.tmp', f); }

let wa = null;
const whatsapp = () => wa || (wa = createWhatsApp({ snapshotDir: file('wa-snapshot') }));
function setWhatsApp(x) { wa = x; }

// ---------- state ----------
function state() {
  const s = readJson('auto.json', {});
  return { enabled: false, startedAt: null, trialStart: null, trialDays: 3, seen: {}, lastRun: null, lastResult: null, lastError: null, ...s,
    schedule: { ...DEFAULT_SCHEDULE, ...(s.schedule || {}) } };
}
function saveState(s) { writeJson('auto.json', s); }
const inTrial = (s, now = new Date()) => Boolean(s.trialStart && now.getTime() < Date.parse(s.trialStart) + s.trialDays * 864e5);

// ---------- watch list: watch.js (only chats you approved are read; suggestions help you choose) ----------
const watch = require('./watch');
const saveWatch = (chats) => watch.setManual(chats);   // v2.0 API: chats added by hand

// ---------- needs your OK ----------
const pendingList = () => readJson('pending.json', []);
const savePending = (l) => writeJson('pending.json', l);
function addPending(p) {
  const l = pendingList();
  if (l.some((x) => x.key === p.key)) return;
  l.push({ id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), createdAt: new Date().toISOString(), ...p });
  savePending(l);
}

// ---------- activity (30 days) ----------
function activity() {
  const since = Date.now() - KEEP_DAYS * 864e5;
  return readJson('activity.json', []).filter((a) => Date.parse(a.at) >= since);
}
function note(type, fields) {
  const l = activity();
  l.push({ at: new Date().toISOString(), type, ...fields });
  writeJson('activity.json', l.slice(-2000));
}

// ---------- schedule (times are India Standard Time) ----------
const IST = 330 * 60000;
function istDay(date) { const d = new Date(date.getTime() + IST); return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), dow: d.getUTCDay() }; }
function slotsOn(day, schedule) {
  const list = day.dow === 0 || day.dow === 6 ? schedule.weekend : schedule.weekday;
  return (list || []).map((t) => /^(\d{1,2}):(\d{2})$/.exec(t)).filter(Boolean)
    .map((m) => new Date(Date.UTC(day.y, day.m, day.d, Number(m[1]), Number(m[2])) - IST)).sort((a, b) => a - b);
}
function dayAt(now, offset) { return istDay(new Date(now.getTime() + offset * 864e5)); }
function latestDue(now, schedule) {
  for (let o = 0; o <= 8; o++) { const s = slotsOn(dayAt(now, -o), schedule).filter((x) => x <= now); if (s.length) return s[s.length - 1]; }
  return null;
}
function nextRun(now, schedule) {
  for (let o = 0; o <= 8; o++) { const s = slotsOn(dayAt(now, o), schedule).find((x) => x > now); if (s) return s; }
  return null;
}
function isDue(now = new Date()) {
  const s = state();
  if (!s.enabled || watch.isEmpty()) return false;
  const due = latestDue(now, s.schedule);
  return Boolean(due && (!s.lastRun || Date.parse(s.lastRun) < due.getTime()));
}
function cleanSchedule(list) {
  const out = String(Array.isArray(list) ? list.join(',') : list || '').split(/[\s,;]+/).filter(Boolean).map((t) => {
    const m = /^(\d{1,2})(?::|\.)?(\d{2})?$/.exec(t.trim());
    if (!m || Number(m[1]) > 23 || Number(m[2] || 0) > 59) throw new Error(`"${t}" is not a time like 10:00`);
    return `${m[1].padStart(2, '0')}:${(m[2] || '00')}`;
  });
  return [...new Set(out)].sort();
}

// ---------- sure / unsure / ignore ----------
const INVITE_SIGN_RE = /\b(meeting|meet|review|discussion|call|session|sync|workshop|training|presentation|interview|conference|webinar|vc|briefing|demo|consultation|committee|board|inauguration|address|keynote|seminar|orientation|invitation|invite|agenda)\b/i;
const DETAILS_SIGN_RE = /\b(meeting id|passcode|join|teams\.microsoft|meet\.google|zoom\.us|webex|venue|room|hall|bhawan|bhavan|o\/o)\b/i;
const DEADLINE_RE = /\b(due|deadline|submit|submission|last date|send (?:it|the|your)|share (?:it|the|your)|by eod)\b/i;
const REMINDER_RE = /\b(starts? in|starting (?:in|now)|in \d+\s*(?:min|mins|minutes)|join now|reminder)\b/i;
const CLEAR_CANCEL_RE = /(^\s*cancel+ed\s*[:\-–])|\b(stands? cancel+ed|has been cancel+ed|have been cancel+ed|is cancel+ed|stand cancel+ed|is called off|has been called off)\b/im;
const ACK_RE = /^(?:(?:ok(?:ay)?|noted|thanks?|thank you|ty|sure|yes|yes sir|no|done|received|will do|will attend|attending|fine|great|good|right|alright|got it|sir|ma'?am|madam|ji|👍|🙏|✅|[.!,\s])+)$/iu;
const GENERIC_TITLE_RE = /^(meeting|untitled meeting|call|discussion|review|sync|vc)?$/i;

/**
 * m: meeting fields (meetingFromParse); text: the messages as received; hasDoc: an invitation file came with it
 * Returns { verdict: 'sure' | 'unsure' | 'ignore', reason }
 */
function classify(m, text, hasDoc) {
  const t = String(text || '').trim();
  const sign = hasDoc || INVITE_SIGN_RE.test(t) || DETAILS_SIGN_RE.test(t) || Boolean(m.link || m.venue);
  if (!t && !hasDoc) return { verdict: 'ignore', reason: 'Empty' };
  if (/\?\s*$/.test(t) && !hasDoc) return { verdict: 'ignore', reason: 'A question' };
  if (REMINDER_RE.test(t)) return { verdict: 'ignore', reason: 'A reminder' };
  if (DEADLINE_RE.test(t) && !(m.link || /meeting id|passcode/i.test(t))) return { verdict: 'ignore', reason: 'A deadline, not a meeting' };
  if (m.cancel) {
    if (!m.cancelOf) return { verdict: 'ignore', reason: 'Cancels a meeting not sent from here' };
    if (CLEAR_CANCEL_RE.test(t)) return { verdict: 'sure', reason: 'Clear cancellation' };
    return { verdict: 'unsure', reason: 'Might be a cancellation' };
  }
  if (m.status === 'change') return sign ? { verdict: 'unsure', reason: 'Mentions a change to a meeting' } : { verdict: 'ignore', reason: 'Not an invite' };
  if (m.status === 'none' || (!m.title && !m.start)) return { verdict: 'ignore', reason: 'Not an invite' };
  if (!sign) return { verdict: 'ignore', reason: "Doesn't look like an invite" };
  if (m.noDate) return { verdict: 'unsure', reason: 'No date given' };
  if (m.status !== 'ok') return { verdict: 'unsure', reason: m.reason || 'Some details are missing' };
  if (m.allDay || !m.start) return { verdict: 'unsure', reason: 'No time given' };
  if (m.dateKind === 'weekday') return { verdict: 'unsure', reason: 'Gives a weekday, not a date: which week?' };
  if (!m.title || GENERIC_TITLE_RE.test(m.title.trim())) return { verdict: 'unsure', reason: 'No clear title' };
  if ((m.warnings || []).some((w) => /match|is a /i.test(w))) return { verdict: 'unsure', reason: "The date and weekday don't match" };
  return { verdict: 'sure', reason: 'Date, time and title are clear' };
}

// ---------- one run ----------
let running = null;
const myIds = () => (store.get().groups.find((g) => g.id === store.MY_IDS) || { members: [] }).members;

const mimeOf = (n) => (/\.pdf$/i.test(n) ? 'application/pdf' : /\.docx$/i.test(n) ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : /\.txt$/i.test(n) ? 'text/plain' : 'application/octet-stream');

async function messagesToJobs(msgs) {
  const items = [];
  for (const msg of msgs) {
    const ts = Math.floor(Date.parse(msg.at) / 1000);
    if (msg.doc) {
      if (msg.doc.downloaded) {
        const r = await extractText({ data: fs.readFileSync(msg.doc.path).toString('base64'), filename: msg.doc.name, mimetype: mimeOf(msg.doc.name) });
        items.push({ id: msg.key + ':doc', ts, kind: 'document', name: msg.doc.name, text: r.text, error: r.error, msg });
      } else {
        items.push({ id: msg.key + ':doc', ts, kind: 'document', name: msg.doc.name, text: '', error: 'not downloaded in WhatsApp yet', msg });
      }
    }
    // short replies ("Ok noted", "Thanks sir", "👍") are never part of an invite
    if (msg.text && msg.text.trim() && !ACK_RE.test(msg.text.trim())) splitNumbered(msg.text).forEach((t, i) => items.push({ id: `${msg.key}:${i}`, ts, kind: 'text', text: t, msg }));
  }
  return planJobs(items, { gapMinutes: BURST_MIN }).map((j) => ({ ...j, msgs: [...new Set(j.ids.map((id) => items.find((x) => x.id === id).msg))] }));
}

// the same meeting (title, date and time) already sent and still on calendars
function sameActive(m) {
  try {
    const { ev } = buildInvite(m, ['check@example.invalid']);
    return sentlog.findSameActive({ title: ev.title, start: ev.start.toISOString(), end: ev.end.toISOString() });
  } catch { return null; }
}

async function handle(job, chat, ctx) {
  const first = job.msgs[0];
  const ref = new Date(job.msgs[job.msgs.length - 1].at);
  const p = parse(job.parseText, { ref, receivedSetByUser: true, allowAllDay: job.allowAllDay });
  const m = meetingFromParse(p, job);
  if (m.cancel) m.cancelOf = (m.title && sentlog.findForCancel(m.title)) || sentlog.findForCancel(job.parseText) || null;
  const hasDoc = job.msgs.some((x) => x.doc);
  const docs = job.msgs.filter((x) => x.doc).map((x) => x.doc.name);
  const text = job.msgs.map((x) => x.text).filter(Boolean).join('\n\n');
  const c = classify(m, text || job.parseText, hasDoc);
  const info = { chat: chat.name, jid: chat.jid, chatType: chat.type, sender: [...new Set(job.msgs.map((x) => x.sender))].join(', '),
    receivedAt: first.at, original: job.originalText, docs, key: job.msgs.map((x) => x.key).join('|') };
  const fields = { title: m.title || '', date: m.date || '', start: m.start || '', end: m.end || '', allDay: Boolean(m.allDay), venue: m.venue || '',
    link: m.link || '', participants: m.participants || '', description: m.description || '', endAuto: !m.endGiven, dateKind: m.dateKind };
  if (c.verdict === 'ignore') { ctx.ignored++; return; }

  // the same meeting already on calendars (a forward, a repeat): nothing to do
  if (!m.cancel && m.status === 'ok' && m.start) {
    const same = sameActive(m);
    if (same) { ctx.skipped++; note('skipped', { title: m.title, when: same.when, chat: chat.name, sender: info.sender, detail: 'Already in your calendar' }); return; }
  }

  const trial = inTrial(ctx.state);
  const from = store.get().settings.sendFrom;
  let reason = c.reason;
  let verdict = c.verdict;
  if (verdict === 'sure' && trial) { verdict = 'unsure'; reason = `Trial period (first ${ctx.state.trialDays} days): ready to send, waiting for your OK`; }
  if (verdict === 'sure' && !from) { verdict = 'unsure'; reason = 'Choose an account in "Send from" first'; }
  if (verdict === 'sure' && !m.cancel && !myIds().length) { verdict = 'unsure'; reason = 'Add your email IDs to "My IDs" first'; }

  if (verdict === 'unsure') {
    addPending({ ...info, kind: m.cancel ? 'cancel' : 'invite', reason, trial: trial && c.verdict === 'sure', meeting: fields, cancelOf: m.cancelOf || null });
    ctx.waiting++;
    note('waiting', { title: m.cancel ? (m.cancelOf ? m.cancelOf.title : m.title) : m.title, chat: chat.name, sender: info.sender, detail: reason });
    return;
  }
  try {
    if (m.cancel) {
      const r = await cancelMeeting({ uid: m.cancelOf.uid, from });
      ctx.done++;
      note('cancelled', { title: r.title, when: r.when, chat: chat.name, sender: info.sender, detail: r.message });
      return;
    }
    const earlier = earlierFor(m);
    const r = await sendMeeting({ meeting: fields, to: myIds(), from, pasted: job.originalText, fileNames: docs, updateChoice: earlier ? 'update' : 'new' });
    if (r.duplicate) { ctx.skipped++; note('skipped', { title: m.title, chat: chat.name, sender: info.sender, detail: 'The same message was sent before' }); return; }
    if (!r.sent) throw new Error(r.message || 'Not sent');
    ctx.done++;
    note(r.updated ? 'updated' : 'sent', { title: m.title, when: r.when, chat: chat.name, sender: info.sender, detail: r.message });
  } catch (e) {
    addPending({ ...info, kind: m.cancel ? 'cancel' : 'invite', reason: `Couldn't send on its own: ${e.message}`, meeting: fields, cancelOf: m.cancelOf || null });
    ctx.waiting++;
    note('error', { title: m.title, chat: chat.name, sender: info.sender, detail: e.message });
  }
}

async function run({ now = new Date(), why = 'scheduled' } = {}) {
  if (running) return running;
  running = (async () => {
    const s = state();
    const ctx = { state: s, done: 0, waiting: 0, skipped: 0, ignored: 0 };
    try {
      if (watch.isEmpty()) throw new Error('No chats are being watched. Choose them in "Who\'s watched".');
      // only the watched list (chats you approved) is read; suggestions are only noted
      const list = await watch.resolve(whatsapp());
      const changes = watch.remember(list);
      if (changes.newSuggestions.length) note('suggested', { title: `${changes.newSuggestions.length} new suggestion${changes.newSuggestions.length === 1 ? '' : 's'} to watch`, detail: changes.newSuggestions.slice(0, 8).map((x) => x.name).join(' · ') + (changes.newSuggestions.length > 8 ? ' …' : '') + '. Not watched until you add them in Who\'s watched → Suggested.' });
      const chats = list.read.map((c) => ({ ...c, addedAt: changes.firstSeen[c.jid] }));
      const startOf = (w) => s.seen[w.jid] || [s.startedAt, w.addedAt].filter(Boolean).sort().pop() || now.toISOString();
      const since = new Date(chats.map(startOf).sort()[0] || now.toISOString());
      const all = chats.length ? await whatsapp().messages(chats.map((w) => w.jid), since) : [];
      const cutoff = now.getTime() - SETTLE_MIN * 60000;
      for (const w of chats) {
        let msgs = all.filter((x) => x.jid === w.jid && Date.parse(x.at) > Date.parse(startOf(w)));
        // hold back anything newer than 5 minutes, and the rest of its burst with it
        const young = msgs.filter((x) => Date.parse(x.at) > cutoff);
        if (young.length) { const t = Date.parse(young[0].at) - BURST_MIN * 60000; msgs = msgs.filter((x) => Date.parse(x.at) <= Math.min(cutoff, t)); }
        if (!msgs.length) continue;
        for (const job of await messagesToJobs(msgs)) await handle(job, w, ctx);
        s.seen[w.jid] = msgs[msgs.length - 1].at;
      }
      s.lastError = null;
    } catch (e) {
      s.lastError = e.message;
      note('error', { title: '', detail: e.message });
    }
    s.lastRun = now.toISOString();
    s.lastResult = { why, done: ctx.done, waiting: ctx.waiting, skipped: ctx.skipped, ignored: ctx.ignored, error: s.lastError };
    saveState(s);
    store.log(`Automatic run (${why}): ${ctx.done} done, ${ctx.waiting} waiting, ${ctx.skipped} skipped${s.lastError ? ', error: ' + s.lastError : ''}`);
    return s.lastResult;
  })();
  try { return await running; } finally { running = null; }
}

// ---------- switching on and off, schedule ----------
function configure({ enabled, schedule } = {}) {
  const s = state();
  if (schedule) {
    if (schedule.weekday != null) s.schedule.weekday = cleanSchedule(schedule.weekday);
    if (schedule.weekend != null) s.schedule.weekend = cleanSchedule(schedule.weekend);
  }
  if (enabled != null) {
    if (enabled && !s.enabled) {
      const now = new Date().toISOString();
      if (!s.startedAt) s.startedAt = now;        // messages from now on only
      if (!s.trialStart) s.trialStart = now;      // first 3 days: everything waits for the user's OK
      s.lastRun = s.lastRun || now;               // first run at the next scheduled time
    }
    s.enabled = Boolean(enabled);
  }
  saveState(s);
  return status();
}

function status(now = new Date()) {
  const s = state();
  const trialEnds = s.trialStart ? new Date(Date.parse(s.trialStart) + s.trialDays * 864e5).toISOString() : null;
  return { enabled: s.enabled, trial: inTrial(s, now), trialEnds, lastRun: s.lastRun, lastResult: s.lastResult, lastError: s.lastError,
    nextRun: s.enabled ? (nextRun(now, s.schedule) ? nextRun(now, s.schedule).toISOString() : null) : null, schedule: s.schedule,
    watching: (watch.cached() && watch.cached().counts) ? watch.cached().counts.groups + watch.cached().counts.people : (watch.isEmpty() ? 0 : null),
    watchCounts: watch.cached() ? watch.cached().counts : null, hasRules: !watch.isEmpty(), waiting: pendingList().length, sendFrom: store.get().settings.sendFrom, myIds: myIds() };
}

// ---------- the user's decision on a waiting invite ----------
async function decide(id, { action, meeting, updateChoice } = {}) {
  const l = pendingList();
  const p = l.find((x) => x.id === id);
  if (!p) throw new Error('That item is no longer waiting');
  if (action === 'ignore') {
    savePending(l.filter((x) => x !== p));
    note('ignored', { title: p.meeting.title, chat: p.chat, sender: p.sender, detail: 'Ignored by you' });
    return { done: true };
  }
  const from = store.get().settings.sendFrom;
  if (p.kind === 'cancel') {
    if (!p.cancelOf) throw new Error('No matching invite to cancel');
    const r = await cancelMeeting({ uid: p.cancelOf.uid, from });
    savePending(pendingList().filter((x) => x.id !== id));
    note('cancelled', { title: r.title, when: r.when, chat: p.chat, sender: p.sender, detail: r.message + ' (with your OK)' });
    return { done: true, ...r };
  }
  const fields = { ...p.meeting, ...(meeting || {}) };
  const r = await sendMeeting({ meeting: fields, to: myIds(), from, pasted: p.original, fileNames: p.docs, confirmResend: true, updateChoice });
  if (!r.sent) return r; // possibleUpdate: the page asks "Is this an update?" and sends again with the answer
  savePending(pendingList().filter((x) => x.id !== id));
  note(r.updated ? 'updated' : 'sent', { title: fields.title, when: r.when, chat: p.chat, sender: p.sender, detail: r.message + ' (with your OK)' });
  return { done: true, ...r };
}

// ---------- the clock: checked every minute while Nimantran runs (a missed time runs once on wake) ----------
let timer = null;
function startScheduler() {
  if (timer) return;
  const tick = () => { if (isDue()) run({ why: 'scheduled' }).catch((e) => store.log('Automatic run failed:', e.message)); };
  timer = setInterval(tick, 60000);
  timer.unref?.();
  setTimeout(tick, 5000).unref?.();
}

module.exports = { run, status, configure, decide, classify, isDue, latestDue, nextRun, cleanSchedule, startScheduler, setWhatsApp, whatsapp,
  saveWatch, watch, pendingList, activity, DEFAULT_SCHEDULE, SETTLE_MIN };
