'use strict';
/**
 * Rule-based parser for meeting invites shared on WhatsApp.
 * Runs fully on the laptop: no message text is sent anywhere.
 *
 * parse(text, { ref }) returns:
 *   { status: 'ok', title, start, end, location, link, attendees, warnings }
 *   { status: 'incomplete', reason }  -> looks like an invite but date/time unreadable
 *   { status: 'change', reason }      -> looks like a reschedule / cancellation
 *   { status: 'none' }                -> not an invite
 * All times are India Standard Time (IST, UTC+05:30).
 */

const IST_OFFSET_MIN = 330;
const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const WEEKDAY_RE = /\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)\b\.?/gi;
const WEEKDAY_INDEX = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const INVITE_WORDS = /\b(meeting|meet|vc|video ?conference|call|discussion|review|join|invite|scheduled|venue|session|presentation|demo|workshop|standup|stand-up|briefing)\b/i;
const CHANGE_PREFIX_RE = /^\s*(?:updated?|rescheduled|re-scheduled|postponed|preponed|revised|changed|modified|new time|time changed)\s*[:\-–]\s*/i;
const CANCEL_RE = /\b(cancel+ed|cancel+ation|stands cancel+ed|called off)\b/i;
const CHANGE_WORDS = /\b(postponed|preponed|rescheduled|re-scheduled|cancel+ed|cancel+ation|deferred|stands cancel+ed|shifted to|changed to|revised time|new time)\b/i;
const GREETING_RE = /^((dear|respected|hi|hello|greetings|good (morning|afternoon|evening))\b.{0,30}|(sir|madam|ma'am|all|team|sir\s*\/\s*madam)[\s,!.]*|(regards|thanks|thank you|warm regards|best regards|with regards)[\s,!.]*)$/i;
const TITLE_WORDS = new RegExp(INVITE_WORDS.source.slice(0, -3) + '|invitation|invited|address|lecture|talk|seminar|webinar|conference|summit|conclave|event|launch|inaugura\\w*|consultation|hearing)\\b', 'i');
const LABEL_RE = /\b(time|timing|timings|date|day|when|schedule|from|to|at|on|dated|hrs|hours|ist|join|joining|link|meeting link|teams link|vc link|click here|here|onwards)\b/gi;
const LOCATION_RE = /\b(room|floor|bhawan|bhavan|building|bldg|road|marg|o\/o|office|hall|conference|chamber|block|wing|tower|sector|complex|nirman|kartavya|niketan|lodhi|cgo|new delhi|delhi|gate|cabin|auditorium|campus|iit|iim|iisc|university|institute|hotel|mandapam|centre|center|bhawan|sadan|bhavan|parliament|secretariat|ncr|noida|gurugram|bengaluru|mumbai|hyderabad|chennai|kolkata|pune)\b/i;
const HONORIFIC_RE = /\b(ms|mr|mrs|dr|shri|smt|prof|sh)\.?\s+[a-z]/gi;

// ---------- IST date helpers ----------
function istParts(date) {
  const t = new Date(date.getTime() + IST_OFFSET_MIN * 60000);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth(), d: t.getUTCDate() };
}
function istToDate(y, m, d, h, mi) {
  return new Date(Date.UTC(y, m, d, h, mi) - IST_OFFSET_MIN * 60000);
}
function weekdayOf(y, m, d) { return new Date(Date.UTC(y, m, d)).getUTCDay(); }
function validDate(y, m, d) {
  if (m < 0 || m > 11 || d < 1 || d > 31) return false;
  const t = new Date(Date.UTC(y, m, d));
  return t.getUTCMonth() === m && t.getUTCDate() === d;
}

// ---------- text clean-up ----------
function normalise(text) {
  return String(text || '')
    .replace(/\r/g, '')
    .replace(/[\u2010-\u2015\u2212]/g, '-')          // en/em dashes -> hyphen
    .replace(/[\u00a0\u202f\u2009\u2007\u200b]/g, ' ') // odd spaces (WhatsApp/Google copy)
    .replace(/[\u200c\u200d\u200e\u200f\u2060\ufeff]/g, '');   // invisible joiners WhatsApp adds around list numbers
}
const URL_RE = /https?:\/\/[^\s<>"']+/gi;

function stripFormatting(s) {
  // WhatsApp bold/italic/strike markers (URLs already removed, so underscores are safe to drop)
  return s.replace(/[*_~]/g, '');
}

// ---------- date finding ----------
function findDate(text, ref) {
  const found = [];
  const reA = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?[\\s\\-]*${MONTH_RE}\\b\\.?(?:[,\\s\\-]*(\\d{4}|'\\d{2})(?![:.]\\d))?`, 'gi');
  const reB = new RegExp(`\\b${MONTH_RE}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!\\s*[:.]\\d)(?:,?\\s*(\\d{4})(?![:.]\\d))?`, 'gi');
  const reC = /\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4}|\d{2})\b/g;
  const reD = /\b(day after tomorrow|tomorrow|today)\b/gi;
  const year = (s) => (s ? (s.startsWith("'") ? 2000 + Number(s.slice(1)) : (s.length === 2 ? 2000 + Number(s) : Number(s))) : null);
  let m;
  while ((m = reA.exec(text))) {
    const mon = MONTHS[m[2].slice(0, 3).toLowerCase()];
    found.push({ index: m.index, length: m[0].length, d: Number(m[1]), m: mon, y: year(m[3]) });
  }
  while ((m = reB.exec(text))) {
    const mon = MONTHS[m[1].slice(0, 3).toLowerCase()];
    found.push({ index: m.index, length: m[0].length, d: Number(m[2]), m: mon, y: year(m[3]) });
  }
  while ((m = reC.exec(text))) {
    // Indian convention: DD-MM-YYYY
    found.push({ index: m.index, length: m[0].length, d: Number(m[1]), m: Number(m[2]) - 1, y: year(m[3]) });
  }
  while ((m = reD.exec(text))) {
    const add = { 'today': 0, 'tomorrow': 1, 'day after tomorrow': 2 }[m[1].toLowerCase()];
    const base = new Date(Date.UTC(ref.y, ref.m, ref.d + add));
    found.push({ index: m.index, length: m[0].length, d: base.getUTCDate(), m: base.getUTCMonth(), y: base.getUTCFullYear(), relative: true, word: m[1].toLowerCase() });
  }
  // a weekday on its own ("Thursday 12 PM", "next Mon"): the first such day from the day the message came,
  // that day itself included ("next" skips it). Used only when no written date or today/tomorrow is given.
  const reE = /\b(?:(next|this|coming)\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)\b\.?/gi;
  while ((m = reE.exec(text))) {
    const want = WEEKDAY_INDEX[m[2].slice(0, 3).toLowerCase()];
    const today = weekdayOf(ref.y, ref.m, ref.d);
    let add = (want - today + 7) % 7;
    if (add === 0 && m[1] && m[1].toLowerCase() === 'next') add = 7;
    const base = new Date(Date.UTC(ref.y, ref.m, ref.d + add));
    found.push({ index: m.index, length: m[0].length, d: base.getUTCDate(), m: base.getUTCMonth(), y: base.getUTCFullYear(), relative: true, weekdayOnly: true, word: m[0].replace(/\.$/, '') });
  }
  const valid = found
    .filter((f) => f.m >= 0 && f.m <= 11 && f.d >= 1 && f.d <= 31 && (f.y == null || validDate(f.y, f.m, f.d)))
    .sort((a, b) => a.index - b.index);
  // a written date ("Date: 22/12/2026", "24 December") wins over "today" / "tomorrow", which win over a bare weekday
  const written = valid.filter((f) => !f.relative);
  const relative = valid.filter((f) => f.relative && !f.weekdayOnly);
  const weekdays = valid.filter((f) => f.weekdayOnly);
  return { first: written[0] || relative[0] || weekdays[0] || null, all: valid, relative };
}

function findWeekday(text) {
  const re = new RegExp(WEEKDAY_RE.source, 'gi');
  const m = re.exec(text);
  return m ? WEEKDAY_INDEX[m[1].slice(0, 3).toLowerCase()] : null;
}

function resolveYear(m, d, weekday, ref) {
  const refDay = Date.UTC(ref.y, ref.m, ref.d);
  const cands = [ref.y - 1, ref.y, ref.y + 1].filter((y) => validDate(y, m, d));
  const dist = (y) => Math.abs(Date.UTC(y, m, d) - refDay);
  if (weekday != null) {
    const match = cands.filter((y) => weekdayOf(y, m, d) === weekday).sort((a, b) => dist(a) - dist(b));
    if (match.length) return match[0];
  }
  // No weekday to go by: take the upcoming date, allowing up to 7 days in the past.
  for (const y of [ref.y, ref.y + 1]) {
    if (validDate(y, m, d) && Date.UTC(y, m, d) >= refDay - 7 * 864e5) return y;
  }
  return ref.y;
}

// ---------- time finding ----------
const MER = '(a\\.?\\s?m\\.?|p\\.?\\s?m\\.?|hrs?\\.?|hours)';
const TOKEN = `(\\d{1,2})(?:[:.](\\d{2}))?\\s*${MER}?(?![a-z])`;
const RANGE_RE = new RegExp(`(?<![\\d:.])${TOKEN}\\s*(?:-|to|till|until)\\s*${TOKEN}(?![\\d])`, 'gi');
const SINGLE_RE = new RegExp(`(?<![\\d:.])(\\d{1,2})(?:([:.])(\\d{2}))?\\s*${MER}?(?![a-z\\d])`, 'gi');

function merOf(s) {
  if (!s) return null;
  const c = s.toLowerCase().replace(/[.\s]/g, '');
  if (c === 'am') return 'am';
  if (c === 'pm') return 'pm';
  return '24';
}
function to24(h, mer) {
  if (mer === 'am') return h === 12 ? 0 : h;
  if (mer === 'pm') return h === 12 ? 12 : h + 12;
  return h;
}
function guessHour(h) { // no am/pm given: assume office hours
  if (h >= 13) return h;
  if (h >= 8 && h <= 11) return h;
  if (h === 12) return 12;
  return h + 12; // 1-7 -> afternoon/evening
}
function tokenOk(t) {
  if (t.mi > 59) return false;
  if ((t.mer === 'am' || t.mer === 'pm') && (t.h < 1 || t.h > 12)) return false;
  return t.h <= 23;
}

function resolveRange(s, e) {
  let sm = s.mer, em = e.mer;
  if (s.h > 12) sm = '24';
  if (e.h > 12) em = '24';
  const min = (t, mer) => to24(t.h, mer) * 60 + t.mi;
  let start, end;
  if (!sm && em) {
    sm = em === '24' ? '24' : em;
    if (sm !== '24' && min(s, sm) >= min(e, em)) sm = em === 'pm' ? 'am' : 'pm';
  } else if (sm && !em) {
    em = sm === '24' ? '24' : sm;
    if (em !== '24' && min(e, em) <= min(s, sm)) em = sm === 'am' ? 'pm' : 'am';
  }
  if (sm && em) {
    start = min(s, sm); end = min(e, em);
  } else {
    start = guessHour(s.h) * 60 + s.mi;
    end = guessHour(e.h) * 60 + e.mi;
    if (end <= start) end += 720;
  }
  if (end <= start) end = start + 60;
  return { start, end };
}

function findTime(text) {
  // "12 noon", "noon" → 12:00; "midnight" → 00:00 (as times the rest of the reader understands)
  const text2 = text.replace(/\b([01]\d|2[0-3])([0-5]\d)\s*(hrs?|hours)\b/gi, '$1:$2 $3')
    .replace(/\b(?:12\s*)?(?:noon|mid-?day)\b/gi, '12:00 pm').replace(/\b(?:12\s*)?mid-?night\b/gi, '12:00 am');
  let m;
  const ranges = [];
  RANGE_RE.lastIndex = 0;
  while ((m = RANGE_RE.exec(text2))) {
    const s = { h: Number(m[1]), mi: Number(m[2] || 0), mer: merOf(m[3]), hasMin: m[2] != null };
    const e = { h: Number(m[4]), mi: Number(m[5] || 0), mer: merOf(m[6]), hasMin: m[5] != null };
    if (!(s.hasMin || s.mer || e.hasMin || e.mer)) continue;
    if (!tokenOk(s) || !tokenOk(e)) continue;
    const r = resolveRange(s, e);
    if (r.end > 24 * 60) continue;
    ranges.push(r);
  }
  if (ranges.length >= 3) {
    // an agenda: the event runs from the first session to the last
    return { start: Math.min(...ranges.map((r) => r.start)), end: Math.max(...ranges.map((r) => r.end)), explicitEnd: true, agenda: true };
  }
  if (ranges.length) return { ...ranges[0], explicitEnd: true };
  SINGLE_RE.lastIndex = 0;
  while ((m = SINGLE_RE.exec(text2))) {
    const t = { h: Number(m[1]), mi: Number(m[3] || 0), mer: merOf(m[4]), colon: m[2] === ':' };
    if (!(t.mer || t.colon)) continue; // a bare number is not a time
    if (!tokenOk(t)) continue;
    const h = t.mer ? to24(t.h, t.mer) : guessHour(t.h);
    const start = h * 60 + t.mi;
    return { start, end: start + 60, explicitEnd: false };
  }
  // "at 4", "@ 11": a bare hour after "at" — taken in office hours, and flagged as a guess (it then waits for the user's OK)
  const at = /(?:\bat|@)\s*(\d{1,2})(?![\d:.]|\s*(?:days?|weeks?|months?|years?|mins?|minutes?|hours?|hrs?|%|th|st|nd|rd)\b)/i.exec(text2);
  if (at && Number(at[1]) >= 1 && Number(at[1]) <= 12) {
    const start = guessHour(Number(at[1])) * 60;
    return { start, end: start + 60, explicitEnd: false, guessed: true };
  }
  return null;
}

// ---------- line classification ----------
function removeDateTime(line) {
  let s = line;
  const { all } = findDate(s, { y: 2000, m: 0, d: 1 });
  for (const f of all.sort((a, b) => b.index - a.index)) s = s.slice(0, f.index) + ' ' + s.slice(f.index + f.length);
  s = s.replace(/\b([01]\d|2[0-3])([0-5]\d)\s*(hrs?|hours)\b/gi, ' ');
  s = s.replace(new RegExp(RANGE_RE.source, 'gi'), (x, ...g) => ((g[1] || g[2] || g[4] || g[5]) ? ' ' : x));
  s = s.replace(new RegExp(SINGLE_RE.source, 'gi'), (x, h, sep, mi, mer) => ((mer || sep === ':') ? ' ' : x));
  s = s.replace(new RegExp(WEEKDAY_RE.source, 'gi'), ' ');
  return s;
}
function meaningfulRest(s) {
  return s.replace(LABEL_RE, ' ').replace(/[^a-z0-9]+/gi, ' ').trim();
}
function cleanTitle(s) {
  let t = s.replace(/^\s*((fwd?|fw|re)\s*:\s*)+/i, '').replace(/[\s\-–]+(reg|regarding)\.?\s*$/i, '');
  // drop connectors left behind once the date/time was removed ("on 22/12 at 3 pm in" -> "in")
  for (let i = 0; i < 3; i++) t = t.replace(/\b(on|at|from|dated|by|between|and)\s+(?=(on|at|from|dated|by|between|and|in)\b)/gi, '');
  return t
    .replace(/^\s*(\d{1,2}[.)]|[-*•▪●◦])\s+/, '')                       // list number or bullet: "1. ", "2) ", "• "
    .replace(/^\s*(subject|sub|title|agenda|meeting invite|invitation)\s*[:\-]\s*/i, '')
    .replace(CHANGE_PREFIX_RE, '')                                          // "Updated:", "Rescheduled:", "Postponed:" 
    .replace(/\s*@\s*(onwards?)?\s*$/i, '')                              // "@4:00pm onwards" once the time is gone
    .replace(/\s+(onwards?|sharp)\s*$/i, '')
    .replace(/\s+(on|at|from|dated|scheduled)\s*[,\-:]?\s*$/i, '')
    .replace(/[\s,\-:|]+$/g, '')
    .replace(/^[\s,\-:|]+/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function platformOf(url) {
  if (!url) return null;
  if (/teams\.microsoft\.com|teams\.live\.com/i.test(url)) return 'Microsoft Teams';
  if (/meet\.google\.com/i.test(url)) return 'Google Meet';
  if (/zoom\.us/i.test(url)) return 'Zoom';
  if (/webex\.com/i.test(url)) return 'Webex';
  if (/vc\.gov\.in|bharatvc|vidyo/i.test(url)) return 'NIC VC';
  return null; // registration forms, mail print links etc. are not meeting links
}

// Lines that belong to an email's header block (sender, recipients, sent time, page markers).
function isHeaderLine(l) {
  return /^(from|to|cc|bcc|sent|reply-to)\s*:/i.test(l)
    || /[\w.+-]+@[\w-]+\.[\w.-]+/.test(l)                  // contains an email address
    || /\b\d{1,2}:\d{2}:\d{2}\b/.test(l)                   // sent time with seconds
    || /(\bGMT\b|\bUTC\b|[+-]0530\b|\bIST\s*\(UTC)/i.test(l)  // timezone stamp
    || /^-+\s*(\d+\s+of\s+\d+|forwarded message|original message)\s*-+$/i.test(l)
    || /^page\s+\d+(\s+of\s+\d+)?$/i.test(l)
    || /^on .{5,80} wrote:$/i.test(l);
}

// rows of an agenda table ("Keynote Address by ...", "Vote of Thanks followed by High Tea")
const AGENDA_ROW_RE = /\b(address by|remarks|welcome|session|keynote|vote of thanks|tea|lunch|break|panel|presentation by|moderator|speaker|inaugural|valedictory|q&a)\b/i;

// "Meeting ID: …", "Passcode: …", "Date: …" are details, never the title or the venue
const DETAIL_LABEL_RE = /^\s*(meeting\s*(id|link|no\.?|number|password|passcode|code)|webinar\s*id|conference\s*id|passcode|password|pass\s*code|pin|access\s*code|dial[\s-]*in|join(ing)?(\s*link)?|link|url|date|time|timing|day|when|duration|agenda|venue|location|place|address|participants|attendees|members|contact|phone|mobile|tel|note|ref(erence)?)\b[^:\n]{0,12}[:\-–]/i;

// Turn a sentence into a short title: "…set up for tomorrow with Anand from Example Systems to discuss…"
// -> "Meeting with Anand from Example Systems"
function titleFromProse(l) {
  const s = l.replace(/^(sir|madam|ma'am|dear\s+\w+)[\s,]+/i, '');
  const W = "[A-Z][\\w.'&-]*";
  const withRe = new RegExp(`\\bwith\\s+((?:(?:Mr|Ms|Mrs|Dr|Shri|Smt|Prof)\\.?\\s+)?${W}(?:\\s+${W}){0,3}(?:\\s+(?:from|of)\\s+(?:the\\s+)?${W}(?:\\s+${W}){0,3})?)`);
  const w = withRe.exec(s);
  if (w) return `Meeting with ${w[1].trim()}`;
  const t = /\b(?:to discuss|discussion on|regarding|on the subject of|about)\s+(.{5,70}?)(?=[,.;]|\s+and\s+seek|$)/i.exec(s);
  if (t) return `Meeting on ${t[1].trim()}`;
  if (s.length <= 80) return s;
  const cut = s.slice(0, 80);
  return cut.slice(0, cut.lastIndexOf(' ')) + '…';
}

function cleanLocation(s) {
  return cleanTitle(s).replace(/^(at|in|venue|location|place)\s*[:\-]?\s+/i, '').trim();
}
function isProse(l) {
  return l.split(/\s+/).length > 24 || /\b(is|are|was|were|will|please|requested|invites?|invited|pleased|kindly|participants|shall)\b/i.test(l);
}
// "... address by X on 18th December at Lecture Hall 2, Example Institute. Participants ..." -> "Lecture Hall 2, Example Institute"
function venuePhrase(l) {
  const re = /\b(?:at|in|venue\s*[:\-]?)\s+((?:the\s+)?[A-Z0-9][^.;\n]{2,80}?)(?=[.;]\s|[.;]?$|\s+(?:on|from|by)\s)/g;
  let m;
  while ((m = re.exec(l))) if (LOCATION_RE.test(m[1])) return m[1].trim();
  return null;
}
// One line listing people: "Ravi Kumar, Priya Nair, Meera Iyer." (2+ names, no place words)
// "Ravi Kumar Vice President" -> "Ravi Kumar (Vice President)": a job title after a name goes in brackets
const ROLE_RE = new RegExp('^(.*?[A-Za-z].*?)\\s+(' +
  '(?:(?:additional|addl\\.?|joint|deputy|under|vice|executive|managing|chief|senior|sr\\.?|principal|associate|assistant|asst\\.?|general|technical|programme|program|project|national|regional|state)\\s+)*' +
  '(?:president|director|secretary|manager|head|officer|advisor|adviser|consultant|scientist(?:\\s+[a-h])?|dean|professor|founder|minister|chairman|chairperson|lead|engineer|analyst|commissioner|registrar|controller|coordinator|partner|ceo|coo|cto|cfo|ciso|md|js|as|ds|dg|ddg|adg|osd|gm|agm|dgm)' +
  ')\\s*$', 'i');
function withRole(name) {
  const n = name.trim();
  if (/\(.*\)\s*$/.test(n)) return n;
  const m = n.match(ROLE_RE);
  return m && m[1].trim().split(/\s+/).length <= 4 ? `${m[1].trim()} (${m[2].trim()})` : n;
}
function withRoles(list) { return list.split(/\s*,\s*/).map(withRole).join(', '); }

// lines that Teams, Zoom, Meet or Webex put in every invite: never a title, never a venue
const PLATFORM_LINE_RE = /^\s*(microsoft teams( meeting)?|join (zoom|webex|teams|the) meeting|join with google meet|google meet joining info|join on your computer.*|zoom meeting|webex meeting|join microsoft teams meeting|click here to join the meeting)\s*:?\s*$/i;

// column headings of an agenda or schedule table ("Time Session Speaker / Moderator"): never a title
const RANGE_LINE_RE = /\d{1,2}(?:[:.]\d{2})?\s*(?:a\.?\s?m\.?|p\.?\s?m\.?)?\s*(?:-|–|—|to)\s*\d{1,2}(?:[:.]\d{2})?\s*(?:a\.?\s?m|p\.?\s?m|hrs?)?/i;
const TABLE_HEADER_RE = /^(?:\s*(?:time|timing|timings|session|sessions|speaker|speakers|moderator|moderators|topic|topics|venue|date|day|s\.?\s?no\.?|sl\.?\s?no\.?|name|designation|duration|remarks|activity|activities|programme|program|details|particulars|chair|chairperson|by|and|[\/&|,\-]))+\s*$/i;

function isNameList(line) {
  const l = line.trim().replace(/[.;]+$/, '');
  if (LOCATION_RE.test(l) || /\d/.test(l) || TITLE_WORDS.test(l) || AGENDA_ROW_RE.test(l)) return false;
  // a name never contains linking words or agenda words ("Arrival and Registration of Participants")
  if (/\b(of|the|for|with|to|on|by|at|in|from|via|registration|participants|arrival|break|lunch|dinner|session|agenda|thanks)\b/i.test(l)) return false;
  const parts = l.split(/\s*(?:,|;|\band\b|&)\s*/).filter(Boolean);
  if (parts.length < 2) return false;
  const NAME = /^(?:(?:ms|mr|mrs|dr|shri|smt|prof|sh)\.?\s+)?[A-Z][A-Za-z.'-]*(?:\s+(?:[A-Z][A-Za-z.'-]*|de|da|van|von|bin|binti)){0,3}$/;
  return parts.every((p) => NAME.test(p));
}

// 3+ consecutive short lines that look like names (e.g. a list of people to attend)
function namesBlock(lines) {
  const nameLike = (l) => /^[A-Za-z][A-Za-z.' ]*(\([A-Za-z.' ]+\))?$/.test(l) && l.replace(/\(.*\)/, '').trim().split(/\s+/).length <= 4
    && !/\b(and|of|by|the|for|with|to|on|at|in|regards|thanks|agenda|time|session)\b/i.test(l);
  for (let i = 0; i < lines.length; i++) {
    let j = i;
    while (j < lines.length && nameLike(lines[j])) j++;
    if (j - i >= 3) return { from: i, to: j };
    i = j;
  }
  return null;
}

// Description text: rejoin lines that a PDF broke at the page edge, and keep extra links (e.g. registration)
function describeOthers(others, otherLinks) {
  const out = [];
  for (const l of others) {
    const prev = out[out.length - 1];
    if (prev && prev.length > 50 && !/[.:;!?)]$/.test(prev) && /^[a-z0-9(]|^[A-Z][a-z]+\s+[a-z]/.test(l)) out[out.length - 1] = prev + ' ' + l;
    else out.push(l);
  }
  let text = out.join('\n');
  const LABEL_ONLY = /\b(Registration|Register|RSVP|Link|Form)\s*:\s*$/im; // "Registration:" whose link was taken out
  for (const u of otherLinks || []) {
    if (text.includes(u)) continue;
    text = LABEL_ONLY.test(text) ? text.replace(LABEL_ONLY, (m) => `${m} ${u}`) : `${text}\n${u}`;
  }
  return text.trim().slice(0, 4000);
}

// ---------- WhatsApp timestamps ----------
// Copying several WhatsApp messages adds a header to each one. The first header tells us the day the
// message was received; the headers themselves are removed so their time is not read as the meeting time.
const CHAT_HEADER_RE = /^\s*(?:\[(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4}),?\s+(\d{1,2})[:.](\d{2})(?:[:.]\d{2})?\s*([ap]\.?\s?m\.?)?\]\s*|(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4}),\s+(\d{1,2})[:.](\d{2})\s*([ap]\.?\s?m\.?)?\s+-\s+)([^:\n]{1,60}):\s?/gim;
function stripChatHeaders(text) {
  let received = null;
  const out = text.replace(CHAT_HEADER_RE, (...g) => {
    if (!received) {
      const [d, mo, yr] = g[1] ? [g[1], g[2], g[3]] : [g[7], g[8], g[9]];
      const y = yr.length === 2 ? 2000 + Number(yr) : Number(yr);
      if (validDate(y, Number(mo) - 1, Number(d))) received = { y, m: Number(mo) - 1, d: Number(d) };
    }
    return '';
  });
  return { text: out, received };
}
// "Discussion on X, Thursday 12 PM, CEO Office": a line that mixes words with a comma-separated date/time part
// is split into one line per part, so the title, time and venue are found as if typed on separate lines.
// A bare year after a comma stays with the date before it ("December 24, 2026").
function splitCommaLine(line) {
  if (!line.includes(',') || isNameList(line)) return line;
  const parts = [];
  for (const raw of line.split(',')) {
    const p = raw.trim();
    if (!p) continue;
    if (/^\d{4}\b/.test(p) && parts.length) parts[parts.length - 1] += ', ' + p; else parts.push(p);
  }
  if (parts.length < 2) return line;
  // only short, chat-style lines, and only when one part is a time on its own ("12 PM", "Thursday 3:30 pm")
  if (line.length > 120 || isProse(line)) return line;
  const pureWhen = parts.filter((p) => meaningfulRest(removeDateTime(p)).length === 0 && /\d\s*(a\.?\s?m|p\.?\s?m|hrs?)\b|\d[:.]\d{2}/i.test(p));
  const hasWords = parts.some((p) => meaningfulRest(removeDateTime(p)).replace(/\s/g, '').length >= 3);
  if (pureWhen.length && hasWords) return parts.join('\n');
  // "Budget review tomorrow 11 am, Committee Room": a short place after the comma is the venue
  const last = parts[parts.length - 1];
  const hasTime = /\d\s*(a\.?\s?m|p\.?\s?m|hrs?)\b|\d[:.]\d{2}/i.test(line);
  if (hasTime && parts.length >= 2 && LOCATION_RE.test(last) && last.split(/\s+/).length <= 5 && !/\d\s*(a\.?\s?m|p\.?\s?m)\b/i.test(last)) {
    return parts.slice(0, -1).join(', ') + '\n' + last;
  }
  return line;
}
function fmtParts(p) { return `${String(p.d).padStart(2, '0')}-${String(p.m + 1).padStart(2, '0')}-${p.y}`; }

