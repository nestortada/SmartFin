// Integrity before migrations (closing): positive and negative tests of the attempt 7 consolidator
// (scripts/integrity/r1/attempt7/consolidate-attempt7.cjs). The positive case reads the real Android evidence (read only) and
// must equal the recorded consolidation v2; each negative alters one file in memory (injected file access) and must be refused
// for exactly that reason. A no-op alteration (control) shows the injection itself causes no refusal.
export {};

type Bytes = Uint8Array & { toString: (encoding?: 'utf8') => string };
type Content = string | Bytes;
const fs = require('node:fs') as {
  existsSync: (file: string) => boolean;
  readFileSync: { (file: string): Bytes; (file: string, encoding: 'utf8'): string };
};
type Io = { exists: (file: string) => boolean; read: (file: string) => Content };
type Group = { apk: string; campaigns: number; passed: number; cases: number };
type Groups = { targeted: Group; performance: Group; c3aHotJournalPair: Group; c3a: Group; regressions1a4b: Group };
type Platform = {
  uniqueCampaigns: number; totalCases: number; groups: Groups; lockVerdict: { approved: boolean };
  matrix: { campaign: string; folder: string; apk: string; cases: number; ok: boolean }[];
};
type Consolidation = { approved: boolean; problems: string[]; api24: Platform; api35: Platform; at: string | undefined };
const { consolidate, LISTS, BASE } = require('../scripts/integrity/r1/attempt7/consolidate-attempt7.cjs') as {
  consolidate: (options?: { io?: Io; lists?: Record<string, string[]> }) => Consolidation;
  LISTS: Record<string, string[]>;
  BASE: string;
};

const real: Io = { exists: file => fs.existsSync(file), read: file => fs.readFileSync(file) };
/** Real file access with one file replaced (transform of its text) or hidden (null). */
function altered(relative: string, change: ((text: string) => string) | null): Io {
  const target = BASE + relative;
  expect(fs.existsSync(target)).toBe(true); // the altered file must exist, so a mistyped path cannot pass silently
  return {
    exists: file => (file === target && change === null ? false : real.exists(file)),
    read: file => {
      if (file !== target) return real.read(file);
      if (change === null) throw Error('hidden: ' + file);
      return change(real.read(file).toString('utf8'));
    },
  };
}
const editJson = (edit: (value: Record<string, any>) => void) => (text: string) => {
  const value = JSON.parse(text.replace(/^﻿/, '')) as Record<string, any>;
  edit(value);
  return JSON.stringify(value);
};
const A6_APK = '6fe5f9045cbdb2b1e560cf132d9beb5b90893416fa752148b7708758b8d9557f';
const A6_ATTESTATION = '7409e3548660f0c6e843c2eec6323606c07d975ebabf31b031927a0c2778c87f';
const GROUP_PROBLEM = /^API (24|35) (targeted|performance|c3aHotJournalPair|c3a|regressions1a4b): (\d+)\/(\d+)$/;

describe('integrity attempt 7 consolidator — positive (real evidence, read only)', () => {
  let record: Consolidation;
  beforeAll(() => { record = consolidate(); });

  test('approved, with no problems, and equal to the recorded consolidation v2 (except its time stamp)', () => {
    expect(record.problems).toEqual([]);
    expect(record.approved).toBe(true);
    const v2 = JSON.parse(fs.readFileSync(BASE + 'attempt7/consolidation-attempt7-v2.json', 'utf8')) as Consolidation;
    expect({ ...record, at: undefined }).toEqual({ ...v2, at: undefined });
  });

  test('95 campaigns and 808 cases per platform (190 and 1,616 in total), each campaign once', () => {
    for (const platform of [record.api24, record.api35]) {
      expect([platform.uniqueCampaigns, platform.totalCases, platform.matrix.length]).toEqual([95, 808, 95]);
      expect(new Set(platform.matrix.map(entry => entry.campaign)).size).toBe(95);
    }
    expect(record.api24.uniqueCampaigns + record.api35.uniqueCampaigns).toBe(190);
    expect(record.api24.totalCases + record.api35.totalCases).toBe(1616);
  });

  test('32 1a.4B regressions and 568 cases per platform; API 35 regressions only from the attempt 7 APK', () => {
    for (const platform of [record.api24, record.api35]) expect([platform.groups.regressions1a4b.campaigns, platform.groups.regressions1a4b.cases]).toEqual([32, 568]);
    expect(record.api35.groups.regressions1a4b.apk).toBe('attempt7');
    expect(record.api35.matrix.filter(entry => entry.apk === 'attempt7').map(entry => entry.folder)).toEqual(new Array(32).fill('attempt7/api35'));
    expect(record.api24.groups.regressions1a4b.apk).toBe('attempt6');
  });

  test('APK per campaign: API 24 targeted 14 from attempt 3 and 6 from attempt 6; everything else attempt 6 except API 35 1a.4B', () => {
    const byApk = (platform: Platform, apk: string) => platform.matrix.filter(entry => entry.apk === apk).length;
    expect([byApk(record.api24, 'attempt3'), byApk(record.api24, 'attempt6'), byApk(record.api24, 'attempt7')]).toEqual([14, 81, 0]);
    expect([byApk(record.api35, 'attempt3'), byApk(record.api35, 'attempt6'), byApk(record.api35, 'attempt7')]).toEqual([0, 63, 32]);
    expect(record.api24.matrix.filter(entry => entry.apk === 'attempt3').every(entry => entry.folder === 'attempt3/api24')).toBe(true);
  });

  test('control: a no-op alteration through the injected file access is still approved', () => {
    const control = consolidate({ io: altered('attempt7/api35/phase1a3b-flows/result.json', editJson(() => undefined)) });
    expect([control.approved, control.problems]).toEqual([true, []]);
  });
});

