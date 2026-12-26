'use strict';
const crypto = require('crypto');
// The page and its API, served only to this Mac at http://localhost:3210
const path = require('path');
const express = require('express');
const store = require('./store');
const { parse, fmtIST, istToDate, splitNumbered } = require('./parser');
const { extractText } = require('./extract');
const { planJobs } = require('./bundler');
const { buildInvite } = require('./invite');
const { getSender } = require('./senders');
const sentlog = require('./sentlog');
const { mergeUpdate } = require('./merge');

function meetingFromParse(p, job) {
  const base = { original: job.originalText, files: job.attachments, received: p.received || null };
  if (p.status !== 'ok' && !p.noDate) return { ...base, status: p.status, reason: p.reason || null, cancel: Boolean(p.cancel), title: p.title || null };
  const s = fmtIST(p.start), e = fmtIST(p.end);
  return {
    ...base,
    status: p.noDate ? 'incomplete' : 'ok',
    reason: p.noDate ? p.reason : undefined,
    noDate: Boolean(p.noDate),
    title: p.title,
    date: p.noDate ? '' : s.iso.slice(0, 10),
    start: p.allDay ? '' : s.time,
    end: p.allDay ? '' : e.time,
    allDay: Boolean(p.allDay),
    endGiven: Boolean(p.endGiven),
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

// a new invite ID, for a meeting whose earlier invite was cancelled
function freshUid(title) {
  return crypto.createHash('sha1').update(`${title}|${Date.now()}|${Math.random()}`).digest('hex') + '@nimantran';
}

function cleanTo(list) {
  const out = [];
  for (const raw of list || []) {
    const e = store.norm(raw);
    if (!store.EMAIL_RE.test(e)) throw new Error(`"${raw}" is not a valid email ID`);
    if (!out.includes(e)) out.push(e);
  }
  return out;
}

function createApp() {
  const app = express();
  // Answer only requests addressed to this Mac (blocks DNS-rebinding tricks from websites)
  app.use((req, res, next) => (['localhost', '127.0.0.1'].includes(req.hostname) ? next() : res.status(403).send('Forbidden')));
  const small = express.json({ limit: '200kb' });
  app.use((req, res, next) => (req.path === '/api/read' ? next() : small(req, res, next)));
  // never let the browser keep an old copy of the page
  app.use(express.static(path.join(__dirname, 'public'), { etag: false, lastModified: false, setHeaders: (res) => res.setHeader('Cache-Control', 'no-store') }));

  const ok = (res, body = {}) => res.json({ ok: true, ...body });
  const fail = (res, e, code = 400) => res.status(code).json({ error: e.message || String(e) });
  const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { fail(res, e); } };

  app.get('/api/book', (req, res) => {
    const sender = getSender();
    ok(res, { ...store.get(), sender: sender ? sender.name : null, version: require('../package.json').version });
  });

  // ----- read a pasted invite and/or dropped files -----
  app.post('/api/read', express.json({ limit: '40mb' }), wrap(async (req, res) => {
    const now = Math.floor(Date.now() / 1000);
    const items = [];
    const fileErrors = [];
    for (const f of req.body.files || []) {
      const r = await extractText({ mimetype: f.mimetype, data: f.data, filename: f.name });
      if (r.error) fileErrors.push(`${f.name}: ${r.error}`);
      items.push({ id: 'f' + items.length, ts: now, kind: 'document', name: f.name, text: r.text, error: r.error });
    }
    const text = String(req.body.text || '').trim();
    // a numbered list of meetings ("1. ... 2. ...") gives one meeting per item
    if (text) splitNumbered(text).forEach((t, i) => items.push({ id: 't' + i, ts: now, kind: 'text', text: t }));
    const alreadySent = sentlog.find(sentlog.fingerprint(text, (req.body.files || []).map((f) => f.name)));
    if (!items.length) return ok(res, { meetings: [], fileErrors, alreadySent });
    // everything pasted at once counts as one burst; separate meetings inside it stay separate
    // "Message received" date chosen on the page (YYYY-MM-DD); otherwise today, or the WhatsApp timestamp
    const r = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(req.body.received || ''));
    const setByUser = Boolean(r && req.body.receivedSetByUser);
    const ref = setByUser ? istToDate(Number(r[1]), Number(r[2]) - 1, Number(r[3]), 12, 0) : new Date();
    const meetings = planJobs(items, { gapMinutes: 60 }).map((j) => meetingFromParse(parse(j.parseText, { ref, receivedSetByUser: setByUser, allowAllDay: j.allowAllDay }), j));
    for (const m of meetings) {
      m.earlier = m.status === 'ok' ? earlierFor(m) : null;
      // "Cancelled: ..." -> the invite sent for that meeting, if there is one
      if (m.cancel) m.cancelOf = (m.title && sentlog.findForCancel(m.title)) || sentlog.findForCancel(text) || null;
    }
    ok(res, { meetings, fileErrors, alreadySent });
  }));

  // ----- email IDs -----
  app.post('/api/contacts', wrap((req, res) => ok(res, { contact: store.addContact(req.body.email, req.body.name) })));
  app.put('/api/contacts/:email', wrap((req, res) => ok(res, { contact: store.updateContact(req.params.email, req.body) })));
  app.delete('/api/contacts/:email', wrap((req, res) => { store.deleteContact(req.params.email); ok(res); }));

  // ----- groups -----
  app.post('/api/groups', wrap((req, res) => ok(res, { group: store.saveGroup({ name: req.body.name, members: cleanTo(req.body.members) }) })));
  app.put('/api/groups/:id', wrap((req, res) => ok(res, { group: store.saveGroup({ id: req.params.id, name: req.body.name, members: cleanTo(req.body.members) }) })));
  app.delete('/api/groups/:id', wrap((req, res) => { store.deleteGroup(req.params.id); ok(res); }));

  // accounts set up in Mail on this Mac, for the "Send from" list
  app.get('/api/accounts', async (req, res) => {
    const sender = getSender();
    if (!sender) return ok(res, { accounts: [], error: 'Sending works only on a Mac with the Mail app.' });
    try { ok(res, { accounts: await sender.listAccounts(req.query.fresh === '1') }); } catch (e) { ok(res, { accounts: [], error: e.message }); }
  });

  app.put('/api/settings', wrap((req, res) => { store.saveSettings(req.body); ok(res, { settings: store.get().settings }); }));

  // ----- send -----
  app.post('/api/send', wrap(async (req, res) => {
    const to = cleanTo(req.body.to);
    const sender = getSender();
    if (!sender) {
      buildInvite(req.body.meeting || {}, to, store.get().settings); // still report mistakes in the details
      return ok(res, { sent: false, notConfigured: true, message: 'Sending works only on a Mac with the Mail app. Use "Download .ics to check" to get the invite file.' });
    }
    buildInvite(req.body.meeting || {}, to, store.get().settings); // details first: title, date, times, recipients
    const from = store.norm(req.body.from);
    if (!from) throw new Error('Choose an account in "Send from"');
    const review = Boolean(req.body.review);
    // the same pasted text sent before? ask first (the page shows "Send it again?")
    const fp = sentlog.fingerprint(req.body.pasted, req.body.fileNames || []);
    const before = sentlog.find(fp);
    if (before.length && !req.body.confirmResend) {
      return ok(res, { sent: false, duplicate: true, before });
    }
    const accounts = await sender.listAccounts();
    const acc = accounts.find((a) => a.email === from);
    if (!acc) throw new Error(`"${from}" is not an account in Mail on this Mac. Refresh the Send from list.`);
    let meeting = { ...(req.body.meeting || {}) };
    let organiserName = String(meeting.organiserName || '').trim() || store.get().settings.organiserName || acc.fullName;
    let inv = buildInvite({ ...meeting, organiserName }, to, { organiserName, organiserEmail: from });
    // the same title sent earlier at another date or time? ask: update that meeting, or send as a new one
    const earlier = sentlog.findEarlier({ title: inv.ev.title, start: inv.ev.start.toISOString(), end: inv.ev.end.toISOString() });
    if (earlier && !['update', 'new'].includes(req.body.updateChoice)) {
      return ok(res, { sent: false, possibleUpdate: earlier });
    }
    const updating = Boolean(earlier && req.body.updateChoice === 'update');
    let kept = [];
    if (updating) {
      // what the new message leaves out (venue, link, participants...) is kept from the earlier invite
      ({ meeting, kept } = mergeUpdate(meeting, sentlog.details(earlier.uid)));
      organiserName = String(meeting.organiserName || '').trim() || store.get().settings.organiserName || acc.fullName;
    }
    const startISO = () => inv.ev.start.toISOString(), endISO = () => inv.ev.end.toISOString();
    const settings = { organiserName, organiserEmail: from };

    // Some calendars (seen with .gov mail) add an update as a second meeting. When any recipient is on such a
    // domain, the old invite is cancelled and a new one sent, to everyone, so the meeting keeps one invite ID.
    const domains = String(store.get().settings.replaceDomains || '').split(/[\s,;]+/).filter(Boolean);
    const onReplaceDomain = (e) => domains.some((d) => e.endsWith('@' + d) || e.endsWith('.' + d));
    const replaceMode = to.some(onReplaceDomain);
    const same = !updating && replaceMode ? sentlog.findSameActive({ title: inv.ev.title, start: startISO(), end: endISO() }) : null;
    const old = updating ? earlier : same; // the invite now on calendars, to be updated or replaced
    let replaced = null;

    if (old && replaceMode) {
      // 1. cancel the old invite, for everyone it went to
      const det = sentlog.details(old.uid) || {};
      const os = fmtIST(new Date(old.start)), oe = fmtIST(new Date(old.end));
      const oldMeeting = { ...det, title: old.title, allDay: Boolean(det.allDay), date: os.iso.slice(0, 10), start: os.time, end: oe.time };
      const oldTo = old.to.split(/\s*,\s*/).filter(Boolean);
      const cancel = buildInvite({ ...oldMeeting, organiserName }, oldTo, { ...settings, update: { uid: old.uid, seq: old.seq + 1 }, cancel: true });
      await sender.send({ from: { email: from, name: organiserName }, to: oldTo, subject: cancel.subject, ics: cancel.ics, review });
      sentlog.record({ fp: null, when: cancel.when, title: old.title, to: oldTo, uid: old.uid, seq: old.seq + 1, start: old.start, end: old.end, cancelled: true });
      replaced = old;
      // 2. the new invite, with a new invite ID
      inv = buildInvite({ ...meeting, organiserName }, to, { ...settings, update: { uid: freshUid(inv.ev.title), seq: 0 } });
      if (!updating) inv.subject = inv.subject.replace(/^Updated:/, 'Invitation:');
    } else if (updating) {
      inv = buildInvite({ ...meeting, organiserName }, to, { ...settings, update: { uid: earlier.uid, seq: earlier.seq + 1 } });
    } else if (sentlog.uidUsed(inv.ev.uid) && !sentlog.findSameActive({ title: inv.ev.title, start: startISO(), end: endISO() })) {
      // this invite ID was used by a meeting that has since been cancelled: calendars would ignore it, so use a new one
      inv = buildInvite({ ...meeting, organiserName }, to, { ...settings, update: { uid: freshUid(inv.ev.title), seq: 0 } });
      inv.subject = inv.subject.replace(/^Updated:/, 'Invitation:');
    }

    const r = await sender.send({ from: { email: from, name: organiserName }, to, subject: inv.subject, ics: inv.ics, review });
    store.saveSettings({ sendFrom: from, reviewInMail: review });
    store.recordUse(to);
    sentlog.record({ fp, when: inv.when, title: inv.ev.title, to, uid: inv.ev.uid, seq: inv.ev.sequence, start: startISO(), end: endISO() });
    sentlog.saveDetails(inv.ev.uid, { ...meeting, organiserName: String(meeting.organiserName || '').trim() });
    store.log(`Sent "${inv.ev.title}" ${inv.when} to ${to.length} recipient(s)${replaced ? ' (old invite cancelled first)' : ''}`);
    const msg = (r && r.message) || `Invite sent to ${to.join(', ')}`;
    const keptMsg = kept.length ? ` Kept from the earlier invite: ${kept.join(', ')}.` : '';
    const replacedMsg = replaced ? ` The old invite (${replaced.when}) was cancelled first and a new one sent, so calendars at ${domains.join(', ')} show only the new one.` : '';
    ok(res, { sent: true, review, updated: updating, replaced: Boolean(replaced), kept, when: inv.when,
      message: updating ? `Update sent: the meeting moves from ${earlier.when} to ${inv.when}.${keptMsg}${replacedMsg} ${msg}` : `${msg}${replacedMsg}` });
  }));

  // invites sent from here that are still coming up (or happened today): what a cancellation can take off calendars
  app.get('/api/sent', wrap((req, res) => ok(res, { invites: sentlog.cancellable() })));

  // cancel a sent invite: the same invite ID, marked cancelled, to the same email IDs
  app.post('/api/cancel', wrap(async (req, res) => {
    const sender = getSender();
    if (!sender) return ok(res, { sent: false, notConfigured: true, message: 'Cancelling works only on a Mac with the Mail app.' });
    const row = sentlog.latestByUid().find((x) => x.uid === req.body.uid);
    if (!row) throw new Error('That invite is not in the list of invites sent from here.');
    if (row.cancelled) throw new Error('That meeting was already cancelled.');
    const from = store.norm(req.body.from);
    if (!from) throw new Error('Choose an account in "Send from"');
    const accounts = await sender.listAccounts();
    const acc = accounts.find((a) => a.email === from);
    if (!acc) throw new Error(`"${from}" is not an account in Mail on this Mac. Refresh the Send from list.`);
    const det = sentlog.details(row.uid) || {};
    const s = fmtIST(new Date(row.start)), e = fmtIST(new Date(row.end));
    const meeting = { ...det, title: row.title, allDay: Boolean(det.allDay), date: s.iso.slice(0, 10), start: s.time, end: e.time };
    const to = row.to.split(/\s*,\s*/).filter(Boolean);
    const organiserName = String(det.organiserName || '').trim() || store.get().settings.organiserName || acc.fullName;
    const inv = buildInvite({ ...meeting, organiserName }, to, { organiserName, organiserEmail: from, update: { uid: row.uid, seq: row.seq + 1 }, cancel: true });
    const review = Boolean(req.body.review);
    await sender.send({ from: { email: from, name: organiserName }, to, subject: inv.subject, ics: inv.ics, review });
    sentlog.record({ fp: null, when: inv.when, title: row.title, to, uid: row.uid, seq: row.seq + 1, start: row.start, end: row.end, cancelled: true });
    store.log(`Cancelled "${row.title}" ${inv.when} for ${to.length} recipient(s)`);
    ok(res, { sent: true, review, cancelled: true, title: row.title, when: inv.when, to,
      message: `${review ? 'Cancellation opened in Mail' : 'Cancellation sent'}: "${row.title}" (${inv.when}) to ${to.join(', ')}` });
  }));

  // the same invite as a file, for checking what will be sent
  app.post('/api/ics', wrap((req, res) => {
    const s = store.get().settings;
    const inv = buildInvite(req.body.meeting || {}, cleanTo(req.body.to), { ...s, organiserEmail: store.norm(req.body.from) || s.organiserEmail });
    const name = inv.ev.title.replace(/[^A-Za-z0-9 _.-]+/g, ' ').trim().slice(0, 60) || 'invite';
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${name}.ics"`);
    res.send(inv.ics);
  }));

  return app;
}

module.exports = { createApp };
