// TEMPORARY probe generator: dumps the full ordered trace (one JSON entry per line) to $TRACE_OUT after the maintenance
// run, so the original helper and the prototype can be diffed statement by statement. Probe deleted after use.
const fs = require('fs');
const [src, out] = process.argv.slice(2);
let s = fs.readFileSync(src, 'utf8').replace(/\r\n/g, '\n');
const anchor = 'expect(await first).toBe(true); expect(await second).toBe(true); await screen; await reader;';
if (!s.includes(anchor)) throw Error('anchor missing');
const probe = String.raw`
    { const entries = f.trace as Array<{ sql: string; values?: unknown; outcome?: unknown; executed?: unknown }>;
      const lines = entries.map(e => JSON.stringify([e.sql, e.values, e.outcome, e.executed]));
      require('node:fs').writeFileSync(String(process.env.TRACE_OUT), lines.join('\n') + '\n'); }`;
s = s.replace(anchor, anchor + probe);
s = s.replace(/afterAll\(\(\) => writeFileSync\([^\n]*\n/, '\n');
fs.writeFileSync(out, s);
