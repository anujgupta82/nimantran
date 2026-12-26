'use strict';
// Address book, groups and settings, kept in data/book.json on this Mac.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DATA = process.env.INVITE_DATA_DIR || path.join(ROOT, 'data');
const FILE = path.join(DATA, 'book.json');
const PORT = Number(process.env.PORT || 3210);
fs.mkdirSync(path.join(DATA, 'logs'), { recursive: true });

const MY_IDS = 'my-ids';
const DEFAULT_BOOK = {
  // { email, name, count (invites sent to it), lastUsed (ISO) }
  contacts: [],
  // { id, name, members: [email], builtIn? }  "My IDs" is pre-selected when the page opens
  groups: [{ id: MY_IDS, name: 'My IDs', members: [], builtIn: true }],
  // sendFrom: the Mail account last used; reviewInMail: open in Mail instead of sending straight away
  // replaceDomains: calendars that add an update as a second meeting (seen with .gov mail): for these the old invite
  // is cancelled and a new one sent, instead of an in-place update
  settings: { organiserName: '', organiserEmail: '', sendFrom: '', reviewInMail: false, replaceDomains: 'gov.in, nic.in' },
};

function load() {
  try {
    const b = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    const book = { ...JSON.parse(JSON.stringify(DEFAULT_BOOK)), ...b };
    book.settings = { ...DEFAULT_BOOK.settings, ...(b.settings || {}) };
    if (!book.groups.some((g) => g.id === MY_IDS)) book.groups.unshift({ id: MY_IDS, name: 'My IDs', members: [], builtIn: true });
    return book;
  } catch { return JSON.parse(JSON.stringify(DEFAULT_BOOK)); }
}
let book = load();

function save() {
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(book, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
}

const EMAIL_RE = /^[^\s@,;<>()"]+@[^\s@,;<>()"]+\.[^\s@,;<>()"]{2,}$/;
const norm = (e) => String(e || '').trim().toLowerCase();
const find = (email) => book.contacts.find((c) => c.email === norm(email));

function addContact(email, name = '') {
  const e = norm(email);
  if (!EMAIL_RE.test(e)) throw new Error(`"${email}" is not a valid email ID`);
  let c = find(e);
  if (!c) { c = { email: e, name: String(name).trim(), count: 0, lastUsed: null }; book.contacts.push(c); }
  else if (name && !c.name) c.name = String(name).trim();
  return c;
}

module.exports = {
  ROOT, DATA, PORT, MY_IDS, EMAIL_RE, norm,
  get: () => book,
  save,
  reload: () => { book = load(); },
  addContact: (email, name) => { const c = addContact(email, name); save(); return c; },
  updateContact(email, { email: newEmail, name }) {
    const c = find(email);
    if (!c) throw new Error('Email ID not found');
    const e = newEmail != null ? norm(newEmail) : c.email;
    if (!EMAIL_RE.test(e)) throw new Error(`"${newEmail}" is not a valid email ID`);
    if (e !== c.email && find(e)) throw new Error('That email ID is already in the list');
    if (e !== c.email) book.groups.forEach((g) => { g.members = g.members.map((m) => (m === c.email ? e : m)); });
    c.email = e;
    if (name != null) c.name = String(name).trim();
    save();
    return c;
  },
  deleteContact(email) {
    const e = norm(email);
    book.contacts = book.contacts.filter((c) => c.email !== e);
    book.groups.forEach((g) => { g.members = g.members.filter((m) => m !== e); });
    save();
  },
  saveGroup({ id, name, members }) {
    const clean = [...new Set((members || []).map(norm))];
    clean.forEach((m) => addContact(m));
    let g = id && book.groups.find((x) => x.id === id);
    if (!g) {
      if (!String(name || '').trim()) throw new Error('Give the group a name');
      g = { id: 'g' + Date.now().toString(36), name: '', members: [] };
      book.groups.push(g);
    }
    if (name != null && String(name).trim()) g.name = String(name).trim();
    g.members = clean;
    save();
    return g;
  },
  deleteGroup(id) {
    const g = book.groups.find((x) => x.id === id);
    if (!g) throw new Error('Group not found');
    if (g.builtIn) throw new Error('"My IDs" can be edited but not deleted');
    book.groups = book.groups.filter((x) => x !== g);
    save();
  },
  saveSettings(s) {
    if (s.organiserName != null) book.settings.organiserName = String(s.organiserName).trim();
    if (s.organiserEmail != null) {
      const e = norm(s.organiserEmail);
      if (e && !EMAIL_RE.test(e)) throw new Error('Organiser email is not valid');
      book.settings.organiserEmail = e;
    }
    if (s.sendFrom != null) book.settings.sendFrom = norm(s.sendFrom);
    if (s.reviewInMail != null) book.settings.reviewInMail = Boolean(s.reviewInMail);
    if (s.replaceDomains != null) book.settings.replaceDomains = String(s.replaceDomains).toLowerCase().split(/[\s,;]+/).map((d) => d.replace(/^[@.]+/, '')).filter(Boolean).join(', ');
    save();
  },
  // Called after an invite is sent: new IDs join the address book, and usage counts go up.
  recordUse(emails) {
    const now = new Date().toISOString();
    for (const e of emails) { const c = addContact(e); c.count += 1; c.lastUsed = now; }
    save();
  },
  log: (...a) => console.log(new Date().toISOString(), ...a),
};
