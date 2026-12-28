'use strict';
/**
 * Who's watched (v2.1).
 *
 * The WATCHED LIST is the only thing automatic mode reads: chats (groups and people) you approved, nothing else.
 * Nothing joins it on its own, and removing a chat always works.
 *
 * SUGGESTIONS help you build it. For each person you asked for suggestions from (a "source"), Nimantran looks at
 * the groups you share with them and the people in those groups, and suggests whatever isn't watched yet.
 * Suggestions are worked out fresh each time, so people you removed may be suggested again; they stay suggestions
 * until you add them.
 *
 * data/watch.json: { items: [{ jid, name, type, addedAt, via }], sources: [{ jid, name, addedAt, groups? }], links: { memberJid: olderChatJid } }
 *   groups on a source: groups you picked by hand (for a person whose chat is stored by phone number)
 * data/watch-cache.json: { at, firstSeen: { jid: iso }, suggested: [jid], counts }
 */
const fs = require('fs');
const path = require('path');

const dataDir = () => process.env.INVITE_DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = () => path.join(dataDir(), 'watch.json');
const CACHE = () => path.join(dataDir(), 'watch-cache.json');
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJson = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v, null, 2)); };
const typeOf = (jid) => (/@g\.us$/.test(jid) ? 'group' : 'contact');
const byNumber = (jid) => /@s\.whatsapp\.net$/.test(jid);
const byName = (a, b) => String(a.name).localeCompare(String(b.name));

function rules() {
  const raw = readJson(FILE(), null);
  if (!raw) return { items: [], sources: [], links: {} };
  if (Array.isArray(raw)) return { items: raw.map((w) => ({ ...w, type: w.type || typeOf(w.jid), via: 'Added by hand' })), sources: [], links: {} }; // v2.0
  // an earlier 2.1 test build kept "anchors" and "manual": anchors become suggestion sources, and they stay watched themselves
  const items = raw.items || [...(raw.manual || []), ...(raw.anchors || []).map((a) => ({ jid: a.jid, name: a.name, type: 'contact', addedAt: a.addedAt }))];
  const sources = raw.sources || (raw.anchors || []).map((a) => ({ jid: a.jid, name: a.name, addedAt: a.addedAt, groups: a.extraGroups && a.extraGroups.length ? a.extraGroups : undefined }));
  return { items: dedupe(items), sources, links: raw.links || {} };
}
const save = (r) => { writeJson(FILE(), { items: r.items, sources: r.sources, links: r.links }); return r; };
const dedupe = (list) => { const seen = new Set(); return list.filter((x) => x && x.jid && !seen.has(x.jid) && seen.add(x.jid)); };

const isEmpty = () => rules().items.length === 0;

/** Add chats to the watched list: [{ jid, name, type? }]. via says how (shown in the list). */
function add(chats, via = 'Added by hand') {
  const r = rules();
  const now = new Date().toISOString();
  for (const c of chats || []) {
    if (!c || !c.jid || r.items.some((x) => x.jid === c.jid)) continue;
    r.items.push({ jid: c.jid, name: c.name || c.jid, type: c.type || typeOf(c.jid), addedAt: now, via });
  }
  return save(r);
}
/** Remove chats from the watched list. Always works; they may be suggested again later. */
function remove(jids) {
  const set = new Set([].concat(jids || []));
  const r = rules();
  r.items = r.items.filter((x) => !set.has(x.jid));
  return save(r);
}
/** v2.0 API (PUT /api/watch): the full list of chats added by hand. */
function setManual(chats) {
  const r = rules();
  r.items = [];
  save(r);
  return add(chats, 'Added by hand');
}
/** Suggest from this person (and keep suggesting as their groups change). groups: picked by hand, for a phone-number chat. */
function addSource({ jid, name, groups }) {
  const r = rules();
  r.sources = r.sources.filter((s) => s.jid !== jid);
  r.sources.push({ jid, name: name || jid, addedAt: new Date().toISOString(), ...(groups && groups.length ? { groups } : {}) });
  return save(r);
}
function removeSource(jid) { const r = rules(); r.sources = r.sources.filter((s) => s.jid !== jid); return save(r); }
/** Link a group member's ID to an older chat with them (stored by phone number); null removes the link. */
function link(memberJid, chatJid) {
  const r = rules();
  if (chatJid) r.links[memberJid] = chatJid; else delete r.links[memberJid];
  return save(r);
}

