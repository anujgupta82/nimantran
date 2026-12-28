'use strict';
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
const { sendMeeting, cancelMeeting, cleanTo } = require('./actions');
const { meetingFromParse, earlierFor } = require('./meeting');
const auto = require('./auto');





function createApp() {
  const app = express();
  // Answer only requests addressed to this Mac (blocks DNS-rebinding tricks from websites)
  app.use((req, res, next) => (['localhost', '127.0.0.1'].includes(req.hostname) ? next() : res.status(403).send('Forbidden')));
  const small = express.json({ limit: '200kb' });
  app.use((req, res, next) => (req.path === '/api/read' ? next() : small(req, res, next)));
  // never let the browser keep an old copy of the page
  // which version is running (the installer checks this after an update)
  app.get('/api/version', (req, res) => res.json({ version: require('../package.json').version }));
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
  app.post('/api/send', wrap(async (req, res) => ok(res, await sendMeeting(req.body))));

  // invites sent from here that are still coming up (or happened today): what a cancellation can take off calendars
  // ---------- automatic mode (v2.0) ----------
  app.get('/api/auto', wrap((req, res) => ok(res, auto.status())));
  app.put('/api/auto', wrap((req, res) => ok(res, auto.configure(req.body || {}))));
  // Check now; or look back: body { days, includePast } reads the last days again (everything found waits for your OK)
  app.post('/api/auto/run', wrap(async (req, res) => {
    const b = req.body || {};
    const lookback = b.days != null ? { days: b.days, includePast: b.includePast } : null;
    ok(res, { result: await auto.run({ why: 'run now', lookback }), status: auto.status() });
  }));
  // chat NAMES only, for choosing which chats to watch (no messages are read here)
  app.get('/api/wa/chats', wrap(async (req, res) => {
    try { ok(res, { ok: true, chats: await auto.whatsapp().listChats() }); } catch (e) { ok(res, { ok: false, code: e.code || 'error', message: e.message }); }
  }));
  // ---------- who's watched (v2.1): the watched list (approved by you) + suggestions ----------
  const W = auto.watch;
  const waErr = (e) => ({ ok: false, code: e.code || 'error', message: e.message });
  const waTry = (fn) => wrap(async (req, res) => { try { ok(res, { ok: true, ...(await fn(req)) }); } catch (e) { ok(res, waErr(e)); } });
  app.get('/api/watch', wrap(async (req, res) => {
    try { const list = await W.resolve(auto.whatsapp()); W.remember(list); ok(res, { ok: true, ...list, read: undefined }); }
    catch (e) { ok(res, { ...waErr(e), rules: W.rules() }); }
  }));
  app.put('/api/watch', wrap((req, res) => ok(res, { rules: W.setManual((req.body || {}).chats) })));
  app.get('/api/wa/groups', waTry(async () => ({ groups: (await auto.whatsapp().network({ withAllGroups: true })).allGroups })));
  app.post('/api/watch/preview', waTry((req) => W.preview(auto.whatsapp(), req.body || {})));
  app.post('/api/watch/members', waTry(async (req) => ({ group: await W.members(auto.whatsapp(), (req.body || {}).group) })));
  app.post('/api/watch/add', wrap((req, res) => ok(res, { rules: W.add((req.body || {}).chats, (req.body || {}).via) })));
  app.post('/api/watch/remove', wrap((req, res) => ok(res, { rules: W.remove((req.body || {}).jids) })));
  app.post('/api/watch/source', wrap((req, res) => ok(res, { rules: W.addSource(req.body || {}) })));
  app.post('/api/watch/source/remove', wrap((req, res) => ok(res, { rules: W.removeSource((req.body || {}).jid) })));
  app.post('/api/watch/link', wrap((req, res) => ok(res, { rules: W.link((req.body || {}).memberJid, (req.body || {}).chatJid) })));
  app.get('/api/pending', wrap((req, res) => ok(res, { items: auto.pendingList().slice().reverse() })));
  app.post('/api/pending/:id', wrap(async (req, res) => ok(res, await auto.decide(req.params.id, req.body || {}))));
  // ---------- your feedback (v2.8): "not an invite", missed invites; kept on this Mac ----------
  app.get('/api/feedback', wrap((req, res) => ok(res, { items: auto.feedback.list().slice().reverse() })));
  app.delete('/api/feedback/:id', wrap((req, res) => { auto.feedback.remove(req.params.id); ok(res, { done: true }); }));
  app.post('/api/feedback/check', wrap((req, res) => {
    const b = req.body || {};
    const received = b.received ? new Date(`${b.received}T12:00:00+05:30`) : new Date();
    ok(res, auto.explain(b.text, received));
  }));
  app.post('/api/feedback/missed', wrap((req, res) => {
    const b = req.body || {};
    if (!String(b.text || '').trim()) throw Object.assign(new Error('Paste the message first'), { status: 400 });
    const e = auto.feedback.add({ kind: 'missed', text: String(b.text).slice(0, 20000), note: String(b.note || '').slice(0, 500), chat: String(b.chat || '').slice(0, 100), why: String(b.why || '').slice(0, 300) });
    ok(res, { item: e });
  }));
  app.get('/api/feedback/export', wrap((req, res) => {
    res.set('Content-Type', 'text/plain; charset=utf-8');
    res.set('Content-Disposition', 'attachment; filename="nimantran-feedback.txt"');
    res.send(auto.feedback.exportText());
  }));
  app.get('/api/activity', wrap((req, res) => ok(res, { items: auto.activityView() })));

  app.get('/api/sent', wrap((req, res) => ok(res, { invites: sentlog.cancellable() })));

  // cancel a sent invite: the same invite ID, marked cancelled, to the same email IDs
  app.post('/api/cancel', wrap(async (req, res) => ok(res, await cancelMeeting(req.body))));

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
