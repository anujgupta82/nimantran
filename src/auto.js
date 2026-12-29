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
const { parse, splitNumbered, findWhen, fmtIST } = require('./parser');
const { readUpdate, readList } = require('./update');
const feedback = require('./feedback');
const { planJobs } = require('./bundler');
const { extractText } = require('./extract');
const { meetingFromParse, earlierFor } = require('./meeting');
const { buildInvite } = require('./invite');
const { sendMeeting, cancelMeeting } = require('./actions');
const { createWhatsApp } = require('./whatsapp');

const LOOKBACK_MAX = 30;   // days a look-back can reach
const LATE_DAYS = 3;          // how far back to look for messages that reached this Mac late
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
// messages already dealt with (sent, cancelled, postponed or ignored by you), so looking back never brings them again.
// data/handled.json: { messageKey: iso }, kept 60 days. Invites sent on their own are in sentlog's sources too.
const HANDLED_DAYS = 60;
function handledMap() { return readJson('handled.json', {}); }
function markHandled(keys) {
  const all = handledMap();
  const now = new Date().toISOString();
  for (const k of [].concat(keys || []).flatMap((x) => String(x).split('|')).filter(Boolean)) all[k] = now;
  const since = Date.now() - HANDLED_DAYS * 864e5;
  for (const k of Object.keys(all)) if (Date.parse(all[k]) < since) delete all[k];
  writeJson('handled.json', all);
}
const isHandled = (key, map = handledMap()) => Boolean(map[key] || sentlog.uidForSource(key));

