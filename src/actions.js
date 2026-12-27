'use strict';
// Sending, updating and cancelling invites: used by the Send button and by the automatic runner alike.
const crypto = require('crypto');
const store = require('./store');
const { fmtIST } = require('./parser');
const { buildInvite } = require('./invite');
const { getSender } = require('./senders');
const sentlog = require('./sentlog');
const { mergeUpdate } = require('./merge');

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

/**
 * Send (or update) an invite. body: { meeting, to, from, review, pasted, fileNames, confirmResend, updateChoice, updateOf }
 * updateOf: the invite ID to update, whatever the title or time (replies, postponements)
 * Returns { sent: true, ... } or { sent: false, duplicate | possibleUpdate | notConfigured }; throws on bad details.
 */
async function sendMeeting(body) {
    const to = cleanTo(body.to);
    const sender = getSender();
    if (!sender) {
      buildInvite(body.meeting || {}, to, store.get().settings); // still report mistakes in the details
      return ({ sent: false, notConfigured: true, message: 'Sending works only on a Mac with the Mail app. Use "Download .ics to check" to get the invite file.' });
    }
    buildInvite(body.meeting || {}, to, store.get().settings); // details first: title, date, times, recipients
    const from = store.norm(body.from);
    if (!from) throw new Error('Choose an account in "Send from"');
    const review = Boolean(body.review);
    // the same pasted text sent before? ask first (the page shows "Send it again?")
    const fp = sentlog.fingerprint(body.pasted, body.fileNames || []);
    const before = sentlog.find(fp);
    if (before.length && !body.confirmResend) {
      return ({ sent: false, duplicate: true, before });
    }
    const accounts = await sender.listAccounts();
    const acc = accounts.find((a) => a.email === from);
    if (!acc) throw new Error(`"${from}" is not an account in Mail on this Mac. Refresh the Send from list.`);
    let meeting = { ...(body.meeting || {}) };
    let organiserName = String(meeting.organiserName || '').trim() || store.get().settings.organiserName || acc.fullName;
    let inv = buildInvite({ ...meeting, organiserName }, to, { organiserName, organiserEmail: from });
    // the same title sent earlier at another date or time? ask: update that meeting, or send as a new one
    let earlier;
    if (body.updateOf) {
      earlier = sentlog.active(body.updateOf);
      if (!earlier) throw new Error('That invite is no longer on calendars (cancelled, or not sent from here).');
    } else {
      earlier = sentlog.findEarlier({ title: inv.ev.title, start: inv.ev.start.toISOString(), end: inv.ev.end.toISOString() });
      if (earlier && !['update', 'new'].includes(body.updateChoice)) {
        return ({ sent: false, possibleUpdate: earlier });
      }
    }
    const updating = Boolean(earlier && (body.updateOf || body.updateChoice === 'update'));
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
    if (replaced) sentlog.remapSources(replaced.uid, inv.ev.uid);
    sentlog.saveDetails(inv.ev.uid, { ...meeting, title: String(meeting.title || '').replace(/^\s*postponed\s*[:\-–]\s*/i, ''), organiserName: String(meeting.organiserName || '').trim() });
    store.log(`Sent "${inv.ev.title}" ${inv.when} to ${to.length} recipient(s)${replaced ? ' (old invite cancelled first)' : ''}`);
    const msg = (r && r.message) || `Invite sent to ${to.join(', ')}`;
    const keptMsg = kept.length ? ` Kept from the earlier invite: ${kept.join(', ')}.` : '';
    const replacedMsg = replaced ? ` The old invite (${replaced.when}) was cancelled first and a new one sent, so calendars at ${domains.join(', ')} show only the new one.` : '';
    const moved = earlier && earlier.when !== inv.when ? `the meeting moves from ${earlier.when} to ${inv.when}` : `${inv.ev.title} (${inv.when})`;
    return ({ sent: true, review, updated: updating, postponed: Boolean(meeting.postponed), replaced: Boolean(replaced), kept, when: inv.when, uid: inv.ev.uid, title: inv.ev.title,
      message: meeting.postponed ? `Marked as postponed: "${inv.ev.title}" stays at ${inv.when} as free time, with no reminder.${replacedMsg} ${msg}`
        : updating ? `Update sent: ${moved}.${keptMsg}${replacedMsg} ${msg}` : `${msg}${replacedMsg}` });
}

/** Cancel a sent invite. body: { uid, from, review } */
async function cancelMeeting(body) {
    const sender = getSender();
    if (!sender) return ({ sent: false, notConfigured: true, message: 'Cancelling works only on a Mac with the Mail app.' });
    const row = sentlog.latestByUid().find((x) => x.uid === body.uid);
    if (!row) throw new Error('That invite is not in the list of invites sent from here.');
    if (row.cancelled) throw new Error('That meeting was already cancelled.');
    const from = store.norm(body.from);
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
    const review = Boolean(body.review);
    await sender.send({ from: { email: from, name: organiserName }, to, subject: inv.subject, ics: inv.ics, review });
    sentlog.record({ fp: null, when: inv.when, title: row.title, to, uid: row.uid, seq: row.seq + 1, start: row.start, end: row.end, cancelled: true });
    store.log(`Cancelled "${row.title}" ${inv.when} for ${to.length} recipient(s)`);
    return ({ sent: true, review, cancelled: true, title: row.title, when: inv.when, to,
      message: `${review ? 'Cancellation opened in Mail' : 'Cancellation sent'}: "${row.title}" (${inv.when}) to ${to.join(', ')}` });
}

module.exports = { sendMeeting, cancelMeeting, cleanTo, freshUid };
