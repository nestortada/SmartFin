// Generates a TEMPORARY instrumented copy of a test file that times each lazy react-native getter on first access.
// Usage: node make-probe.cjs <source test> <probe test> <anchor line>
const fs = require('fs');
const [src, out, anchor] = process.argv.slice(2);
let s = fs.readFileSync(src, 'utf8').replace(/\r\n/g, '\n');
const probe = String.raw`
// TEMPORARY PROBE (deleted after measuring)
const __rn = require('react-native'); const __log: Array<[string, number, string]> = []; let __current = 'module-load';
for (const k of Object.keys(__rn)) { const d = Object.getOwnPropertyDescriptor(__rn, k); if (!d || !d.get || !d.configurable) continue;
  let done = false; Object.defineProperty(__rn, k, { configurable: true, enumerable: d.enumerable, get() { if (done) return d.get!.call(this); done = true; const t = performance.now(); const v = d.get!.call(this); __log.push([k, Math.round(performance.now() - t), __current]); return v; } }); }
beforeEach(() => { __current = expect.getState().currentTestName ?? '?'; });
afterAll(() => { const by: Record<string, number> = {}; for (const [, ms, t] of __log) by[t.slice(0, 40)] = (by[t.slice(0, 40)] ?? 0) + ms; process.stdout.write('LAZY ' + JSON.stringify(__log.filter(x => x[1] >= 5).map(x => [x[0], x[1], x[2].slice(0, 30)])) + '\nLAZYSUM ' + JSON.stringify(by) + '\n'); });
`;
if (!s.includes(anchor)) throw Error('anchor missing');
s = s.replace(anchor, probe + anchor);
fs.writeFileSync(out, s);