function addPending(p) {
  const l = pendingList();
  if (l.some((x) => x.key === p.key)) return null;
  const id = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  l.push({ id, createdAt: new Date().toISOString(), ...p });
  savePending(l);
  return id;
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
// when you decide on a waiting item, its "waiting" line in Activity records how it ended
function resolveNote(pendingId, outcome, title) {
  if (!pendingId) return;
  const l = activity();
  let changed = false;
  for (const a of l) if (a.type === 'waiting' && a.pendingId === pendingId && !a.outcome) { a.outcome = outcome; a.outcomeAt = new Date().toISOString(); if (title) a.outcomeTitle = title; changed = true; }
  if (changed) writeJson('activity.json', l.slice(-2000));
}
const OUTCOME_TYPES = ['sent', 'updated', 'ignored', 'cancelled', 'postponed'];
// how Nimantran would read a message now (for "Report a missed invite"): nothing is sent or stored
function explain(text, received = new Date()) {
  const t = String(text || '');
  const su = readUpdate(t, received) || readList(t, received);
  if (su) return { verdict: 'update', reason: `Several sessions: ${su.goAhead.length} going ahead, ${su.postponed.length} postponed, ${su.cancelled.length} cancelled`, sessions: su };
  const p = parse(t, { ref: received, receivedSetByUser: true });
  const m = meetingFromParse(p, { originalText: t, attachments: [] });
  const c = classify(m, t, false);
  const like = c.verdict === 'unsure' ? feedback.likeNotInvite(t) : null;
  return { verdict: like ? 'ignore' : c.verdict, reason: like ? 'Much like a message you marked "not an invite"' : c.reason,
    meeting: { title: m.title || '', date: m.date || '', start: m.start || '', end: m.end || '', venue: m.venue || '', link: m.link || '' } };
}
/**
 * Activity for the page: each "waiting" line says whether it is still waiting (open) or how it ended. Lines from
 * before 2.4 have no link to their item: they are matched to a later decision from the same chat and sender.
 */
function activityView() {
  const l = activity();
  const open = new Set(pendingList().map((p) => p.id));
  const used = new Set();
  return l.map((a, i) => {
    if (a.type !== 'waiting') return a;
    if (a.pendingId && open.has(a.pendingId)) return { ...a, open: true };
    if (a.outcome) return a;
    const later = l.findIndex((b, j) => j > i && !used.has(j) && OUTCOME_TYPES.includes(b.type) && /your OK|Ignored by you/.test(b.detail || '')
      && b.chat === a.chat && (b.sender === a.sender || !a.sender));
    if (later < 0) return { ...a, outcome: 'gone' };
    used.add(later);
    return { ...a, outcome: l[later].type, outcomeAt: l[later].at, outcomeTitle: l[later].title };
  }).reverse();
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
// a quick extra check once messages held back as too new are 5 minutes old (so they don't wait for the next scheduled time)
function followUpDue(now = new Date()) {
  const s = state();
  return Boolean(s.enabled && s.followUp && now.getTime() >= Date.parse(s.followUp));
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
// words that on their own say "a meeting" (not "call", "meet", "address", "board" …: too common in other messages)
const STRONG_SIGN_RE = /\b(meeting|review|discussion|session|workshop|training|presentation|interview|conference|webinar|vc|video conference|briefing|demo|consultation|inauguration|keynote|seminar|orientation)s?\b/i;
// plurals count too ("presentations", "meetings")
const INVITE_SIGN_RE = /\b(meeting|meet|review|discussion|call|session|sync|workshop|training|presentation|interview|conference|webinar|vc|briefing|demo|consultation|committee|board|inauguration|address|keynote|seminar|orientation|invitation|invite|agenda)s?\b/i;
const DETAILS_SIGN_RE = /\b(meeting id|passcode|join|teams\.microsoft|meet\.google|zoom\.us|webex|venue|room|hall|bhawan|bhavan|o\/o)\b/i;
const DEADLINE_RE = /\b(due|deadline|submit|submission|last date|send (?:it|the|your)|share (?:it|the|your)|by eod)\b/i;
// "starts in 10 mins", "join now": a nudge for a meeting about to start. ("Reminder: … today at 4 pm" is read as an invite;
// if it's already in your calendar it is skipped as such.)
const REMINDER_RE = /\b(starts? in|starting (?:in|now)|in \d+\s*(?:min|mins|minutes)|join now)\b/i;
const CLEAR_CANCEL_RE = /(^\s*cancel+ed\s*[:\-–])|\b(stands? cancel+ed|has been cancel+ed|have been cancel+ed|is cancel+ed|stand cancel+ed|is called off|has been called off)\b/im;
// short replies that are never part of an invite ("Yes mam", "Noted with thanks 🙏🏻", "Ok sir ji")
const ACK_RE = /^(?:(?:ok(?:ay)?|okk+|kk?|noted|thanks?|thank you|thanku|thnx|ty|sure|yes|yeah|yep|ya|haan|han|no|nope|done|received|will do|will attend|i will attend|attending|will join|i will join|joining|fine|great|good|right|alright|got it|with thanks|sir|sirji|ma'?a?m|madam|mam|ji|please|pls|plz|noted with thanks|acknowledged|\p{Extended_Pictographic}|\p{Emoji_Modifier}|\u200d|\ufe0f|[.!,\s])+)$/iu;
const GENERIC_TITLE_RE = /^(meeting|untitled meeting|call|discussion|review|sync|vc)?$/i;

/**
 * m: meeting fields (meetingFromParse); text: the messages as received; hasDoc: an invitation file came with it
 * Returns { verdict: 'sure' | 'unsure' | 'ignore', reason }
 */
function classify(m, text, hasDoc) {
  const c = classifyRaw(m, text, hasDoc);
  // safety net: a message with meeting words and a time is never dropped silently; it waits for the user's OK
  const t = String(text || '');
  if (c.verdict === 'ignore' && !['Empty', 'A reminder', 'Cancels a meeting not sent from here'].includes(c.reason) && !ACK_RE.test(t.trim())) {
    const w = findWhen(t, new Date());
    const link = Boolean(m.link) || /teams\.microsoft|meet\.google|zoom\.us|webex|meeting id|passcode/i.test(t);
    const question = /\?\s*$/.test(t.trim());
    // judged sentence by sentence, so a date in one sentence and "call the helpdesk" in another don't add up to a meeting:
    // a meeting word with a time; a real meeting word with a date; a meeting link; or (not a question) a date and a time
    const near = t.split(/(?<=[.!?])\s+|\n+/).some((x) => {
      const xw = findWhen(x, new Date());
      return (INVITE_SIGN_RE.test(x) && xw.start) || (STRONG_SIGN_RE.test(x) && xw.date) || (!/\?\s*$/.test(x.trim()) && xw.start && xw.date && !DEADLINE_RE.test(x));
    });
    if (near || link) {
      return { verdict: 'unsure', reason: `${link && !w.date ? 'A meeting link without a date' : 'Mentions a meeting'}, but isn't clear (${c.reason.toLowerCase()}): please check` };
    }
  }
  return c;
}
function classifyRaw(m, text, hasDoc) {
  const t = String(text || '').trim();
  const sign = hasDoc || INVITE_SIGN_RE.test(t) || DETAILS_SIGN_RE.test(t) || Boolean(m.link || m.venue);
  if (!t && !hasDoc) return { verdict: 'ignore', reason: 'Empty' };
  if (/\?\s*$/.test(t) && !hasDoc) return { verdict: 'ignore', reason: 'A question' };
  if (REMINDER_RE.test(t)) return { verdict: 'ignore', reason: 'A reminder' };
  if (DEADLINE_RE.test(t) && !(m.link || /meeting id|passcode/i.test(t)) && !sign) return { verdict: 'ignore', reason: 'A deadline, not a meeting' };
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
  if ((m.warnings || []).some((w) => /no am or pm/i.test(w))) return { verdict: 'unsure', reason: 'The time has no am or pm: please check it' };
  return { verdict: 'sure', reason: 'Date, time and title are clear' };
}

// ---------- schedule updates: several sessions in one message (postponed / cancelled / going ahead) ----------
// a sent invite for this session: its name in the title, on that date
function findSession(it, date) {
  const key = sentlog.titleKey(String(it.name || '').replace(/^\s*m\/s\.?\s*/i, ''));
  if (!key) return null;
  return sentlog.cancellable().find((r) => (!date || fmtIST(new Date(r.start)).iso.slice(0, 10) === date) && ` ${sentlog.titleKey(r.title)} `.includes(` ${key} `)) || null;
}
const plusHour = (hm) => { const [h, m] = hm.split(':').map(Number); const x = Math.min(h * 60 + m + 60, 23 * 60 + 59); return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };

async function handleUpdate(su, job, chat, ctx) {
  const first = job.msgs[0];
  const baseKey = job.msgs.map((x) => x.key).join('|');
  const sender = [...new Set(job.msgs.map((x) => x.sender))].join(', ');
  const original = job.originalText;
  const label = su.kind + (su.subject ? ' – ' + su.subject : '');
  // postponed / cancelled sessions: those already in your calendar wait for your OK (mark postponed / cancel).
  // A postponed session with a new date or time becomes a TENTATIVE invite there (moving the one sent before, if any).
  const notInCalendar = [];
  const moved = [];
  for (const [list, intent] of [[su.postponed, 'postpone'], [su.cancelled, 'cancel']]) {
    for (const it of list) {
      const key = `${baseKey}#${intent}:${sentlog.titleKey(it.name)}`;
      if (isHandled(key, ctx.handled || undefined)) { ctx.already++; continue; }
      if (intent === 'postpone' && (it.newDate || it.newStart)) { moved.push(it); continue; }
      const row = findSession(it, su.date);
      if (!row) { notInCalendar.push(`${it.name}${it.start ? ' (' + it.start + ')' : ''}`); continue; }
      replyPending({ msg: { ...first, key, text: original }, chat, row, guessed: true, intent, quoted: null, ctx });
    }
  }
  if (notInCalendar.length && !ctx.lookback) {
    const what = su.postponed.length && su.cancelled.length ? 'Postponed or cancelled' : su.cancelled.length ? 'Cancelled' : 'Postponed';
    note('skipped', { title: label, chat: chat.name, sender, detail: `${what}, not in your calendar so nothing to change: ${notInCalendar.join(', ')}` });
  }
  // sessions going ahead: invites (or nothing, if already in your calendar at that time); postponed sessions with a new
  // date or time: tentative invites there
  const trial = inTrial(ctx.state);
  const from = store.get().settings.sendFrom;
  const mins = (hm) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };
  const hm = (x) => `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;
  const sessions = [
    ...su.goAhead.map((it, i) => ({ it, key: `${baseKey}#go:${i}`, tentative: Boolean(it.tentative), oldDate: su.oldDate,
      fields: { title: it.title, date: su.date || '', start: it.start || '', end: it.end || (it.start ? plusHour(it.start) : ''), allDay: false,
        venue: it.venue || '', link: '', participants: '', description: it.note || '', endAuto: !it.endGiven, dateKind: su.dateKind, tentative: Boolean(it.tentative) } })),
    ...moved.map((it) => {
      // the new date and/or time; what isn't given stays as it was (and the meeting keeps its length)
      const len = it.start && it.end ? mins(it.end) - mins(it.start) : 60;
      const start = it.newStart || it.start || '';
      const end = it.newEnd || (start ? hm(Math.min(mins(start) + (len > 0 ? len : 60), 23 * 60 + 59)) : '');
      return { it: { ...it, name: it.name }, key: `${baseKey}#moved:${sentlog.titleKey(it.name)}`, tentative: true, oldDate: su.date,
        fields: { title: it.title, date: it.newDate || su.date || '', start, end, allDay: false, venue: '', link: '', participants: '',
          description: `Postponed${it.start ? ` from ${it.start}` : ''}${su.date && it.newDate && it.newDate !== su.date ? ` on ${su.date.split('-').reverse().join('-')}` : ''}: the new ${it.newDate && it.newStart ? 'date and time' : it.newDate ? 'date' : 'time'} is tentative.`,
          endAuto: !it.newEndGiven, dateKind: it.newDate ? (it.newDateKind || 'written') : su.dateKind, tentative: true } };
    }),
  ];
  for (const { it, key, fields, tentative, oldDate } of sessions) {
    if (isHandled(key, ctx.handled || undefined)) { ctx.already++; continue; }
    if (ctx.lookback && !ctx.lookback.includePast && isOver(fields)) { ctx.past++; continue; }
    // an invite already sent for this session: on its old date (moved) or on the date it now has
    const row = (oldDate ? findSession(it, oldDate) : null) || findSession(it, fields.date) || (!oldDate && tentative ? findSession(it, su.date) : null);
    if (row && !fields.venue) { const d = sentlog.details(row.uid) || {}; fields.venue = d.venue || ''; fields.link = fields.link || d.link || ''; }
    if (row && row.start === new Date(`${fields.date}T${fields.start}:00+05:30`).toISOString()) {
      ctx.skipped++;
      if (!ctx.lookback) note('skipped', { title: row.title, when: row.when, chat: chat.name, sender, detail: 'Going ahead as in your calendar: nothing to change' });
      continue;
    }
    let verdict = fields.date && fields.start && fields.dateKind !== 'weekday' ? 'sure' : 'unsure';
    let reason = !fields.date ? 'No date given' : !fields.start ? 'No time given' : fields.dateKind === 'weekday' ? 'Gives a weekday, not a date: which week?'
      : tentative ? 'Postponed to a new date or time: a tentative invite, ready to send' : 'From a schedule update: ready to send';
    if (verdict === 'sure' && ctx.lookback) { verdict = 'unsure'; reason = `Found by looking back ${ctx.lookback.days} day${ctx.lookback.days === 1 ? '' : 's'}: ready to send, waiting for your OK`; }
    if (verdict === 'sure' && trial) { verdict = 'unsure'; reason = `Trial period (first ${ctx.state.trialDays} days): ready to send, waiting for your OK`; }
    if (verdict === 'sure' && !from) { verdict = 'unsure'; reason = 'Choose an account in "Send from" first'; }
    if (verdict === 'sure' && !myIds().length) { verdict = 'unsure'; reason = 'Add your email IDs to "My IDs" first'; }
    if (row && verdict === 'unsure') reason += ` (moves "${row.title}" from ${row.when})`;
    const info = { chat: chat.name, jid: chat.jid, chatType: chat.type, sender, receivedAt: first.at, original, docs: [], key };
    if (verdict === 'unsure') {
      const pendingId = addPending({ ...info, kind: 'invite', reason, trial: trial && !ctx.lookback, meeting: fields, cancelOf: null, lookback: Boolean(ctx.lookback), updateOf: row ? row.uid : null });
      if (!pendingId) { ctx.already++; continue; }
      ctx.waiting++;
      note('waiting', { title: fields.title, chat: chat.name, sender, detail: reason, pendingId });
      continue;
    }
    try {
      const r = await sendMeeting({ meeting: fields, to: myIds(), from, pasted: `${original}\n#${key}`, confirmResend: true, ...(row ? { updateOf: row.uid } : { updateChoice: 'new' }) });
      if (!r.sent) throw new Error(r.message || 'Not sent');
      sentlog.linkSources([key, first.key], r.uid);
      ctx.done++;
      note(r.updated ? 'updated' : 'sent', { title: fields.title, when: r.when, chat: chat.name, sender, detail: r.message });
    } catch (e) {
      const pendingId = addPending({ ...info, kind: 'invite', reason: `Couldn't send on its own: ${e.message}`, meeting: fields, cancelOf: null });
      ctx.waiting++;
      note('error', { title: fields.title, chat: chat.name, sender, detail: e.message });
      if (pendingId) note('waiting', { title: fields.title, chat: chat.name, sender, detail: `Couldn't send on its own: ${e.message}`, pendingId });
    }
  }
}

