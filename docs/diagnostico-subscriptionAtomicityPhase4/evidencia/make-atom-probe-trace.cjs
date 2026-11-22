// TEMPORARY probe generator: like make-atom-probe.cjs, plus a SHA-256 of the full ordered trace (sql, values, outcome,
// executed) so the original helper and the prototype can be compared statement by statement. Probe deleted after use.
const fs = require('fs');
const [src, out] = process.argv.slice(2);
let s = fs.readFileSync(src, 'utf8').replace(/\r\n/g, '\n');
const anchor = 'expect(await first).toBe(true); expect(await second).toBe(true); await screen; await reader;';
if (!s.includes(anchor)) throw Error('anchor missing');
const probe = String.raw`
    { const sizes: number[] = []; let open = -1;
      const entries = f.trace as Array<{ sql: string; values?: unknown; outcome?: unknown; executed?: unknown }>;
      for (const entry of entries) {
        if (/^\s*BEGIN/i.test(entry.sql)) open = 0;
        else if (/^\s*(COMMIT|ROLLBACK)/i.test(entry.sql)) { if (open >= 0) sizes.push(open); open = -1; }
        else if (open >= 0) open += 1;
      }
      const digest = require('node:crypto').createHash('sha256')
        .update(JSON.stringify(entries.map(e => [e.sql, e.values, e.outcome, e.executed]))).digest('hex');
      process.stdout.write('TRACESHA ' + digest + ' entries ' + entries.length + '\n');
      process.stdout.write('TXSIZES ' + JSON.stringify({ transactions: sizes.length, max: Math.max(...sizes), sizes }) + '\n'); }`;
s = s.replace(anchor, anchor + probe);
s = s.replace(/afterAll\(\(\) => writeFileSync\([^\n]*\n/, '\n');
fs.writeFileSync(out, s);