/**
 * Work out the watched list (names, member counts, links) and the suggestions.
 * Returns { items, groups, people, unlinked, sources, suggested: { groups, people }, phoneChats, read, counts }
 */
async function resolve(wa) {
  const r = rules();
  const watchedGroups = r.items.filter((x) => x.type === 'group').map((x) => x.jid);
  const watchedPeople = r.items.filter((x) => x.type !== 'group').map((x) => x.jid);
  const sourceJids = r.sources.map((s) => s.jid);
  const pickedGroups = r.sources.flatMap((s) => s.groups || []);
  const net = await wa.network({ people: [...new Set([...watchedPeople, ...sourceJids])], groups: [...new Set([...watchedGroups, ...pickedGroups])] });
  const chatBy = new Map(net.chats.map((c) => [c.jid, c]));
  const watched = new Set(r.items.map((x) => x.jid));
  // a person counts as watched also through an older chat you linked to them
  for (const [member, chat] of Object.entries(r.links)) if (watched.has(chat)) watched.add(member);
  const nameOf = (jid, fallback) => (chatBy.get(jid) || {}).name || (r.links[jid] && (chatBy.get(r.links[jid]) || {}).name) || fallback || jid;

  const groups = watchedGroups.map((g) => ({ jid: g, name: nameOf(g, (r.items.find((x) => x.jid === g) || {}).name),
    count: net.groups[g] ? net.groups[g].members.length : null, via: (r.items.find((x) => x.jid === g) || {}).via })).sort(byName);
  const groupName = new Map(groups.map((g) => [g.jid, g.name]));
  const people = r.items.filter((x) => x.type !== 'group').map((x) => {
    const linkedChat = r.links[x.jid];
    const hasChat = chatBy.has(x.jid) || Boolean(linkedChat && chatBy.has(linkedChat));
    return { jid: x.jid, name: nameOf(x.jid, x.name), via: x.via, addedAt: x.addedAt, linked: hasChat, chatJid: linkedChat || (chatBy.has(x.jid) ? x.jid : null),
      groups: (net.groupsOf[x.jid] || []).filter((g) => groupName.has(g)).map((g) => groupName.get(g)) };
  }).sort(byName);

  // suggestions: from each source, the groups you share with them and everyone in those groups, minus what's watched
  const sGroups = new Map();
  const sPeople = new Map();
  const sources = r.sources.map((s) => {
    const theirGroups = s.groups && s.groups.length ? s.groups : (net.groupsOf[s.jid] || []);
    const label = nameOf(s.jid, s.name);
    const suggest = (map, jid, item, why) => {
      const e = map.get(jid) || { ...item, why: [] };
      if (!e.why.includes(why)) e.why.push(why);
      map.set(jid, e);
    };
    if (!watched.has(s.jid)) suggest(sPeople, s.jid, { jid: s.jid, name: label, groups: [], hasChat: chatBy.has(s.jid) }, `You asked for suggestions from ${label}`);
    for (const g of theirGroups) {
      const info = net.groups[g];
      if (!info) continue;
      if (!watched.has(g)) suggest(sGroups, g, { jid: g, name: info.name, count: info.members.length }, `Shared with ${label}`);
      for (const m of info.members) {
        if (watched.has(m.jid)) continue;
        suggest(sPeople, m.jid, { jid: m.jid, name: nameOf(m.jid, m.name), groups: [], hasChat: chatBy.has(m.jid) || Boolean(r.links[m.jid]) }, `In a group shared with ${label}`);
        const e = sPeople.get(m.jid);
        if (!e.groups.includes(info.name)) e.groups.push(info.name);
      }
    }
    return { jid: s.jid, name: label, addedAt: s.addedAt, byNumber: byNumber(s.jid), pickedGroups: Boolean(s.groups && s.groups.length), groups: theirGroups.length };
  }).sort(byName);

  const read = dedupe([
    ...r.items.map((x) => ({ jid: x.jid, name: nameOf(x.jid, x.name), type: x.type })),
    ...people.filter((p) => r.links[p.jid]).map((p) => ({ jid: r.links[p.jid], name: nameOf(r.links[p.jid]), type: 'contact' })),
  ]);
  const unlinked = people.filter((p) => !p.linked);
  const suggested = { groups: [...sGroups.values()].sort(byName), people: [...sPeople.values()].sort(byName) };
  return {
    items: r.items, groups, people, unlinked, sources, suggested, links: r.links,
    phoneChats: net.chats.filter((c) => c.type !== 'group' && byNumber(c.jid)).map((c) => ({ jid: c.jid, name: c.name })).sort(byName),
    read,
    counts: { groups: groups.length, people: people.length, unlinked: unlinked.length, suggested: suggested.groups.length + suggested.people.length, chatsRead: read.length },
  };
}