// a meeting whose end has passed (IST); no date: not over
function isOver(f, now = Date.now()) {
  if (!f.date) return false;
  return Date.parse(`${f.date}T${f.allDay || !f.end ? '23:59' : f.end}:00+05:30`) < now;
}

// ---------- replies to an invite: new time, postponed, cancelled (always wait for the user's OK) ----------
const MOVE_RE = /\b(mov(?:e|ed|ing)|shift(?:ed|ing)?|postpone[ds]?|prepone[ds]?|re-?schedul\w*|chang(?:e|ed)|instead|now (?:at|on)|new (?:date|time)|revised|will be held|to be held|will now be|deferred)\b/i;
const POSTPONE_RE = /\b(postpone[ds]?|deferred|defer|re-?schedul\w*|later|another (?:day|time|date)|some other (?:day|time|date)|next week|tbd|to be (?:decided|confirmed|announced|intimated)|on hold|not today|new (?:date|time) (?:will|shall) be)\b/i;
// outside a reply, only clear wording counts ("postponed", "deferred", "this meeting … later")
const STRICT_POSTPONE_RE = /\b(postpone[ds]?|deferred|re-?schedul\w*|on hold)\b|\b(?:this|the|today'?s|tomorrow'?s) (?:meeting|review|discussion|call|session|vc)\b[^.\n]{0,60}\blater\b/i;
const MEETING_REF_RE = /\b(meeting|review|discussion|call|session|vc|briefing|presentation|workshop)\b/i;
const REPLY_CANCEL_RE = /\b(cancel+ed|cancel+ation|called off|(?:will|would|shall) not (?:be )?(?:held|happen|take place)|won'?t (?:be held|happen|take place)|not happening)\b/i;
const INTENT_LABEL = { update: 'new date or time', postpone: 'postponed, no new time given', cancel: 'cancelled' };

/** What a reply says about the meeting: 'update' | 'postpone' | 'cancel' | null (nothing about it) */
function replyIntent(text, received, strict = false) {
  const t = String(text || '');
  const postpone = (strict ? STRICT_POSTPONE_RE : POSTPONE_RE).test(t);
  if ((MOVE_RE.test(t) || postpone) && newWhenText(t)) return 'update';
  if (postpone) return 'postpone';
  if (!strict && REPLY_CANCEL_RE.test(t)) return 'cancel';
  return null;
}

// the part of a message that gives the NEW date or time: after "moved / postponed / shifted…" ("Tomorrow's meeting is
// postponed" names the old day, not a new one); "5 pm instead" has it before the word. Null when there is none.
function newWhenText(t) {
  const m = MOVE_RE.exec(t) || POSTPONE_RE.exec(t);
  const after = m ? t.slice(m.index) : t;
  const has = (x) => { const w = findWhen(x, new Date()); return Boolean(w.start || w.date); };
  if (has(after)) return after;
  if (/\binstead\b/i.test(t) && has(t)) return t;
  return null;
}

// the meeting as now on calendars (the latest details sent), in page fields
function currentOf(row) {
  const d = sentlog.details(row.uid) || {};
  const s = fmtIST(new Date(row.start)), e = fmtIST(new Date(row.end));
  return { title: String(d.title || row.title).replace(/^\s*postponed\s*[:\-–]\s*/i, ''), date: s.iso.slice(0, 10), start: d.allDay ? '' : s.time, end: d.allDay ? '' : e.time,
    allDay: Boolean(d.allDay), venue: d.venue || '', link: d.link || '', participants: d.participants || '', description: d.description || '' };
}
// the meeting with the reply's new date and/or time (the length stays the same unless an end time is given)
function movedTo(cur, text, received) {
  const w = findWhen(newWhenText(text) || text, received);
  const m = { ...cur, date: w.date || cur.date };
  if (w.start) {
    const mins = (hm) => { const [h, mi] = hm.split(':').map(Number); return h * 60 + mi; };
    const len = cur.start && cur.end ? Math.max(15, mins(cur.end) - mins(cur.start)) : 60;
    const end = w.endGiven ? w.end : (() => { const x = Math.min(mins(w.start) + len, 23 * 60 + 59); return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; })();
    Object.assign(m, { start: w.start, end, allDay: false });
  }
  return { meeting: m, weekdayOnly: w.dateKind === 'weekday' };
}
// the invite a reply is about: one sent from the quoted message, one still waiting, or (sent by hand / before 2.2) one
// whose title is in the quoted message
function findTarget(rt) {
  const uid = sentlog.uidForSource(rt.key);
  const row = uid && sentlog.active(uid);
  if (row) return { type: 'sent', row };
  const p = pendingList().find((x) => String(x.key || '').split('|').includes(rt.key));
  if (p) return { type: 'pending', p };
  const quoted = rt.text || rt.docName || '';
  if (!quoted.trim()) return null;
  const qp = parse(quoted, { ref: new Date(rt.at), receivedSetByUser: true });
  const guess = (qp && qp.title && sentlog.findForCancel(qp.title)) || sentlog.findForCancel(quoted);
  return guess ? { type: 'sent', row: guess, guessed: true } : null;
}
const choicesNow = () => sentlog.cancellable().slice(0, 40).map((x) => ({ uid: x.uid, title: x.title, when: x.when }));

/** A reply (or a message clearly about postponing a meeting) goes to "Needs your OK" with what to do. */
function replyPending({ msg, chat, row, guessed, intent, quoted, ctx }) {
  if (pendingList().some((x) => x.key === msg.key)) { ctx.already = (ctx.already || 0) + 1; return; }
  const cur = row ? currentOf(row) : null;
  let meeting = cur || { title: '', date: '', start: '', end: '' };
  let reason;
  const about = row ? `"${String(row.title).replace(/^\s*postponed\s*[:\-–]\s*/i, '')}" (${row.when})` : 'a meeting';
  const lead = quoted ? 'Reply to' : 'About';
  if (intent === 'update' && cur) {
    const mv = movedTo(cur, msg.text, new Date(msg.at));
    meeting = mv.meeting;
    reason = `${lead} ${about}: new date or time. Check it, then send the update.${mv.weekdayOnly ? ' The message gives a weekday, not a date: check the date.' : ''}`;
  } else if (intent === 'postpone') reason = `${lead} ${about}: postponed, no new time given.`;
  else if (intent === 'cancel') reason = `${lead} ${about}: cancelled.`;
  else reason = `${lead} ${about}: new date or time.`;
  if (!row) reason = intent === 'postpone' ? 'Says a meeting is postponed. Which one? Pick it below.' : reason + ' Pick the meeting below.';
  else if (guessed) reason += ' (Matched by title: check it is the right meeting.)';
  const pendingId = addPending({ chat: chat.name, jid: chat.jid, chatType: chat.type, sender: msg.sender, receivedAt: msg.at, original: msg.text, docs: [], key: msg.key,
    kind: 'reply', intent, reason, meeting, quoted: quoted || null, target: row ? { uid: row.uid, title: row.title, when: row.when, guessed: Boolean(guessed) } : null, choices: choicesNow() });
  ctx.waiting++;
  note('waiting', { title: row ? row.title : (meeting.title || 'A meeting'), when: row ? row.when : '', chat: chat.name, sender: msg.sender, detail: reason, pendingId });
}

/** A reply to an earlier message. True when it was dealt with here (it is about a meeting sent or waiting). */
function handleReply(msg, chat, ctx) {
  const rt = msg.replyTo;
  const target = findTarget(rt);
  if (!target) return false;
  if (ctx.lookback && isHandled(msg.key, ctx.handled)) { ctx.already++; return true; }
  if (ctx.lookback && target.type === 'pending' && (target.p.replies || []).some((r) => r.key === msg.key)) { ctx.already++; return true; }
  if (ctx.lookback && !ctx.lookback.includePast && target.type === 'sent' && Date.parse(target.row.end) < Date.now()) { ctx.past++; return true; }
  const intent = replyIntent(msg.text, new Date(msg.at));
  if (!intent) { ctx.ignored++; return true; } // "Noted", "Will attend": nothing changes
  const quoted = { text: rt.text || rt.docName || '', sender: rt.sender, at: rt.at };
  if (target.type === 'pending') {
    // the invite itself still waits for the user's OK: show the reply on its card
    const l = pendingList();
    const x = l.find((y) => y.id === target.p.id);
    x.replies = [...(x.replies || []).filter((r) => r.key !== msg.key), { key: msg.key, sender: msg.sender, at: msg.at, text: msg.text, intent }];
    savePending(l);
    ctx.waiting++;
    note('waiting', { title: x.meeting.title, chat: chat.name, sender: msg.sender, detail: `Reply to an invite waiting for your OK: ${INTENT_LABEL[intent]}`, pendingId: x.id });
    return true;
  }
  replyPending({ msg, chat, row: target.row, guessed: target.guessed, intent, quoted, ctx });
  return true;
}

// ---------- one run ----------
let running = null;
const myIds = () => (store.get().groups.find((g) => g.id === store.MY_IDS) || { members: [] }).members;

const mimeOf = (n) => (/\.pdf$/i.test(n) ? 'application/pdf' : /\.docx$/i.test(n) ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : /\.txt$/i.test(n) ? 'text/plain' : 'application/octet-stream');

// WhatsApp on this Mac: is the app open, and when did any chat last get a message? If nothing new has come for a long
// time, the app may be closed or logged out (WhatsApp unlinks a Mac not used for about 14 days): new invites can't arrive.
let appCheck = null;   // tests can replace: () => true | false | null
function setAppCheck(fn) { appCheck = fn; }
function appRunning() {
  if (appCheck) return appCheck();
  if (process.platform !== 'darwin') return null;
  try { require('child_process').execFileSync('pgrep', ['-x', 'WhatsApp'], { stdio: 'ignore' }); return true; } catch { return false; }
}
async function whatsappHealth(now) {
  let newest = null;
  try { const chats = await whatsapp().listChats(); newest = chats.map((c) => c.lastAt).filter(Boolean).sort().pop() || null; } catch { /* reported by the run itself */ }
  const running = appRunning();
  const quietHours = newest ? (now.getTime() - Date.parse(newest)) / 3600e3 : null;
  let warning = null;
  if (running === false) warning = 'WhatsApp is not open on this Mac. Open it (and keep it open) so new messages arrive: Nimantran can only read what WhatsApp on the Mac has received.';
  else if (quietHours != null && quietHours > 24) warning = `No new WhatsApp message has reached this Mac for ${Math.round(quietHours / 24) >= 2 ? Math.round(quietHours / 24) + ' days' : Math.round(quietHours) + ' hours'}. Is WhatsApp on the Mac still linked to your phone? Open it and check.`;
  return { running, newest, warning };
}

// a message that couldn't be read (an error): it waits for the user with the original text, and the rest carry on
function unreadable(msgs, chat, e, ctx) {
  const first = msgs[0];
  if (!first) return;
  const key = msgs.map((x) => x.key).join('|');
  const original = msgs.map((x) => x.text || (x.doc ? `[file: ${x.doc.name}]` : '')).filter(Boolean).join('\n\n');
  const pendingId = addPending({ chat: chat.name, jid: chat.jid, chatType: chat.type, sender: first.sender, receivedAt: first.at, original, docs: msgs.filter((x) => x.doc).map((x) => x.doc.name), key,
    kind: 'invite', reason: `Couldn't read this message (${e.message}). Check it in WhatsApp; fill in the details to send it.`, meeting: { title: '', date: '', start: '', end: '' } });
  if (pendingId) { ctx.waiting++; note('waiting', { title: 'A message that could not be read', chat: chat.name, sender: first.sender, detail: e.message, pendingId }); }
  store.log(`Couldn't read a message in ${chat.name}: ${e.message}`);
}

async function messagesToJobs(msgs) {
  const items = [];
  for (const msg of msgs) {
    const ts = Math.floor(Date.parse(msg.at) / 1000);
    if (msg.doc) {
      if (msg.doc.downloaded) {
        let r;
        try { r = await extractText({ data: fs.readFileSync(msg.doc.path).toString('base64'), filename: msg.doc.name, mimetype: mimeOf(msg.doc.name) }); }
        catch (e) { r = { text: '', error: e.message }; }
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
  // looking back: messages already dealt with stay dealt with
  if (ctx.lookback && job.msgs.every((x) => isHandled(x.key, ctx.handled))) { ctx.already++; return; }
  const ref = new Date(job.msgs[job.msgs.length - 1].at);
  const p = parse(job.parseText, { ref, receivedSetByUser: true, allowAllDay: job.allowAllDay });
  const m = meetingFromParse(p, job);
  if (m.cancel) m.cancelOf = (m.title && sentlog.findForCancel(m.title)) || sentlog.findForCancel(job.parseText) || null;
  const hasDoc = job.msgs.some((x) => x.doc);
  const docs = job.msgs.filter((x) => x.doc).map((x) => x.doc.name);
  const text = job.msgs.map((x) => x.text).filter(Boolean).join('\n\n');
  // one message about several sessions (some postponed, some going ahead)
  const su = !hasDoc && !m.cancel ? readUpdate(text, ref) || readList(text, ref) : null;
  if (su) return handleUpdate(su, job, chat, ctx);
  // not a reply, but clearly about postponing or moving a meeting: wait for the user's OK, with the meeting to pick
  const strictIntent = !hasDoc && !m.cancel && job.msgs.length === 1 && MEETING_REF_RE.test(text) ? replyIntent(text, ref, true) : null;
  if (strictIntent) {
    const guess = (m.title && sentlog.findForCancel(m.title)) || sentlog.findForCancel(text);
    if (strictIntent === 'postpone' || guess) { replyPending({ msg: first, chat, row: guess, guessed: Boolean(guess), intent: strictIntent, quoted: null, ctx }); return; }
  }
  // a PDF / Word file that isn't on this Mac yet (or couldn't be opened), with nothing else to go on: it waits, and is read
  // again at the next checks once WhatsApp has downloaded it
  const missingDocs = job.msgs.filter((x) => x.doc && !x.doc.downloaded);
  if (hasDoc && missingDocs.length && !(m.status === 'ok' && m.title)) {
    for (const x of missingDocs) ctx.state.docRetry[x.key] = { at: x.at };
    const key = job.msgs.map((x) => x.key).join('|');
    const pendingId = addPending({ chat: chat.name, jid: chat.jid, chatType: chat.type, sender: first.sender, receivedAt: first.at, original: job.originalText || missingDocs.map((x) => x.doc.name).join(', '),
      docs, key, kind: 'invite', notDownloaded: true, meeting: { title: m.title || '', date: m.date || '', start: m.start || '', end: m.end || '', venue: m.venue || '', link: m.link || '' },
      reason: `${missingDocs.map((x) => x.doc.name).join(', ')} isn't downloaded on this Mac yet. Open the chat in WhatsApp on the Mac so it downloads: Nimantran reads it at the next check. Or fill in the details and send.` });
    if (pendingId) { ctx.waiting++; note('waiting', { title: missingDocs[0].doc.name, chat: chat.name, sender: first.sender, detail: 'File not downloaded on this Mac yet', pendingId }); }
    else ctx.already++;
    return;
  }
  const c = classify(m, text || job.parseText, hasDoc);
  const info = { chat: chat.name, jid: chat.jid, chatType: chat.type, sender: [...new Set(job.msgs.map((x) => x.sender))].join(', '),
    receivedAt: first.at, original: job.originalText, docs, key: job.msgs.map((x) => x.key).join('|') };
  const fields = { title: m.title || '', date: m.date || '', start: m.start || '', end: m.end || '', allDay: Boolean(m.allDay), venue: m.venue || '',
    link: m.link || '', participants: m.participants || '', description: m.description || '', endAuto: !m.endGiven, dateKind: m.dateKind };
  if (c.verdict === 'ignore') { ctx.ignored++; return; }
  if (ctx.lookback && !ctx.lookback.includePast && isOver(fields)) { ctx.past++; return; }

  // the same meeting already on calendars (a forward, a repeat): nothing to do
  if (!m.cancel && m.status === 'ok' && m.start) {
    const same = sameActive(m);
    if (same && ctx.lookback) { ctx.skipped++; return; }      // looking back: counted, not listed one by one
    if (same) { ctx.skipped++; note('skipped', { title: m.title, when: same.when, chat: chat.name, sender: info.sender, detail: 'Already in your calendar' }); return; }
  }

  // the same title as an invite already sent: same day → this moves it; the earlier one already over → a new meeting
  // (a weekly meeting); another day while the earlier one is still to come → ask (moved there, or a second meeting?)
  let earlier = !m.cancel && m.status === 'ok' ? earlierFor(m) : null;
  if (earlier && Date.parse(earlier.end) < (ctx.now || Date.now())) earlier = null;
  const sameDay = earlier && fmtIST(new Date(earlier.start)).iso.slice(0, 10) === m.date;
  const saysMoved = MOVE_RE.test(text) || m.status === 'change';
  const askMoved = Boolean(earlier && !sameDay && !saysMoved);
  if (askMoved) earlier = null;
  const trial = inTrial(ctx.state);
  const from = store.get().settings.sendFrom;
  let reason = c.reason;
  let verdict = c.verdict;
  if (verdict === 'sure' && askMoved) { verdict = 'unsure'; reason = 'Same title as a meeting already in your calendar on another day: moved there, or a second meeting? Send asks you.'; }
  if (verdict === 'sure' && ctx.lookback) { verdict = 'unsure'; reason = `Found by looking back ${ctx.lookback.days} day${ctx.lookback.days === 1 ? '' : 's'}: ready to send, waiting for your OK`; }
  if (verdict === 'sure' && trial) { verdict = 'unsure'; reason = `Trial period (first ${ctx.state.trialDays} days): ready to send, waiting for your OK`; }
  if (verdict === 'sure' && !from) { verdict = 'unsure'; reason = 'Choose an account in "Send from" first'; }
  if (verdict === 'sure' && !m.cancel && !myIds().length) { verdict = 'unsure'; reason = 'Add your email IDs to "My IDs" first'; }

  // much like a message you marked "not an invite": don't ask again (a clear invite would still have gone out)
  const like = verdict === 'unsure' && c.verdict !== 'sure' ? feedback.likeNotInvite(text || job.parseText) : null;
  if (like) {
    ctx.ignored++;
    if (!ctx.lookback) note('skipped', { title: String(text || '').split('\n').find((l) => l.trim()) || 'A message', chat: chat.name, sender: info.sender,
      detail: `Not asked: much like a message you marked "not an invite" on ${new Date(like.at).toLocaleDateString('en-GB').replace(/\//g, '-')}${like.reason ? ` (${like.reason})` : ''}` });
    return;
  }
  if (verdict === 'unsure') {
    const pendingId = addPending({ ...info, kind: m.cancel ? 'cancel' : 'invite', reason, trial: trial && c.verdict === 'sure', meeting: fields, cancelOf: m.cancelOf || null, lookback: Boolean(ctx.lookback) });
    if (!pendingId) { ctx.already++; return; }
    ctx.waiting++;
    note('waiting', { title: m.cancel ? (m.cancelOf ? m.cancelOf.title : m.title) : m.title, chat: chat.name, sender: info.sender, detail: reason, pendingId });
    return;
  }
  try {
    if (m.cancel) {
      const r = await cancelMeeting({ uid: m.cancelOf.uid, from });
      markHandled(info.key);
      ctx.done++;
      note('cancelled', { title: r.title, when: r.when, chat: chat.name, sender: info.sender, detail: r.message });
      return;
    }
    const r = await sendMeeting({ meeting: fields, to: myIds(), from, pasted: job.originalText, fileNames: docs, updateChoice: earlier ? 'update' : 'new', confirmResend: true });
    if (r.duplicate) { ctx.skipped++; note('skipped', { title: m.title, chat: chat.name, sender: info.sender, detail: 'The same message was sent before' }); return; }
    if (!r.sent) throw new Error(r.message || 'Not sent');
    sentlog.linkSources(info.key, r.uid);
    ctx.done++;
    note(r.updated ? 'updated' : 'sent', { title: m.title, when: r.when, chat: chat.name, sender: info.sender, detail: r.message });
  } catch (e) {
    const pendingId = addPending({ ...info, kind: m.cancel ? 'cancel' : 'invite', reason: `Couldn't send on its own: ${e.message}`, meeting: fields, cancelOf: m.cancelOf || null });
    ctx.waiting++;
    note('error', { title: m.title, chat: chat.name, sender: info.sender, detail: e.message });
    if (pendingId) note('waiting', { title: m.title, chat: chat.name, sender: info.sender, detail: `Couldn't send on its own: ${e.message}`, pendingId });
  }
}

/**
 * One check of the watched chats. lookback: { days, includePast } reads the last `days` days again (1–30): everything
 * found waits for your OK; what you already dealt with, and what is already in your calendar, is left out; meetings
 * already over are left out unless includePast.
 */
async function run({ now = new Date(), why = 'scheduled', lookback = null } = {}) {
  if (running) return running;
  if (lookback) {
    const days = Math.round(Number(lookback.days));
    if (!(days >= 1 && days <= LOOKBACK_MAX)) throw new Error(`Choose between 1 and ${LOOKBACK_MAX} days.`);
    lookback = { days, includePast: Boolean(lookback.includePast) };
    why = `look back ${days} day${days === 1 ? '' : 's'}`;
  }
  running = (async () => {
    const s = state();
    const ctx = { now: now.getTime(), state: s, done: 0, waiting: 0, skipped: 0, ignored: 0, already: 0, past: 0, read: 0, held: 0, chatsWithNew: 0, followUp: 0, lookback, handled: lookback ? handledMap() : null };
    try {
      if (watch.isEmpty()) throw new Error('No chats are being watched. Choose them in "Who\'s watched".');
      // only the watched list (chats you approved) is read; suggestions are only noted
      const list = await watch.resolve(whatsapp());
      // is WhatsApp on this Mac open and still receiving? (chat list times only: no messages are read for this)
      ctx.health = await whatsappHealth(now);
      const changes = watch.remember(list);
      if (changes.newSuggestions.length) note('suggested', { title: `${changes.newSuggestions.length} new suggestion${changes.newSuggestions.length === 1 ? '' : 's'} to watch`, detail: changes.newSuggestions.slice(0, 8).map((x) => x.name).join(' · ') + (changes.newSuggestions.length > 8 ? ' …' : '') + '. Not watched until you add them in Who\'s watched → Suggested.' });
      const chats = list.read.map((c) => ({ ...c, addedAt: changes.firstSeen[c.jid] }));
      const lookFrom = lookback ? new Date(now.getTime() - lookback.days * 864e5).toISOString() : null;
      const baseOf = (w) => [s.startedAt, w.addedAt].filter(Boolean).sort().pop() || now.toISOString();
      const startOf = (w) => lookFrom || s.seen[w.jid] || baseOf(w);
      // messages are tracked by the order they reached this Mac (WhatsApp's row number), not by the time on them:
      // a message from someone whose phone was offline arrives late with an earlier time, and must still be read.
      // So read a few days back and skip the rows already dealt with.
      s.seenPk = s.seenPk || {};
      s.donePks = s.donePks || {};
      s.docRetry = s.docRetry || {};
      const windowOf = (w) => {
        if (lookFrom) return lookFrom;
        if (s.seenPk[w.jid] == null) return startOf(w);
        const back = Date.parse(s.seen[w.jid] || baseOf(w)) - LATE_DAYS * 864e5;
        return new Date(Math.max(back, Date.parse(baseOf(w)) - 864e5)).toISOString();
      };
      const retryFrom = Object.values(s.docRetry).map((r) => r.at);
      const since = new Date([...chats.map(windowOf), ...retryFrom].sort()[0] || now.toISOString());
      const all = chats.length ? await whatsapp().messages(chats.map((w) => w.jid), since) : [];
      const cutoff = now.getTime() - SETTLE_MIN * 60000;
      // a phone with its clock ahead: a message "from the future" is treated as just arrived, not held for hours
      const arrived = (x) => (Date.parse(x.at) > now.getTime() + 60000 ? now.getTime() - SETTLE_MIN * 60000 : Date.parse(x.at));
      for (const w of chats) {
        const done = new Set(s.donePks[w.jid] || []);
        const seenPk = s.seenPk[w.jid];
        // files not downloaded at an earlier check: read again once they are
        const retry = all.filter((x) => x.jid === w.jid && s.docRetry[x.key] && x.doc && x.doc.downloaded);
        let msgs = all.filter((x) => x.jid === w.jid && (lookFrom || seenPk == null
          ? Date.parse(x.at) > Date.parse(startOf(w))
          : x.pk > seenPk && !done.has(x.pk) && Date.parse(x.at) > Date.parse(baseOf(w)) - 864e5));
        for (const x of retry) if (!msgs.includes(x)) msgs.push(x);
        msgs.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.pk - b.pk);
        // hold back anything newer than 5 minutes, and the rest of its burst with it
        const young = msgs.filter((x) => arrived(x) > cutoff);
        let held = [];
        if (young.length) {
          const t = arrived(young[0]) - BURST_MIN * 60000;
          const kept = msgs.filter((x) => arrived(x) <= Math.min(cutoff, t));
          held = msgs.filter((x) => !kept.includes(x));
          ctx.held += held.length;
          const ready = arrived(young[young.length - 1]) + SETTLE_MIN * 60000 + 30000;
          ctx.followUp = Math.max(ctx.followUp || 0, ready);
          msgs = kept;
        }
        ctx.read += msgs.length;
        if (msgs.length) ctx.chatsWithNew++;
        if (msgs.length) {
          for (const x of msgs) if (s.docRetry[x.key] && x.doc && x.doc.downloaded) {
            // the file is here now: drop the "not downloaded" item and read it properly
            delete s.docRetry[x.key];
            savePending(pendingList().filter((p) => p.key !== x.key || p.kind !== 'invite' || !p.notDownloaded));
          }
          // replies to an invite (sent or waiting) are handled on their own; the rest as before.
          // One message that can't be read never stops the others: it waits for the user with the reason.
          const rest = msgs.filter((x) => {
            if (!(x.replyTo && x.text && x.text.trim())) return true;
            try { return !handleReply(x, w, ctx); } catch (e) { unreadable([x], w, e, ctx); return false; }
          });
          let jobs = [];
          try { jobs = rest.length ? await messagesToJobs(rest) : []; } catch (e) { unreadable(rest, w, e, ctx); jobs = []; }
          for (const job of jobs) {
            try { await handle(job, w, ctx); } catch (e) { unreadable(job.msgs, w, e, ctx); }
          }
        }
        // remember what was dealt with: every row up to the first one held back, and any later rows dealt with
        const handledPks = new Set([...done, ...msgs.map((x) => x.pk)]);
        const heldPks = held.map((x) => x.pk);
        const firstHeld = heldPks.length ? Math.min(...heldPks) : Infinity;
        let top = seenPk == null ? -1 : seenPk;
        for (const pk of [...handledPks].sort((a, b) => a - b)) { if (pk < firstHeld && (pk === top + 1 || pk > top)) top = Math.max(top, pk); }
        top = Math.max(seenPk == null ? -1 : seenPk, Math.min(top, firstHeld - 1));
        if (top >= 0) s.seenPk[w.jid] = top;
        s.donePks[w.jid] = [...handledPks].filter((pk) => pk > top).slice(-2000);
        const last = msgs.length ? msgs[msgs.length - 1].at : null;
        if (last && (!s.seen[w.jid] || Date.parse(last) > Date.parse(s.seen[w.jid]))) s.seen[w.jid] = last;
      }
      // files never downloaded: give up after 3 days (they stay in "Needs your OK")
      for (const [k, r] of Object.entries(s.docRetry)) if (Date.parse(r.at) < now.getTime() - 3 * 864e5) delete s.docRetry[k];

      s.lastError = null;
    } catch (e) {
      s.lastError = e.message;
      note('error', { title: '', detail: e.message });
    }
    if (lookback && !s.lastError) {
      const bits = [`${ctx.waiting} now waiting for your OK`, ctx.skipped && `${ctx.skipped} already in your calendar`, ctx.already && `${ctx.already} dealt with or waiting already`,
        ctx.past && `${ctx.past} already over (left out)`].filter(Boolean);
      note('lookback', { title: `Looked back ${lookback.days} day${lookback.days === 1 ? '' : 's'}`, detail: bits.join(' · ') });
    }
    s.lastRun = now.toISOString();
    // held back as too new: look again as soon as they are 5 minutes old
    s.followUp = ctx.followUp ? new Date(ctx.followUp).toISOString() : (s.followUp && Date.parse(s.followUp) > now.getTime() ? s.followUp : null);
    s.lastResult = { why, done: ctx.done, waiting: ctx.waiting, skipped: ctx.skipped, ignored: ctx.ignored, already: ctx.already, past: ctx.past,
      read: ctx.read, held: ctx.held, chats: ctx.chatsWithNew, health: ctx.health || null, followUp: s.followUp, lookback: lookback ? lookback.days : null, error: s.lastError };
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
  return { followUp: s.enabled ? s.followUp || null : null, enabled: s.enabled, trial: inTrial(s, now), trialEnds, lastRun: s.lastRun, lastResult: s.lastResult, lastError: s.lastError,
    nextRun: s.enabled ? (nextRun(now, s.schedule) ? nextRun(now, s.schedule).toISOString() : null) : null, schedule: s.schedule,
    watching: (watch.cached() && watch.cached().counts) ? watch.cached().counts.groups + watch.cached().counts.people : (watch.isEmpty() ? 0 : null),
    watchCounts: watch.cached() ? watch.cached().counts : null, hasRules: !watch.isEmpty(), waiting: pendingList().length, sendFrom: store.get().settings.sendFrom, myIds: myIds() };
}

// ---------- the user's decision on a waiting invite ----------
async function decideReply(p, { action, meeting, target }) {
  const from = store.get().settings.sendFrom;
  const uid = target || (p.target && p.target.uid);
  const row = uid && sentlog.active(uid);
  if (!row) throw new Error(uid ? 'That meeting is no longer on calendars (cancelled already?).' : 'Pick the meeting first.');
  const to = row.to.split(/\s*,\s*/).filter(Boolean);
  const done = (type, r, detail) => {
    savePending(pendingList().filter((x) => x.id !== p.id));
    sentlog.linkSources(p.key, r.uid || row.uid);
    markHandled(p.key);
    resolveNote(p.id, type, r.title || row.title);
    note(type, { title: r.title || row.title, when: r.when, chat: p.chat, sender: p.sender, detail: detail + ' (with your OK)' });
    return { done: true, ...r };
  };
  if (action === 'cancel') {
    const r = await cancelMeeting({ uid: row.uid, from });
    return done('cancelled', r, r.message);
  }
  if (action === 'postpone') {
    const r = await sendMeeting({ meeting: { ...currentOf(row), postponed: true }, to, from, pasted: p.original, confirmResend: true, updateOf: row.uid });
    if (!r.sent) throw new Error(r.message || 'Not sent');
    return done('postponed', r, r.message);
  }
  // 'send': the update with the new date or time (as checked or changed on the card)
  const fields = { ...currentOf(row), ...(p.meeting || {}), ...(meeting || {}), postponed: false };
  const r = await sendMeeting({ meeting: fields, to, from, pasted: p.original, confirmResend: true, updateOf: row.uid });
  if (!r.sent) throw new Error(r.message || 'Not sent');
  return done('updated', r, r.message);
}

async function decide(id, { action, meeting, updateChoice, target } = {}) {
  const l = pendingList();
  const p = l.find((x) => x.id === id);
  if (!p) throw new Error('That item is no longer waiting');
  if (action === 'notInvite') {
    // your feedback: this should not have been picked up. Kept on this Mac; similar messages aren't asked about again.
    const { reason = '', note: fbNote = '', suppress = true } = arguments[1] || {};
    savePending(l.filter((x) => x !== p));
    markHandled(p.key);
    feedback.add({ kind: 'not-invite', reason: String(reason).slice(0, 100), note: String(fbNote).slice(0, 500), text: p.original || '', chat: p.chat, sender: p.sender, why: p.reason, suppress: Boolean(suppress) });
    resolveNote(p.id, 'notinvite');
    note('ignored', { title: (p.meeting && p.meeting.title) || String(p.original || '').split('\n').find((x) => x.trim()) || '', chat: p.chat, sender: p.sender,
      detail: `Marked "not an invite" by you${reason ? ` (${reason})` : ''}${suppress ? ': messages like it won\'t be asked about again' : ''}` });
    return { done: true };
  }
  if (action === 'ignore') {
    savePending(l.filter((x) => x !== p));
    markHandled(p.key);
    resolveNote(p.id, 'ignored');
    note('ignored', { title: p.meeting.title, chat: p.chat, sender: p.sender, detail: 'Ignored by you' });
    return { done: true };
  }
  const from = store.get().settings.sendFrom;
  if (p.kind === 'reply') return decideReply(p, { action, meeting, target });
  if (p.kind === 'cancel') {
    if (!p.cancelOf) throw new Error('No matching invite to cancel');
    const r = await cancelMeeting({ uid: p.cancelOf.uid, from });
    savePending(pendingList().filter((x) => x.id !== id));
    markHandled(p.key);
    resolveNote(p.id, 'cancelled', r.title);
    note('cancelled', { title: r.title, when: r.when, chat: p.chat, sender: p.sender, detail: r.message + ' (with your OK)' });
    return { done: true, ...r };
  }
  const fields = { ...p.meeting, ...(meeting || {}) };
  const moves = p.updateOf && sentlog.active(p.updateOf) ? { updateOf: p.updateOf } : { updateChoice };
  const r = await sendMeeting({ meeting: fields, to: myIds(), from, pasted: p.original, fileNames: p.docs, confirmResend: true, ...moves });
  if (!r.sent) return r; // possibleUpdate: the page asks "Is this an update?" and sends again with the answer
  sentlog.linkSources(p.key, r.uid);
  savePending(pendingList().filter((x) => x.id !== id));
  resolveNote(p.id, r.updated ? 'updated' : 'sent', fields.title);
  note(r.updated ? 'updated' : 'sent', { title: fields.title, when: r.when, chat: p.chat, sender: p.sender, detail: r.message + ' (with your OK)' });
  return { done: true, ...r };
}

// ---------- the clock: checked every minute while Nimantran runs (a missed time runs once on wake) ----------
let timer = null;
function startScheduler() {
  if (timer) return;
  const tick = () => {
    const why = isDue() ? 'scheduled' : followUpDue() ? 'follow-up' : null;
    if (why) run({ why }).catch((e) => store.log('Automatic run failed:', e.message));
  };
  timer = setInterval(tick, 60000);
  timer.unref?.();
  setTimeout(tick, 5000).unref?.();
}

module.exports = { explain, feedback, setAppCheck, activityView, run, status, configure, decide, classify, replyIntent, findTarget, LOOKBACK_MAX, isDue, followUpDue, latestDue, nextRun, cleanSchedule, startScheduler, setWhatsApp, whatsapp,
  saveWatch, watch, pendingList, activity, DEFAULT_SCHEDULE, SETTLE_MIN };
