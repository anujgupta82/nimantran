'use strict';
/**
 * Reads WhatsApp's Mac app chat file (ChatStorage.sqlite), read-only, from a fresh copy each time.
 *  - listChats(): chat NAMES only (for picking which chats to watch); no messages are read
 *  - messages(jids, since): messages from the watched chats only, newer than `since`
 * Uses the sqlite3 program that comes with macOS. Nothing is ever written to WhatsApp's files.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const DEFAULT_DIR = path.join(os.homedir(), 'Library', 'Group Containers', 'group.net.whatsapp.WhatsApp.shared');
const APPLE_EPOCH = 978307200; // WhatsApp stores times as seconds since 1 Jan 2001

class WhatsAppError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

const HELP = {
  'not-installed': "WhatsApp's Mac app was not found on this Mac (or it has never been opened). Install WhatsApp from the App Store or whatsapp.com, sign in, let it load your chats, then try again.",
  'no-permission': 'macOS did not let Nimantran read WhatsApp\'s chat file. Open System Settings → Privacy & Security → Full Disk Access, switch on "Nimantran" (add ~/Applications/Nimantran.app with + if it is not listed), then try again.',
  'unknown-layout': "WhatsApp's chat file is laid out differently from what Nimantran expects (WhatsApp may have changed it). Automatic mode can't run; keep using paste-and-send, and report this so it can be fixed.",
  'no-sqlite': 'The sqlite3 program was not found. It comes with macOS; if this is not a Mac, automatic mode is not available.',
};

function createWhatsApp({ dir = process.env.NIMANTRAN_WA_DIR || DEFAULT_DIR, snapshotDir, sqlite = 'sqlite3' } = {}) {
  const dbFile = path.join(dir, 'ChatStorage.sqlite');
  const mediaBase = path.join(dir, 'Message');

  // a fresh copy (with its -wal and -shm parts) so WhatsApp's own file is never opened or locked
  function snapshot() {
    try { fs.accessSync(dbFile, fs.constants.R_OK); } catch (e) {
      if (e.code === 'ENOENT') throw new WhatsAppError('not-installed', HELP['not-installed']);
      throw new WhatsAppError('no-permission', HELP['no-permission']);
    }
    fs.mkdirSync(snapshotDir, { recursive: true });
    const copy = path.join(snapshotDir, 'ChatStorage.sqlite');
    try {
      for (const ext of ['-wal', '-shm']) fs.rmSync(copy + ext, { force: true });
      fs.copyFileSync(dbFile, copy);
      for (const ext of ['-wal', '-shm']) if (fs.existsSync(dbFile + ext)) fs.copyFileSync(dbFile + ext, copy + ext);
    } catch (e) {
      throw new WhatsAppError('no-permission', HELP['no-permission'] + ` (${e.code || e.message})`);
    }
    return copy;
  }

  // the copy holds every chat: it is deleted straight after each read
  function dropSnapshot(copy) { for (const ext of ['', '-wal', '-shm']) fs.rmSync(copy + ext, { force: true }); }
  async function withSnapshot(fn) {
    const copy = snapshot();
    try { return await fn(copy); } finally { dropSnapshot(copy); }
  }

  function query(file, sql) {
    return new Promise((resolve, reject) => {
      execFile(sqlite, ['-json', '-readonly', file, sql], { maxBuffer: 64 * 1024 * 1024, timeout: 60000 }, (err, out, errOut) => {
        if (err) {
          if (err.code === 'ENOENT') return reject(new WhatsAppError('no-sqlite', HELP['no-sqlite']));
          if (/no such (table|column)/i.test(errOut || err.message)) return reject(new WhatsAppError('unknown-layout', HELP['unknown-layout'] + ` (${(errOut || err.message).trim()})`));
          return reject(new Error((errOut || err.message).trim()));
        }
        resolve(out.trim() ? JSON.parse(out) : []);
      });
    });
  }

  async function columns(file, table) {
    const rows = await query(file, `PRAGMA table_info(${table})`);
    return new Set(rows.map((r) => r.name));
  }

  // the tables and columns Nimantran relies on; anything else is optional
  async function layout(file) {
    const chat = await columns(file, 'ZWACHATSESSION');
    const msg = await columns(file, 'ZWAMESSAGE');
    const need = { ZWACHATSESSION: ['Z_PK', 'ZCONTACTJID', 'ZPARTNERNAME'], ZWAMESSAGE: ['Z_PK', 'ZCHATSESSION', 'ZTEXT', 'ZMESSAGEDATE'] };
    const missing = [];
    for (const c of need.ZWACHATSESSION) if (!chat.has(c)) missing.push('ZWACHATSESSION.' + c);
    for (const c of need.ZWAMESSAGE) if (!msg.has(c)) missing.push('ZWAMESSAGE.' + c);
    if (missing.length) throw new WhatsAppError('unknown-layout', HELP['unknown-layout'] + ` (missing: ${missing.join(', ')})`);
    const member = await columns(file, 'ZWAGROUPMEMBER');
    const media = await columns(file, 'ZWAMEDIAITEM');
    const push = await columns(file, 'ZWAPROFILEPUSHNAME');
    return { chat, msg, member, media, push };
  }

  const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
  const toDate = (secs) => new Date((Number(secs) + APPLE_EPOCH) * 1000);
  const toApple = (date) => date.getTime() / 1000 - APPLE_EPOCH;
  const kindOf = (jid) => (/@g\.us$/.test(jid) ? 'group' : 'contact');

  /** Every chat, newest first: { jid, name, type, lastAt } (names only; no messages read) */
  async function listChats() { return withSnapshot(async (file) => {
    const L = await layout(file);
    const last = L.chat.has('ZLASTMESSAGEDATE') ? 'ZLASTMESSAGEDATE' : 'NULL';
    const rows = await query(file, `SELECT ZCONTACTJID AS jid, ZPARTNERNAME AS name, ${last} AS last FROM ZWACHATSESSION
      WHERE ZCONTACTJID IS NOT NULL AND ZCONTACTJID NOT LIKE '%@status' AND ZCONTACTJID NOT LIKE '%@broadcast'
      ORDER BY ${last === 'NULL' ? 'ZPARTNERNAME' : 'ZLASTMESSAGEDATE DESC'}`);
    return rows.map((r) => ({ jid: r.jid, name: r.name || r.jid.split('@')[0], type: kindOf(r.jid), lastAt: r.last != null ? toDate(r.last).toISOString() : null }));
  }); }

  /**
   * Who is in which group (current members only), in one read:
   *   people: IDs whose groups to find; groups: group IDs whose members to list (besides those found)
   * Returns { chats: [{ jid, name, type }], groupsOf: { personJid: [groupJid] },
   *           groups: { groupJid: { jid, name, members: [{ jid, name }] } }, allGroups?: [{ jid, name, count }] }
   * Group members are stored by WhatsApp's private ID (…@lid) or by number; a member "has a chat with you"
   * when one of your chats uses the same ID.
   */
  async function network({ people = [], groups = [], withAllGroups = false } = {}) {
    return withSnapshot(async (file) => {
      const L = await layout(file);
      if (!L.member.has('ZMEMBERJID') || !L.member.has('ZCHATSESSION')) throw new WhatsAppError('unknown-layout', HELP['unknown-layout'] + ' (group members)');
      const active = L.member.has('ZISACTIVE') ? ' AND (g.ZISACTIVE = 1 OR g.ZISACTIVE IS NULL)' : '';
      const nameCols = ['g.ZCONTACTNAME', L.member.has('ZFIRSTNAME') ? 'g.ZFIRSTNAME' : null].filter(Boolean);
      const pushJoin = L.push.has('ZJID') && L.push.has('ZPUSHNAME') ? 'LEFT JOIN ZWAPROFILEPUSHNAME pn ON pn.ZJID = g.ZMEMBERJID' : '';
      const nameExpr = `COALESCE(${[...nameCols, pushJoin ? 'pn.ZPUSHNAME' : null].filter(Boolean).join(', ')})`;
      // "current members only" — unless that column turns out to mean something else and hides everyone
      const run = async (sql) => {
        let rows = await query(file, sql.replace('/*ACTIVE*/', active));
        if (!rows.length && active) rows = await query(file, sql.replace('/*ACTIVE*/', ''));
        return rows;
      };
      const chats = (await query(file, `SELECT ZCONTACTJID AS jid, ZPARTNERNAME AS name FROM ZWACHATSESSION
        WHERE ZCONTACTJID IS NOT NULL AND ZCONTACTJID NOT LIKE '%@status' AND ZCONTACTJID NOT LIKE '%@broadcast'`))
        .map((r) => ({ jid: r.jid, name: r.name || r.jid.split('@')[0], type: kindOf(r.jid) }));
      const groupsOf = {};
      if (people.length) {
        const rows = await run(`SELECT g.ZMEMBERJID AS member, s.ZCONTACTJID AS grp FROM ZWAGROUPMEMBER g
          JOIN ZWACHATSESSION s ON s.Z_PK = g.ZCHATSESSION WHERE g.ZMEMBERJID IN (${people.map(q).join(', ')}) /*ACTIVE*/`);
        for (const r of rows) (groupsOf[r.member] = groupsOf[r.member] || []).includes(r.grp) || groupsOf[r.member].push(r.grp);
      }
      const want = [...new Set([...groups, ...Object.values(groupsOf).flat()])];
      const out = {};
      const chatName = new Map(chats.map((c) => [c.jid, c.name]));
      for (const g of want) out[g] = { jid: g, name: chatName.get(g) || g, members: [] };
      if (want.length) {
        const rows = await run(`SELECT s.ZCONTACTJID AS grp, g.ZMEMBERJID AS member, ${nameExpr} AS name FROM ZWAGROUPMEMBER g
          JOIN ZWACHATSESSION s ON s.Z_PK = g.ZCHATSESSION ${pushJoin} WHERE s.ZCONTACTJID IN (${want.map(q).join(', ')}) /*ACTIVE*/`);
        for (const r of rows) {
          if (!r.member || out[r.grp].members.some((m) => m.jid === r.member)) continue;
          out[r.grp].members.push({ jid: r.member, name: r.name || chatName.get(r.member) || (/@s\.whatsapp\.net$/.test(r.member) ? '+' + r.member.split('@')[0] : 'Unnamed member') });
        }
      }
      const result = { chats, groupsOf, groups: out };
      if (withAllGroups) {
        const rows = await run(`SELECT s.ZCONTACTJID AS jid, s.ZPARTNERNAME AS name, count(g.Z_PK) AS count FROM ZWACHATSESSION s
          LEFT JOIN ZWAGROUPMEMBER g ON g.ZCHATSESSION = s.Z_PK /*ACTIVE*/ WHERE s.ZCONTACTJID LIKE '%@g.us' GROUP BY s.Z_PK ORDER BY s.ZPARTNERNAME`);
        result.allGroups = rows.map((r) => ({ jid: r.jid, name: r.name || r.jid, count: r.count }));
      }
      return result;
    });
  }

  /**
   * Messages from the given chats only, newer than `since` (a Date), oldest first:
   * { key, jid, chat, type, sender, fromMe, at, text, doc: { name, path, downloaded } | null,
   *   replyTo: { key, text, at, sender, docName } | null }
   * replyTo: the earlier message (same chat only) this one replies to. WhatsApp keeps a reply's quote in the media
   * table's ZMETADATA, which holds the quoted message's ID (ZSTANZAID).
   */
  async function messages(jids, since) {
    if (!jids.length) return [];
    return withSnapshot(async (file) => {
    const L = await layout(file);
    const has = (set, c) => set.has(c);
    const memberJoin = has(L.msg, 'ZGROUPMEMBER') && L.member.size ? 'LEFT JOIN ZWAGROUPMEMBER g ON g.Z_PK = m.ZGROUPMEMBER' : '';
    const mediaJoin = has(L.msg, 'ZMEDIAITEM') && L.media.size ? 'LEFT JOIN ZWAMEDIAITEM mi ON mi.Z_PK = m.ZMEDIAITEM' : '';
    const memberJid = memberJoin && has(L.member, 'ZMEMBERJID') ? 'g.ZMEMBERJID' : (has(L.msg, 'ZFROMJID') ? 'm.ZFROMJID' : 'NULL');
    const pushJoin = L.push.size && has(L.push, 'ZJID') && has(L.push, 'ZPUSHNAME') ? `LEFT JOIN ZWAPROFILEPUSHNAME pn ON pn.ZJID = ${memberJid}` : '';
    const cols = [
      'm.Z_PK AS pk', 's.ZCONTACTJID AS jid', 's.ZPARTNERNAME AS chat', 'm.ZTEXT AS text', 'm.ZMESSAGEDATE AS at',
      has(L.msg, 'ZISFROMME') ? 'm.ZISFROMME AS fromMe' : '0 AS fromMe',
      `${memberJid} AS memberJid`,
      memberJoin && has(L.member, 'ZCONTACTNAME') ? 'g.ZCONTACTNAME AS memberName' : 'NULL AS memberName',
      pushJoin ? 'pn.ZPUSHNAME AS pushName' : 'NULL AS pushName',
      mediaJoin && has(L.media, 'ZMEDIALOCALPATH') ? 'mi.ZMEDIALOCALPATH AS mediaPath' : 'NULL AS mediaPath',
      mediaJoin && has(L.media, 'ZTITLE') ? 'mi.ZTITLE AS mediaTitle' : 'NULL AS mediaTitle',
    ];
    const rows = await query(file, `SELECT ${cols.join(', ')} FROM ZWAMESSAGE m
      JOIN ZWACHATSESSION s ON s.Z_PK = m.ZCHATSESSION ${memberJoin} ${mediaJoin} ${pushJoin}
      WHERE s.ZCONTACTJID IN (${jids.map(q).join(', ')}) AND m.ZMESSAGEDATE > ${toApple(since)}
      ORDER BY m.ZMESSAGEDATE, m.Z_PK`);
    // replies: find, in the same chat, the earlier message whose ID is inside the reply's quote data
    const replies = new Map();
    if (rows.length && mediaJoin && has(L.msg, 'ZSTANZAID') && has(L.media, 'ZMETADATA')) {
      const qMember = memberJoin && has(L.member, 'ZCONTACTNAME') ? 'LEFT JOIN ZWAGROUPMEMBER qg ON qg.Z_PK = q.ZGROUPMEMBER' : '';
      const qr = await query(file, `SELECT r.Z_PK AS pk, q.Z_PK AS qpk, s.ZCONTACTJID AS jid, q.ZTEXT AS text, q.ZMESSAGEDATE AS at,
          ${has(L.msg, 'ZISFROMME') ? 'q.ZISFROMME' : '0'} AS fromMe, ${qMember ? 'qg.ZCONTACTNAME' : 'NULL'} AS memberName, s.ZPARTNERNAME AS chat,
          ${has(L.media, 'ZMEDIALOCALPATH') ? 'qi.ZMEDIALOCALPATH' : 'NULL'} AS mediaPath
        FROM ZWAMESSAGE r JOIN ZWAMEDIAITEM i ON i.Z_PK = r.ZMEDIAITEM
        JOIN ZWAMESSAGE q ON q.ZCHATSESSION = r.ZCHATSESSION AND q.Z_PK <> r.Z_PK AND q.ZMESSAGEDATE <= r.ZMESSAGEDATE
          AND q.ZSTANZAID IS NOT NULL AND length(q.ZSTANZAID) >= 8 AND instr(i.ZMETADATA, CAST(q.ZSTANZAID AS BLOB)) > 0
        JOIN ZWACHATSESSION s ON s.Z_PK = q.ZCHATSESSION
        LEFT JOIN ZWAMEDIAITEM qi ON qi.Z_PK = q.ZMEDIAITEM ${qMember}
        WHERE r.Z_PK IN (${rows.map((r) => Number(r.pk)).join(', ')}) AND i.ZMETADATA IS NOT NULL
        ORDER BY q.ZMESSAGEDATE`);
      for (const x of qr) {
        replies.set(Number(x.pk), {
          key: `${x.jid}#${x.qpk}`, text: x.text || '', at: toDate(x.at).toISOString(),
          sender: x.fromMe ? 'You' : kindOf(x.jid) === 'group' ? (x.memberName || 'Someone') : (x.chat || x.jid),
          docName: x.mediaPath && /\.(pdf|docx?|txt)$/i.test(x.mediaPath) ? path.basename(x.mediaPath) : null,
        });
      }
    }
    return rows.map((r) => {
      let doc = null;
      if (r.mediaPath && /\.(pdf|docx?|txt)$/i.test(r.mediaPath)) {
        const abs = path.isAbsolute(r.mediaPath) ? r.mediaPath : path.join(mediaBase, r.mediaPath);
        doc = { name: path.basename(r.mediaPath), path: abs, downloaded: fs.existsSync(abs) };
      }
      let text = r.text || '';
      if (doc && (text === doc.name || /\.(pdf|docx?)$/i.test(text.trim()))) text = ''; // a document's file name, not a caption
      if (doc && r.mediaTitle && r.mediaTitle !== doc.name) text = [text, r.mediaTitle].filter(Boolean).join('\n');
      // a photo or video: its caption is kept with the media (an invite poster usually has the details in it)
      const media = !doc && r.mediaPath ? (/\.(jpe?g|png|heic|webp|gif)$/i.test(r.mediaPath) ? 'image' : /\.(mp4|mov|3gp)$/i.test(r.mediaPath) ? 'video' : null) : null;
      if (media && r.mediaTitle && !text.includes(r.mediaTitle)) text = [text, r.mediaTitle].filter(Boolean).join('\n');
      const phone = r.memberJid ? '+' + String(r.memberJid).split('@')[0] : null;
      return {
        key: `${r.jid}#${r.pk}`, pk: Number(r.pk), media, jid: r.jid, chat: r.chat || r.jid, type: kindOf(r.jid),
        sender: r.fromMe ? 'You' : kindOf(r.jid) === 'group' ? (r.memberName || r.pushName || phone || 'Someone') : (r.chat || r.jid),
        fromMe: Boolean(r.fromMe), at: toDate(r.at).toISOString(), text, doc, replyTo: replies.get(Number(r.pk)) || null,
      };
    });
    });
  }

  /** Can the chat file be read? { ok, code?, message?, chats? } */
  async function check() {
    try { const chats = await listChats(); return { ok: true, chats: chats.length }; } catch (e) { return { ok: false, code: e.code || 'error', message: e.message }; }
  }

  return { listChats, messages, network, check, dbFile };
}

module.exports = { createWhatsApp, WhatsAppError, APPLE_EPOCH };