// ---------- main ----------
/**
 * opts.ref       Date the message was received (used for "tomorrow" and missing years)
 * opts.allowAllDay  if a date is found but no time, return an all-day event instead of 'incomplete'
 *                  (used for documents such as invitation letters)
 */
function parse(rawText, opts = {}) {
  const refDate = opts.ref instanceof Date ? opts.ref : new Date();
  let ref = istParts(refDate);
  const chat = stripChatHeaders(normalise(rawText));
  const text = chat.text;
  // the WhatsApp timestamp says when the message arrived, unless the person set that date by hand
  let receivedFrom = opts.receivedSetByUser ? 'user' : 'today';
  if (chat.received && !opts.receivedSetByUser) { ref = chat.received; receivedFrom = 'whatsapp'; }
  const links = text.match(URL_RE) || [];
  const link = links.find((u) => platformOf(u)) || null;
  const otherLinks = links.filter((u) => u !== link && !/printmessage|mail\.google\.com|email\.gov\.in/i.test(u));
  // drop email header lines (sender, recipients, "sent" time) before reading anything
  const noUrl = stripFormatting(text.replace(URL_RE, ' '))
    .split('\n').filter((l) => !isHeaderLine(l.trim()))
    // "4:00pm onwards", "3 pm sharp": the word says nothing more than the time
    .map((l) => l.replace(/((?:\d\s*(?:a\.?\s?m|p\.?\s?m|hrs?)\.?)|\d[:.]\d{2})\s*(onwards?|sharp)\b/gi, '$1'))
    .map(splitCommaLine).map(dropOldDate).join('\n');

  const withoutPrefix = noUrl.split('\n').map((l) => l.replace(CHANGE_PREFIX_RE, '')).join('\n');
  if (CHANGE_WORDS.test(withoutPrefix)) {
    // a cancellation: say which meeting, so the page can offer to cancel the invite sent for it
    if (CANCEL_RE.test(withoutPrefix)) {
      const first = withoutPrefix.split('\n').map((l) => l.trim()).find((l) => l && !GREETING_RE.test(l)) || '';
      let t = first.replace(/^\s*(?:cancel+ed|cancel+ation|called off)\s*[:\-–]\s*/i, '')
        .replace(/\s*[-–,:]?\s*\(?\b(?:is|has been|have been|stands|stand|now|hereby|is hereby)?\s*(?:cancel+ed|called off)\b.*$/i, '');
      t = removeDateTime(t).replace(/\s+/g, ' ').trim()
        .replace(/^(?:the\s+)?(?:meeting|vc|call|session)\s+(?:on|of|for|regarding|about)\s+/i, '')
        .replace(/\s+(?:scheduled|fixed|planned|to be held|which was scheduled)(?:\s+(?:for|on|at))?\s*$/i, '');
      t = cleanTitle(cleanTitle(t).replace(/\s+(?:scheduled|fixed|planned|to be held)(?:\s+(?:for|on|at))?\s*$/i, ''))
        .replace(/^the\s+/i, '').replace(/^(\S+\s+\S+.*?)\s+(?:meeting|vc|call)$/i, '$1'); // "Review meeting" stays whole
      return { status: 'change', cancel: true, title: t || null, reason: 'Message says the meeting is cancelled' };
    }
    return { status: 'change', reason: 'Message mentions a reschedule or cancellation' };
  }

  let dateHit = findDate(noUrl, ref).first;
  const afterDate = dateHit ? noUrl.slice(0, dateHit.index) + ' ' + noUrl.slice(dateHit.index + dateHit.length) : noUrl;
  // remove any other numeric dates so they are not read as times
  const timeHit = findTime(afterDate.replace(/\b\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}\b/g, ' '));
  const allDay = Boolean(dateHit && !timeHit && opts.allowAllDay);

  const received = { date: `${ref.y}-${String(ref.m + 1).padStart(2, '0')}-${String(ref.d).padStart(2, '0')}`, from: receivedFrom };
  // a time but no date: still read the title, time and venue, and leave the date for the person to fill in
  let noDate = false;
  if (!dateHit && timeHit && TITLE_WORDS.test(noUrl)) {
    noDate = true;
    dateHit = { d: ref.d, m: ref.m, y: ref.y, index: 0, length: 0 };
  }
  if (!dateHit || (!timeHit && !allDay)) {
    const looksLikeInvite = TITLE_WORDS.test(noUrl) && (dateHit || timeHit || link);
    return looksLikeInvite
      ? { status: 'incomplete', reason: !dateHit && !timeHit ? 'No date or time found' : (!dateHit ? 'No date found' : 'No time found'), hasDate: Boolean(dateHit), hasTime: Boolean(timeHit), received }
      : { status: 'none', hasDate: Boolean(dateHit), hasTime: Boolean(timeHit), received };
  }

  const warnings = [];
  const weekday = findWeekday(noUrl);
  let y = dateHit.y;
  if (y == null) y = resolveYear(dateHit.m, dateHit.d, weekday, ref);
  else if (weekday != null && !dateHit.relative && weekdayOf(y, dateHit.m, dateHit.d) !== weekday) {
    warnings.push('Weekday in the message does not match the date; the date was used');
  }
  if (y == null || !validDate(y, dateHit.m, dateHit.d)) return { status: 'incomplete', reason: 'Date is not valid', received };
  const fromWhen = receivedFrom === 'whatsapp' ? 'the WhatsApp timestamp' : 'the day the message was received';
  if (noDate) {
    // nothing to say about the date: the page asks for it
  } else if (dateHit.weekdayOnly) {
    warnings.push(`"${dateHit.word}" taken as ${WEEKDAY_NAMES[weekdayOf(y, dateHit.m, dateHit.d)]} ${fmtParts({ y, m: dateHit.m, d: dateHit.d })}, counted from ${fmtParts(ref)} (${fromWhen}). If the message came on another day, change "Message received".`);
  } else if (dateHit.relative) {
    warnings.push(`"${dateHit.word}" counted from ${fmtParts(ref)} (${fromWhen}). If the message came on another day, change "Message received".`);
  } else {
    const rel = findDate(noUrl, ref).relative.find((r) => r.d !== dateHit.d || r.m !== dateHit.m || r.y !== y);
    if (rel) warnings.push(`The message says "${rel.word}" (${fmtParts(rel)} counted from ${fmtParts(ref)}) but also gives the date ${fmtParts({ y, m: dateHit.m, d: dateHit.d })}. The written date was used; please check.`);
  }

  let start, end;
  if (allDay) {
    start = istToDate(y, dateHit.m, dateHit.d, 0, 0);
    end = istToDate(y, dateHit.m, dateHit.d + 1, 0, 0);
    warnings.push('No time found; added as an all-day event');
  } else {
    start = istToDate(y, dateHit.m, dateHit.d, Math.floor(timeHit.start / 60), timeHit.start % 60);
    end = istToDate(y, dateHit.m, dateHit.d, Math.floor(timeHit.end / 60), timeHit.end % 60);
    if (timeHit.guessed) warnings.push('The time has no am or pm: guessed, please check');
    if (!timeHit.explicitEnd) warnings.push('No end time given; set to 1 hour');
    if (timeHit.agenda) warnings.push('Times taken from the agenda (first to last session)');
  }

  // Lines: title, location, attendees, other notes
  const lines = noUrl.split('\n').map((l) => l.trim()).filter(Boolean);
  const names = namesBlock(lines);
  let title = null;
  let titleIdx = -1;
  const subj = lines.findIndex((l) => /^\s*(subject|sub)\s*[:\-]/i.test(l));
  if (subj >= 0) { title = cleanTitle(lines[subj]); titleIdx = subj; }
  let titleDerived = false;
  if (!title) {
    const cands = [];
    // an agenda: the title comes from above the first session ("Agenda"), never from a session row
    const firstRow = timeHit && timeHit.agenda
      ? lines.findIndex((l) => RANGE_LINE_RE.test(l) || /^\s*\d{1,2}[:.]\d{2}\s*(?:a\.?\s?m|p\.?\s?m|hrs?)?\b/i.test(l)) : -1;
    const lastLine = firstRow > 0 ? firstRow : lines.length;
    for (let i = 0; i < lastLine && cands.length < 6; i++) {
      const l = lines[i];
      if (TABLE_HEADER_RE.test(l)) continue;
      if (GREETING_RE.test(l) || (names && i >= names.from && i < names.to) || isNameList(l) || DETAIL_LABEL_RE.test(l) || PLATFORM_LINE_RE.test(l)) continue;
      const rest = removeDateTime(l);
      if (meaningfulRest(rest).replace(/\s/g, '').length < 3) continue;
      cands.push({ i, rest: rest.trim(), prose: isProse(l) || l.length > 90 });
    }
    // prefer a short line that says what the event is ("Meeting...", "Invitation to..."), then any short line;
    // a long sentence is turned into a short title
    // a short line that names a place ("Conference Room", "Committee Hall") is the venue, not the title,
    // unless nothing else is left
    const placeOnly = (c) => LOCATION_RE.test(c.rest) && c.rest.split(/\s+/).length <= 4 && !/\b(meeting|review|discussion|call|session|sync|workshop|training|presentation|interview)\b/i.test(c.rest);
    const pick = cands.find((c) => !c.prose && !placeOnly(c) && TITLE_WORDS.test(c.rest)) || cands.find((c) => !c.prose && !placeOnly(c)) || cands.find((c) => !c.prose) || cands[0];
    if (pick) {
      if (pick.prose) {
        title = cleanTitle(titleFromProse(pick.rest));
        titleDerived = title !== cleanTitle(pick.rest);
      } else title = cleanTitle(pick.rest);
      titleIdx = pick.i;
    }
  }
  if (!title) title = 'Meeting';
  // one-line invites: "... in Main Conference Room" -> move the venue out of the title
  let inlineVenue = null;
  const iv = title.match(/^(.{6,}?)\s+(?:in|at|venue)\s*[:\-]?\s+(.+)$/i);
  if (iv && LOCATION_RE.test(iv[2]) && !isProse(iv[2])) { title = cleanTitle(iv[1]); inlineVenue = cleanLocation(iv[2]); }
  // "Review of PQ Platform O/o P&CEO": the office at the end of a title is the venue
  const oo = !inlineVenue && title.match(/^(.{6,}?)[\s,\-–]+((?:in\s+|at\s+)?(?:the\s+)?(?:O\/o|Office of)\s+.+)$/i);
  if (oo) { title = cleanTitle(oo[1]); inlineVenue = cleanLocation(oo[2].replace(/^(in|at)\s+(the\s+)?/i, '')); }
  if (title.length > 150) title = title.slice(0, 147) + '...';

  const locParts = []; // { text, tier }: 3 = labelled "Venue:", 2 = "at <place>" in a sentence, 1 = a line naming a place
  const attendees = [];
  const others = [];
  if (names) attendees.push(lines.slice(names.from, names.to).join(', '));
  lines.forEach((l, i) => {
    if ((i === titleIdx && !titleDerived) || GREETING_RE.test(l) || PLATFORM_LINE_RE.test(l) || (names && i >= names.from && i < names.to)) return;
    if (i === titleIdx && titleDerived) { others.push(l); return; }
    if (DETAIL_LABEL_RE.test(l) && !/^\s*(venue|location|place|address|participants|attendees|members)\b/i.test(l)) {
      if (meaningfulRest(removeDateTime(l)).length && !/^\s*(date|time|timing|day|when|join(ing)?(\s*link)?|link|url|meeting\s*link)\b/i.test(l)) others.push(l);
      return;
    }
    const rest = removeDateTime(l);
    if (meaningfulRest(rest).length === 0) return;
    const labelled = l.match(/^\s*(venue|location|place|address)\s*[:\-]\s*(.+)$/i);
    if (labelled) { locParts.push({ text: cleanLocation(labelled[2]), tier: 3 }); return; }
    const agendaRow = AGENDA_ROW_RE.test(l);
    if (isNameList(l)) { attendees.push(l.trim().replace(/[.;]+$/, '')); return; }
    const honorifics = (l.match(HONORIFIC_RE) || []).length;
    if (/^(attendees|participants|members)\s*[:\-]/i.test(l) || (honorifics >= 2 && !LOCATION_RE.test(l) && !isProse(l) && !agendaRow) || (honorifics >= 1 && /^(ms|mr|mrs|dr|shri|smt|prof|sh)\.?\s/i.test(l) && !LOCATION_RE.test(l) && !isProse(l) && !agendaRow)) {
      attendees.push(l.replace(/^(attendees|participants|members)\s*[:\-]\s*/i, '')); return;
    }
    if (LOCATION_RE.test(l) && !agendaRow) {
      if (!isProse(l)) { locParts.push({ text: cleanLocation(rest), tier: 1 }); return; }
      const v = venuePhrase(l);
      if (v) locParts.push({ text: cleanLocation(v), tier: 2 });
    }
    others.push(l);
  });
  if (inlineVenue) locParts.unshift({ text: inlineVenue, tier: 1 });
  if (!locParts.length && !link && others.length && others[0].length <= 80 && lines.length <= 8 && !DETAIL_LABEL_RE.test(others[0]) && !isProse(others[0])) locParts.push({ text: cleanLocation(others.shift()), tier: 1 });

  // use only the strongest kind of venue evidence found, then keep the most specific wording
  const topTier = Math.max(0, ...locParts.map((p) => p.tier));
  const uniq = locParts.filter((p) => p.tier === topTier && p.text).map((p) => p.text).filter((p, i, a) => !a.some((q, j) => j !== i && q.toLowerCase().includes(p.toLowerCase()) && (q.length > p.length || j < i)));
  const physical = uniq.join(', ') || null;
  return {
    status: noDate ? 'incomplete' : 'ok',
    endGiven: Boolean(!allDay && timeHit && timeHit.explicitEnd),
    // how the date was found: 'written' (24 December), 'relative' (today, tomorrow), 'weekday' (Thursday), 'none'
    dateKind: noDate ? 'none' : dateHit.weekdayOnly ? 'weekday' : dateHit.relative ? 'relative' : 'written',
    ...(noDate ? { reason: 'No date found', noDate: true } : {}),
    title,
    start,
    end,
    allDay,
    location: physical || link || null,
    physicalLocation: physical,
    link,
    otherLinks,
    platform: platformOf(link),
    attendees: attendees.map(withRoles).join('; ') || null,
    notes: others,
    // everything not placed in another field, for the Description box
    description: describeOthers(others, otherLinks),
    received,
    warnings,
  };
}

