'use strict';
/**
 * Writes docs/test-cases.txt: every message the tests read, and what Nimantran picked out of it.
 * Run: npm run test-cases
 * It runs the normal tests with the reader watched; only messages read by a test itself, or by the page's
 * "read" step during a test, are listed (not the reader's own internal tries).
 */
const path = require('path');
const fs = require('fs');
const Module = require('module');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'test-cases.txt');
const { execFileSync } = require('child_process');
const os = require('os');

if (require.main === module) writeFile();
else record();

// ---------- recorder: loaded into each test file's process ----------
function record() {
const LOG = process.env.NIMANTRAN_CASES;
let current = '(outside a test)';

// 1. note the name of the test that is running
const realLoad = Module._load;
Module._load = function (request, parent, isMain) {
  const mod = realLoad.apply(this, arguments);
  if (request === 'node:test') {
    const wrap = (fn) => function (name, ...rest) {
      const body = rest.find((x) => typeof x === 'function');
      const opts = rest.filter((x) => typeof x !== 'function');
      return fn.call(this, name, ...opts, async (...a) => { current = name; return body(...a); });
    };
    const t = wrap(mod);
    Object.assign(t, mod);
    return t;
  }
  return mod;
};

// 2. watch the reader
const parser = require(path.join(ROOT, 'src', 'parser'));
const realParse = parser.parse;
parser.parse = function (text, opts = {}) {
  const r = realParse(text, opts);
  const caller = (new Error().stack.split('\n')[2] || '');
  if (/[\/\\]test[\/\\]|[\/\\]server\.js/.test(caller)) {
    fs.appendFileSync(LOG, JSON.stringify({ file: path.basename(process.argv[1] || ''), test: current, text,
      ref: opts.ref instanceof Date ? opts.ref.toISOString() : null, r }) + '\n');
  }
  return r;
};
}

// ---------- writer: runs every test file with the recorder, then writes the text file ----------
function writeFile() {
  const LOG = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nimantran-cases-')), 'cases.jsonl');
  fs.writeFileSync(LOG, '');
  const files = fs.readdirSync(path.join(ROOT, 'test')).filter((f) => f.endsWith('.test.js')).sort();
  for (const f of files) {
    try {
      execFileSync(process.execPath, ['--require', __filename, path.join(ROOT, 'test', f)],
        { cwd: ROOT, env: { ...process.env, NIMANTRAN_CASES: LOG }, stdio: 'ignore' });
    } catch { console.error(`Some tests in ${f} failed; their cases are still listed.`); }
  }
  const cases = fs.readFileSync(LOG, 'utf8').split('\n').filter(Boolean).map((l) => {
    const c = JSON.parse(l);
    for (const k of ['start', 'end']) if (c.r[k]) c.r[k] = new Date(c.r[k]);
    return c;
  });
  const { fmtIST } = require(path.join(ROOT, 'src', 'parser'));
  const istDay = (d) => { const t = fmtIST(d); return `${t.weekday} ${t.date}`; };
  const seen = new Set();
  const blocks = [];
  for (const c of cases) {
    const ref = c.ref ? new Date(c.ref) : null;
    const key = `${c.text}\u0000${ref ? ref.toISOString().slice(0, 10) : ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const r = c.r;
    const n = blocks.length + 1;
    const line = '='.repeat(50);
    const rows = [['Status', r.status + (r.reason ? ` (${r.reason})` : '')]];
    if (r.cancel) rows.push(['Cancels', r.title ? `the sent invite titled "${r.title}"` : '(no title found)']);
    else if (r.start) {
      rows.push(['Title', r.title]);
      rows.push(['Date', r.noDate ? '(none found)' : istDay(r.start)]);
      rows.push(['Start', r.allDay ? '-' : fmtIST(r.start).time]);
      rows.push(['End', r.allDay ? '-' : fmtIST(r.end).time]);
      rows.push(['All-day', r.allDay ? 'yes' : 'no']);
      rows.push(['Venue', r.physicalLocation || '(none)']);
      rows.push(['Online link', r.link || '(none)']);
      rows.push(['Participants', r.attendees || '(none)']);
      rows.push(['Description', r.description || '(none)']);
      rows.push(['Notes', (r.warnings && r.warnings.length) ? r.warnings.join('\n') : '(none)']);
    }
    const out = rows.map(([k, v]) => {
      const [first, ...more] = String(v).split('\n');
      return `  ${k.padEnd(13)}: ${first}` + more.map((m) => `\n${' '.repeat(17)}${m}`).join('');
    }).join('\n');
    blocks.push(`${line}\nTest case ${n}: ${c.test}\n${line}\n` +
      `Message received: ${ref ? fmtIST(ref).date : 'the day the test runs'}\n\n` +
      `Input:\n${'-'.repeat(50)}\n${String(c.text).replace(/\s+$/, '')}\n${'-'.repeat(50)}\n\nOutput:\n${out}\n`);
  }
  const head = `Nimantran ${require(path.join(ROOT, 'package.json')).version}: what it reads from each test message\n` +
    `Made by "npm run test-cases". All names, email IDs, links and places are made up.\n` +
    `Times are India Standard Time (IST).\n\n`;
  fs.writeFileSync(OUT, head + blocks.join('\n'));
  console.log(`Wrote ${blocks.length} test cases to ${path.relative(ROOT, OUT)}`);
}