/** Note what's new since last time: firstSeen (so a newly added chat is read from when it was added) and new suggestions. */
function remember(list) {
  const prev = readJson(CACHE(), {});
  const now = new Date().toISOString();
  const firstSeen = { ...(prev.firstSeen || {}) };
  for (const c of list.read) if (!firstSeen[c.jid]) firstSeen[c.jid] = now;
  for (const k of Object.keys(firstSeen)) if (!list.read.some((c) => c.jid === k)) delete firstSeen[k]; // removed: re-adding starts afresh
  const before = new Set(prev.suggested || []);
  const all = [...list.suggested.groups, ...list.suggested.people];
  const fresh = prev.suggested ? all.filter((x) => !before.has(x.jid)) : [];
  writeJson(CACHE(), { at: now, firstSeen, suggested: all.map((x) => x.jid), counts: list.counts });
  return { firstSeen, newSuggestions: fresh };
}
const cached = () => readJson(CACHE(), null);

/**
 * "Suggest from a person": their shared groups and everyone in them, each marked against the watched list.
 * status: 'watched' | 'new' (has a chat with you) | 'nochat' (WhatsApp has no chat with you under this ID yet)
 * For a person whose chat is stored by number, WhatsApp can't say which groups they're in: pickGroups = true.
 */
async function preview(wa, { jid, groups: chosen } = {}) {
  const r = rules();
  const watched = new Set(r.items.map((x) => x.jid));
  for (const [member, chat] of Object.entries(r.links)) if (watched.has(chat)) watched.add(member);
  const number = Boolean(jid && byNumber(jid));
  const net = await wa.network({ people: jid ? [jid] : [], groups: chosen || [], withAllGroups: number });
  const chatBy = new Map(net.chats.map((c) => [c.jid, c]));
  const status = (j) => (watched.has(j) ? 'watched' : chatBy.has(j) || r.links[j] ? 'new' : 'nochat');
  const nameOf = (j, f) => (chatBy.get(j) || {}).name || (r.links[j] && (chatBy.get(r.links[j]) || {}).name) || f || j;
  const groupJids = chosen && chosen.length ? chosen : (net.groupsOf[jid] || []);
  return {
    person: jid ? { jid, name: nameOf(jid), byNumber: number, status: status(jid), isSource: r.sources.some((s) => s.jid === jid) } : null,
    pickGroups: Boolean(number && !(net.groupsOf[jid] || []).length && !(chosen && chosen.length)),
    allGroups: net.allGroups || null,
    groups: groupJids.filter((g) => net.groups[g]).map((g) => {
      const info = net.groups[g];
      return { jid: g, name: info.name, count: info.members.length, status: watched.has(g) ? 'watched' : 'new',
        members: info.members.map((m) => ({ jid: m.jid, name: nameOf(m.jid, m.name), status: status(m.jid) })) };
    }).sort(byName),
  };
}

/** A group's members (for "Add from a group's members"), marked like preview. */
async function members(wa, groupJid) {
  const p = await preview(wa, { groups: [groupJid] });
  return p.groups[0] || null;
}

module.exports = { rules, isEmpty, add, remove, setManual, addSource, removeSource, link, resolve, remember, cached, preview, members };
