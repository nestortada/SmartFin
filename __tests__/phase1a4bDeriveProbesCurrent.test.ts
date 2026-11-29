// Integrity before migrations (closing): the current generator of the 1a.4B probes stays in sync with the approved
// classifier. scripts/phase1a4b/derive-probes-current.cjs runs the frozen r5 generator (derive-probes.cjs, pinned by the r5
// inventory) in memory and applies the attempt 7 delta (third Android spelling, API 35 AOSP). Output only under the OS
// temporary directory; the approved classifier is only read.
export {};

type Bytes = Uint8Array & { length: number; toString: (encoding?: 'utf8') => string };
const fs = require('node:fs') as {
  readFileSync: { (file: string): Bytes; (file: string, encoding: 'utf8'): string };
  mkdtempSync: (prefix: string) => string;
  rmSync: (target: string, options: { recursive: boolean; force: boolean }) => void;
};
const { tmpdir } = require('node:os') as { tmpdir: () => string };
const path = require('node:path') as { join: (...parts: string[]) => string };
const crypto = require('node:crypto') as { createHash: (a: string) => { update: (d: string | Uint8Array) => { digest: (e: 'hex') => string } } };
const { spawnSync } = require('node:child_process') as {
  spawnSync: (command: string, args: string[], options: { encoding: 'utf8' }) => { status: number | null; stderr: string };
};
const { execPath } = require('node:process') as { execPath: string };
const generator = require('../scripts/phase1a4b/derive-probes-current.cjs') as {
  generate: (version: 'r5' | 'current') => string;
  EXPECTED: { r5: string; current: string };
};

const sha256 = (bytes: string | Uint8Array) => crypto.createHash('sha256').update(bytes).digest('hex');
const CLI = 'scripts/phase1a4b/derive-probes-current.cjs';
const APPROVED = 'scripts/phase1a4b/phase1a3bProbes.ts';
const APPROVED_SHA256 = '6d2fb7ed87317e7653f697a19a5e89e51065e99b4824dcaf6f83b5044bda3495';
const R5_SHA256 = '508a88e5dc97265eec2b488d9e47dcf5c7852736dc742ad2d18f395fafb53b26';
const BASELINE = 'docs/validacion-integridad-migraciones/android/attempt7/baseline/phase1a3bProbes.attempt6.ts.txt';
const R5_INVENTORY = 'docs/validacion-fase1a4b/r5/authorization/inputs.sha256.json';
const AOSP_LINE = "  { code: ' (code 1 SQLITE_ERROR): , while compiling: ', suffix: '' }, // API 35 (AOSP emulator, integrity attempt 6)";
const r5Inventory = () => JSON.parse(fs.readFileSync(R5_INVENTORY, 'utf8')) as { sources: Record<string, string> };

describe('1a.4B probes — current generator in sync with the approved classifier', () => {
  test('the current generation is byte for byte the approved classifier (attempt 7)', () => {
    const generated = generator.generate('current');
    expect(sha256(generated)).toBe(APPROVED_SHA256);
    expect(generator.EXPECTED.current).toBe(APPROVED_SHA256);
    // Same SHA-256 as the file's own bytes: byte for byte equal (no line-ending or encoding difference).
    expect(sha256(fs.readFileSync(APPROVED))).toBe(sha256(generated));
  });

  test('the r5 generation is reproduced unchanged (historical version, also the attempt 6 classifier)', () => {
    const r5 = generator.generate('r5');
    expect(sha256(r5)).toBe(R5_SHA256);
    expect(sha256(fs.readFileSync(BASELINE))).toBe(sha256(r5));
    expect(r5Inventory().sources[APPROVED]).toBe(R5_SHA256);
  });

  test('the frozen r5 generator is untouched (r5 inventory hash)', () => {
    expect(sha256(fs.readFileSync('scripts/phase1a4b/derive-probes.cjs'))).toBe(r5Inventory().sources['scripts/phase1a4b/derive-probes.cjs']);
  });

  test('the delta from r5 is exactly the third spelling and its two comments; both earlier spellings are kept', () => {
    const before = generator.generate('r5').split('\n');
    const after = generator.generate('current').split('\n');
    expect(after.filter(line => !before.includes(line))).toEqual([
      '/** 1a.4B r5: the observed Android spellings: text between the table name and the statement, and after the statement. */',
      AOSP_LINE,
      ' * Android driver in one of its three observed spellings, with the compiled statement equal to a listed statement for <t>.',
    ]);
    expect(before.filter(line => !after.includes(line))).toEqual([
      '/** 1a.4B r5: the two observed Android spellings: text between the table name and the statement, and after the statement. */',
      ' * Android driver in one of its two observed spellings, with the compiled statement equal to a listed statement for <t>.',
    ]);
    for (const kept of ["  { code: ' (code 1): , while compiling: ', suffix: '' }, // API 24 (r3/r4 emulator)",
      "  { code: ' (Sqlite code 1 SQLITE_ERROR): , while compiling: ', suffix: ', (OS error - 2:No such file or directory)' }, // API 35 (r4 HONOR)"])
      expect(after).toContain(kept);
  });

  test('the command line writes only a new file and refuses the approved classifier or an existing file', () => {
    const dir = fs.mkdtempSync(path.join(tmpdir(), 'sf-derive-current-'));
    try {
      const out = path.join(dir, 'current.ts');
      const ok = spawnSync(execPath, [CLI, '--out', out], { encoding: 'utf8' });
      expect(ok.status).toBe(0);
      expect(sha256(fs.readFileSync(out))).toBe(APPROVED_SHA256);
      const again = spawnSync(execPath, [CLI, '--out', out], { encoding: 'utf8' });
      expect([again.status, /do not overwrite/.test(again.stderr)]).toEqual([1, true]);
      const approvedBefore = sha256(fs.readFileSync(APPROVED));
      const refused = spawnSync(execPath, [CLI, '--out', APPROVED], { encoding: 'utf8' });
      expect([refused.status, /Refusing to write the approved classifier/.test(refused.stderr)]).toEqual([1, true]);
      expect(sha256(fs.readFileSync(APPROVED))).toBe(approvedBefore);
      const r5 = spawnSync(execPath, [CLI, '--version', 'r5', '--out', path.join(dir, 'r5.ts')], { encoding: 'utf8' });
      expect(r5.status).toBe(0);
      expect(sha256(fs.readFileSync(path.join(dir, 'r5.ts')))).toBe(R5_SHA256);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});