describe('integrity attempt 7 consolidator — negatives (one altered file each, in memory)', () => {
  // A campaign that is present but not acceptable gives exactly two problems: its own and its group's count (n-1/n).
  test.each([
    ['failed campaign', 'attempt7/api35/phase1a3b-flows/result.json', editJson(v => { v.passed = false; }), 'API 35 regressions1a4b'],
    ['one failed case', 'attempt6/api35/phasec3a-native/result.json', editJson(v => { v.cases[0].passed = false; }), 'API 35 c3a'],
    ['no cases', 'attempt6/api24/phase1a4b-register/result.json', editJson(v => { v.cases = []; }), 'API 24 regressions1a4b'],
    ['wrong API in the result', 'attempt7/api35/phase1a4b-register/result.json', editJson(v => { v.config.api = 24; }), 'API 35 regressions1a4b'],
    ['wrong API in the environment', 'attempt6/api24/phaseint-lock/environment.json', editJson(v => { v.api = '35'; }), 'API 24 targeted'],
    ['wrong APK (attempt 6 APK in an attempt 7 campaign)', 'attempt7/api35/phase1a3b-integrity/environment.json', editJson(v => { v.apkSha256 = A6_APK; }), 'API 35 regressions1a4b'],
    ['wrong attestation', 'attempt3/api24/phaseint-healthy/source-fingerprints.json', (text: string) => text + ' ', 'API 24 targeted'],
    ['result of a different campaign in the folder', 'attempt7/api35/phase1a2-statements/result.json', editJson(v => { v.campaign = 'phase1a2-atomicity-historical'; }), 'API 35 regressions1a4b'],
  ])('%s is refused for that reason only', (_label, relative, change, group) => {
    const record = consolidate({ io: altered(relative, change) });
    expect(record.approved).toBe(false);
    const campaign = relative.split('/').slice(0, 3).join('/');
    expect(record.problems).toHaveLength(2);
    expect(record.problems[0]!.startsWith(campaign + ': ')).toBe(true);
    const match = GROUP_PROBLEM.exec(record.problems[1]!);
    expect(match && `API ${match[1]} ${match[2]}`).toBe(group);
    expect(match && Number(match[3]) + 1).toBe(match && Number(match[4]));
  });

  test('a missing campaign result is refused (one problem: no runner result.json)', () => {
    const record = consolidate({ io: altered('attempt7/api35/phase6a-precision/result.json', null) });
    expect([record.approved, record.problems]).toEqual([false, ['attempt7/api35/phase6a-precision: no runner result.json']]);
  });

  test('attempt 6 API 35 1a.4B evidence presented as attempt 7 is refused (APK and attestation mismatch)', () => {
    const io: Io = {
      exists: real.exists,
      read: file => real.read(file.includes('/attempt7/api35/phase1a4b-guards/') ? file.replace('/attempt7/api35/', '/attempt6/api35/') : file),
    };
    const record = consolidate({ io });
    expect(record.approved).toBe(false);
    expect(record.problems).toHaveLength(2);
    expect(record.problems[0]).toContain('attempt7/api35/phase1a4b-guards: ');
    expect(record.problems[0]).toContain(A6_APK);
    expect(record.problems[0]).toContain(A6_ATTESTATION);
    expect(record.problems[1]).toBe('API 35 regressions1a4b: 31/32');
  });

  test('a campaign counted twice is refused on both platforms', () => {
    const lists = { ...LISTS, c3a: [...(LISTS.c3a ?? []), 'phasec3a-native'] };
    const record = consolidate({ lists });
    expect(record.approved).toBe(false);
    expect(record.problems).toEqual(['API 24: counted twice: phasec3a-native', 'API 35: counted twice: phasec3a-native']);
  });

  test.each([
    ['not approved', editJson(v => { v.approved = false; })],
    ['approved but for another APK', editJson(v => { v.apk = A6_APK; })],
  ])('a phase1a3b-flows verdict %s is refused', (_label, change) => {
    const record = consolidate({ io: altered('attempt7/api35/phase1a3b-flows-verdict.json', change) });
    expect([record.approved, record.problems]).toEqual([false, ['phase1a3b-flows verdict not approved on the attempt 7 APK']]);
  });

  test.each([24, 35])('a lock verdict not approved on API %i makes the consolidation not approved', api => {
    const record = consolidate({ io: altered(`attempt6/api${api}/phaseint-lock-verdict.json`, editJson(v => { v.approved = false; })) });
    expect([record.approved, record.problems]).toEqual([false, []]);
    expect([record.api24.lockVerdict.approved, record.api35.lockVerdict.approved]).toEqual([api !== 24, api !== 35]);
  });

  test.each([
    ['attempt 3 APK', 'attempt3/authorization/apk-identity.json', editJson(v => { v.sha256 = '0'.repeat(64); }), 'Attempt 3 identity record changed'],
    ['attempt 6 APK', 'attempt6/authorization/apk-identity.json', editJson(v => { v.sha256 = '0'.repeat(64); }), 'Attempt 6 identity record changed'],
    ['attempt 6 attestation', 'attempt6/authorization/apk-identity.json', editJson(v => { v.attestationSha256 = '0'.repeat(64); }), 'Attempt 6 identity record changed'],
    ['attempt 7 equal to attempt 6', 'attempt7/authorization/apk-identity.json', editJson(v => { v.sha256 = A6_APK; }), 'Attempt 7 must be a new identity'],
  ])('a changed identity record (%s) stops the consolidation', (_label, relative, change, message) => {
    expect(() => consolidate({ io: altered(relative, change) })).toThrow(message);
  });
});
