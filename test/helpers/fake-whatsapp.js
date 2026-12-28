'use strict';
// Builds a made-up WhatsApp chat file (same layout as WhatsApp's Mac app) for the tests. All data is invented.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { APPLE_EPOCH } = require('../../src/whatsapp');

const SCHEMA = `
CREATE TABLE ZWACHATSESSION (Z_PK INTEGER PRIMARY KEY, ZCONTACTJID TEXT, ZPARTNERNAME TEXT, ZSESSIONTYPE INTEGER, ZLASTMESSAGEDATE REAL);
CREATE TABLE ZWAGROUPMEMBER (Z_PK INTEGER PRIMARY KEY, ZCHATSESSION INTEGER, ZMEMBERJID TEXT, ZCONTACTNAME TEXT, ZFIRSTNAME TEXT, ZISACTIVE INTEGER);
CREATE TABLE ZWAMEDIAITEM (Z_PK INTEGER PRIMARY KEY, ZMESSAGE INTEGER, ZMEDIALOCALPATH TEXT, ZTITLE TEXT, ZMETADATA BLOB);
CREATE TABLE ZWAPROFILEPUSHNAME (Z_PK INTEGER PRIMARY KEY, ZJID TEXT, ZPUSHNAME TEXT);
CREATE TABLE ZWAMESSAGE (Z_PK INTEGER PRIMARY KEY, ZCHATSESSION INTEGER, ZISFROMME INTEGER, ZTEXT TEXT, ZMESSAGEDATE REAL,
  ZGROUPMEMBER INTEGER, ZMEDIAITEM INTEGER, ZFROMJID TEXT, ZMESSAGETYPE INTEGER, ZSTANZAID TEXT);
`;
const q = (v) => (v == null ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`);
const apple = (d) => new Date(d).getTime() / 1000 - APPLE_EPOCH;

function createFakeWhatsApp(dir) {
  fs.mkdirSync(path.join(dir, 'Message', 'Media'), { recursive: true });
  const db = path.join(dir, 'ChatStorage.sqlite');
  fs.rmSync(db, { force: true });
  const run = (sql) => execFileSync('sqlite3', [db, sql]);
  run(SCHEMA);
  let pk = 0;
  const chats = new Map();
  return {
    dir,
    chat(jid, name) { const id = ++pk; chats.set(jid, id); run(`INSERT INTO ZWACHATSESSION VALUES (${id}, ${q(jid)}, ${q(name)}, ${/@g\.us$/.test(jid) ? 1 : 0}, ${apple(Date.now())})`); return this; },
    /** someone in a group (active = still a member) */
    member(groupJid, jid, name, active = true) {
      run(`INSERT INTO ZWAGROUPMEMBER (Z_PK, ZCHATSESSION, ZMEMBERJID, ZCONTACTNAME, ZISACTIVE) VALUES (${++pk}, ${chats.get(groupJid)}, ${q(jid)}, ${q(name)}, ${active ? 1 : 0})`);
      return this;
    },
    /**
     * msg: { jid, text, at, member: { jid, name }, fromMe, doc: { file: source path, name }, id, replyTo }
     * id: the message's WhatsApp ID (ZSTANZAID); replyTo: the ID of the message it replies to (kept in ZMETADATA)
     */
    message({ jid, text = null, at, member, fromMe = false, doc, image, id: stanza, replyTo }) {
      const s = chats.get(jid);
      let memberPk = 'NULL', mediaPk = 'NULL';
      if (member) { memberPk = ++pk; run(`INSERT INTO ZWAGROUPMEMBER (Z_PK, ZCHATSESSION, ZMEMBERJID, ZCONTACTNAME, ZISACTIVE) VALUES (${memberPk}, ${s}, ${q(member.jid)}, ${q(member.name)}, 1)`); }
      const id = ++pk;
      if (doc) {
        mediaPk = ++pk;
        const rel = `Media/${jid}/a/b/${doc.name}`;
        if (doc.file) { fs.mkdirSync(path.dirname(path.join(dir, 'Message', rel)), { recursive: true }); fs.copyFileSync(doc.file, path.join(dir, 'Message', rel)); }
        if (doc.asDir) fs.mkdirSync(path.join(dir, 'Message', rel), { recursive: true });   // a file that can't be read
        run(`INSERT INTO ZWAMEDIAITEM (Z_PK, ZMESSAGE, ZMEDIALOCALPATH, ZTITLE) VALUES (${mediaPk}, ${id}, ${q(rel)}, ${q(doc.caption || null)})`);
        text = text || doc.name;
      } else if (image) {
        // a photo: WhatsApp keeps its caption with the media, not as the message text
        mediaPk = ++pk;
        run(`INSERT INTO ZWAMEDIAITEM (Z_PK, ZMESSAGE, ZMEDIALOCALPATH, ZTITLE) VALUES (${mediaPk}, ${id}, ${q(`Media/${jid}/a/b/${image.name || 'photo.jpg'}`)}, ${q(image.caption || null)})`);
      } else if (replyTo) {
        // like WhatsApp: a text reply gets a media row whose metadata (a protobuf) carries the quoted message's ID
        mediaPk = ++pk;
        const id8 = Buffer.from(replyTo);
        const blob = Buffer.concat([Buffer.from([0x0a, id8.length]), id8, Buffer.from([0x12, 0x03]), Buffer.from('xyz')]).toString('hex');
        run(`INSERT INTO ZWAMEDIAITEM (Z_PK, ZMESSAGE, ZMETADATA) VALUES (${mediaPk}, ${id}, X'${blob}')`);
      }
      run(`INSERT INTO ZWAMESSAGE VALUES (${id}, ${s}, ${fromMe ? 1 : 0}, ${q(text)}, ${apple(at)}, ${memberPk}, ${mediaPk}, ${q(member ? member.jid : jid)}, ${doc ? 8 : image ? 1 : 0}, ${q(stanza || ('ID' + id + 'X'.repeat(16)).slice(0, 20))})`);
      run(`UPDATE ZWACHATSESSION SET ZLASTMESSAGEDATE = ${apple(at)} WHERE Z_PK = ${s}`);
      return this;
    },
  };
}

module.exports = { createFakeWhatsApp };