// Formatting helpers used for notes and the settings page
function fmtIST(date) {
  const t = new Date(date.getTime() + IST_OFFSET_MIN * 60000);
  const p = (n) => String(n).padStart(2, '0');
  return {
    date: `${p(t.getUTCDate())}-${p(t.getUTCMonth() + 1)}-${t.getUTCFullYear()}`,
    time: `${p(t.getUTCHours())}:${p(t.getUTCMinutes())}`,
    weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][t.getUTCDay()],
    iso: `${t.getUTCFullYear()}-${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())}T${p(t.getUTCHours())}:${p(t.getUTCMinutes())}:00+05:30`,
  };
}
function describeWhen(start, end, allDay) {
  const s = fmtIST(start), e = fmtIST(end);
  if (allDay) return `${s.weekday} ${s.date}, all day`;
  return `${s.weekday} ${s.date}, ${s.time}–${e.time} IST`;
}

/**
 * A numbered list of meetings ("1. Budget review 11 am", "2) PQ review @4 pm") -> one text per item.
 * Lines above the list (a date like "23/12/26", "Meetings tomorrow:") go with every item.
 * Returns [text] unchanged unless there are 2+ numbered items that each have a time.
 */
function splitNumbered(text) {
  const lines = String(text || '').replace(/[\u200c\u200d\u2060\ufeff]/g, '').split(/\r?\n/);
  const ITEM = /^\s*\d{1,2}\s*[.)]\s+\S/;
  const starts = lines.map((l, i) => (ITEM.test(l) ? i : -1)).filter((i) => i >= 0);
  if (starts.length < 2) return [text];
  const head = lines.slice(0, starts[0]).join('\n').trim();
  const items = starts.map((st, k) => lines.slice(st, k + 1 < starts.length ? starts[k + 1] : lines.length).join('\n').trim());
  const HAS_TIME = /\d\s*(?:a\.?\s?m|p\.?\s?m|hrs?)\b|\b\d{1,2}[:.]\d{2}\b|\bnoon\b/i;
  if (!items.every((t) => HAS_TIME.test(t))) return [text];
  return items.map((t) => (head ? head + '\n' + t : t));
}

