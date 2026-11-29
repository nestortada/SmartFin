// TEMPORARY probe generator: copies subscriptionAtomicityPhase4.test.ts and, after the maintenance run settles, prints
// the number of statements inside each BEGIN..COMMIT/ROLLBACK of the trace. The probe file is deleted after measuring.
const fs = require('fs');
const [src, out] = process.argv.slice(2);
let s = fs.readFileSync(src, 'utf8').replace(/\r\n/g, '\n');
const anchor = 'expect(await first).toBe(true); expect(await second).toBe(true); await screen; await reader;';
if (!s.includes(anchor)) throw Error('anchor missing');
const probe = String.raw`
    { const sizes: number[] = []; let open = -1;
      for (const entry of f.trace as Array<{ sql: string }>) {
        if (/^\s*BEGIN/i.test(entry.sql)) open = 0;
        else if (/^\s*(COMMIT|ROLLBACK)/i.test(entry.sql)) { if (open >= 0) sizes.push(open); open = -1; }
        else if (open >= 0) open += 1;
      }
      process.stdout.write('TXSIZES ' + JSON.stringify({ transactions: sizes.length, max: Math.max(...sizes), sizes }) + '\n'); }`;
s = s.replace(anchor, anchor + probe);
// Avoid writing the phase evidence from the probe.
s = s.replace(/afterAll\(\(\) => writeFileSync\([^\n]*\n/, '\n');
fs.writeFileSync(out, s);