/**
 * The date and time in a short reply ("Moved to 5 pm", "Shifted to tomorrow 11 am", "Postponed to 30 December 4 pm").
 * received: when the reply came (Date). Returns { date: 'YYYY-MM-DD' | null, dateKind, start: 'HH:MM' | null,
 * end: 'HH:MM' | null, endGiven } — null parts were not in the reply.
 */
// "rescheduled from 28-12-2026 to Wednesday, 30-12-2026": the date after "to" is the meeting's; the one after "from"
// is the old one. Only when the text says it moved (a plain "workshop 28 to 30 Dec" is a range, left alone).
const MOVED_WORDS_RE = /\b(re-?schedul\w*|moved|shifted|postponed|preponed|deferred|changed|advanced)\b/i;
function dropOldDate(text) {
  if (!MOVED_WORDS_RE.test(text)) return text;
  return String(text)
    .replace(/\bfrom\s+([^\n]{4,40}?)\s+(?=to\b)/gi, (m, old) => (/\d|\b(today|tomorrow|mon|tue|wed|thu|fri|sat|sun)/i.test(old) ? '' : m))
    .replace(/\binstead of\s+[^\n,.;]{4,40}/gi, ' ');
}

function findWhen(text, received) {
  const clean = dropOldDate(stripFormatting(normalise(String(text || ''))).replace(URL_RE, ' '));
  const ref = istParts(received || new Date());
  const hit = findDate(clean, ref).first;
  let date = null, dateKind = 'none';
  if (hit) {
    const y = hit.y != null ? hit.y : resolveYear(hit.m, hit.d, null, ref);
    if (validDate(y, hit.m, hit.d)) {
      date = `${y}-${String(hit.m + 1).padStart(2, '0')}-${String(hit.d).padStart(2, '0')}`;
      dateKind = hit.weekdayOnly ? 'weekday' : hit.relative ? 'relative' : 'written';
    }
  }
  const t = findTime(clean);
  const hm = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
  return { date, dateKind, start: t ? hm(t.start) : null, end: t && t.explicitEnd ? hm(t.end) : null, endGiven: Boolean(t && t.explicitEnd) };
}

module.exports = { splitNumbered, parse, fmtIST, describeWhen, istToDate, findWhen, dropOldDate };
