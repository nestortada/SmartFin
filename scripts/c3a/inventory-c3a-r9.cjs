'use strict';
// C3A r9 (derived from inventory-c3a-r8.cjs; same scope; source checkout C:/sf-c3a-r9-src). The capture classifies the
// differences from the C3A r8 inventory: only the synthetic probe, the r9 diagnostic modules, the r9 tests and tools may differ.
// C3A r8 (derived from inventory-c3a-r7.cjs; same scope; source checkout C:/sf-c3a-r9-src). The capture classifies the
// differences from the C3A r7 inventory: only the harness, its adoption rules module, the r8 tests and the r8 tools may differ.
// C3A r7 (derived from inventory-c3a-r6.cjs; same scope; source checkout C:/sf-c3a-r9-src). The capture classifies the
// differences from the C3A r6 inventory: only the harness, the r7 tests and the r7 tools may differ.
// C3A r6 (derived from inventory-c3a-r5.cjs; same scope; source checkout C:/sf-c3a-r9-src). The capture also classifies the
// differences from the C3A r5 inventory: only the harness, its runtime module, its test and the r6 tools may differ.
// C3A r5 (derived from inventory-c3a-r4.cjs; same scope; source checkout C:/sf-c3a-r9-src). C3A r4 (derived from inventory-c3a-r3.cjs; same scope). C3A r3 (derived from inventory-c3a-r2.cjs; same scope). C3A r2 (derived from inventory-c3a.cjs): inventories the LF source checkout C:/sf-c3a-r2-lf (HEAD 0f566ee + the r2 change set);
// writes only under docs/validacion-resolvedor-c3a-r9/authorization.
// C3A passive inventory (scope of scripts/phase1a4b/r5/inventory-r5.cjs, read-only on the checkout). Writes ONLY under
// <this worktree>/docs/validacion-resolvedor-c3a-r9/authorization. Never launches adb, Gradle, a runner or a hook and never
// runs an earlier inventory script (inventory-r4/r5 verify rewrite their own evidence).
// capture: hashes the reviewed inputs of the checkout (guards, production, migrations, scripts, tests, historical oracles,
//   1a.4B r1-r5 evidence and the C3A documents) and classifies the differences from the r5 inventory.
// verify: compares with the capture; fails if a guard, production, a migration, an oracle or earlier evidence changed.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const tools = path.resolve(__dirname, '../..');
const root = 'C:/sf-c3a-r9-src';
const output = path.join(tools, 'docs/validacion-resolvedor-c3a-r9/authorization');
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const sensitiveData = /\.(?:db|sqlite|sqlite3)(?:-|$)|\.keystore$|\.jks$|(?:^|\/)\.env(?:\.|$)/i;
const ORACLES = ['docs/validacion-fase1a4b/node/results.json', 'docs/validacion-fase1a4a/r2/node/results.json',
  'docs/validacion-fase1a4a/node/results.json', 'docs/validacion-fase1a3b/node/results.json', 'docs/validacion-fase1a3a/node/results.json',
  'docs/validacion-fase1a2/node/results.json', 'docs/correccion-fase6b3/node/results.json'];
const C3A_PRODUCTION = ['src/database/managedSQLite.ts', 'src/database/sqliteDatabase.ts', 'src/modules/settings/services/localDatabaseSnapshot.ts',
  'android/app/src/main/java/com/smartfin/SmartFinDatabaseLifecycleModule.kt', 'android/app/src/main/java/com/smartfin/SmartFinLocalSnapshot.kt',
  'android/app/src/main/java/com/smartfin/SmartFinSubscriptionRemindersModule.kt', 'android/app/src/main/java/com/smartfin/SmartFinSubscriptionWorker.kt',
  'src/database/sqliteLifecycle.ts'];
const C3A_NEW_PRODUCTION = ['src/database/databaseLocation.ts', 'android/app/src/main/java/com/smartfin/SmartFinDatabaseLocation.kt'];
const guard = name => name === 'AGENTS.md' || name === 'CLAUDE.md' || name.startsWith('.claude/') || name.startsWith('.codex/');
const migration = name => /^src\/database\/(migrations|sqliteSchema)/.test(name) || /\/database\/.*(Schema|schema|migration)/.test(name);
function files(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, {withFileTypes: true}).flatMap(entry => {
    const file = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) throw Error('Linked input: ' + file);
    if (['build', '.gradle', '.cxx', 'node_modules'].includes(entry.name)) return [];
    return entry.isDirectory() ? files(file) : [file];
  });
}
const relative = file => path.relative(root, file).split(path.sep).join('/');
function inventory() {
  const names = ['AGENTS.md', 'CLAUDE.md', 'package.json', 'package-lock.json', 'babel.config.js', 'metro.config.js',
    'react-native.config.js', 'tsconfig.json', 'jest.config.js', 'jest.reproductions.config.js', '.eslintrc.js',
    '.claude/settings.json', '.codex/hooks.json', ...ORACLES, 'docs/implementacion-resolvedor-smartfin-c3a.md',
    'docs/diseno-restauracion-segura-smartfin.md', 'docs/validacion-respaldos-smartfin-c2.md', 'docs/ARQUITECTURA.md', 'docs/BASE_DE_DATOS.md'];
  const inputs = [...names.map(name => path.join(root, name)), ...files(path.join(root, 'docs/validacion-fase1a4b')),
    ...['src', 'android', 'scripts', '__tests__', '.claude/hooks', '.claude/agents', '.codex/hooks'].flatMap(name => files(path.join(root, name)))];
  return Object.fromEntries([...new Set(inputs)].filter(file => fs.existsSync(file) && !sensitiveData.test(relative(file)))
    .sort().map(file => [relative(file), sha(file)]));
}
const mode = process.argv[2];
if (process.argv.length !== 3 || !['capture', 'verify'].includes(mode)) throw Error('Use capture or verify');
fs.mkdirSync(output, {recursive: true});
const target = path.join(output, 'inputs.sha256.json');
if (mode === 'capture') {
  if (fs.existsSync(target)) throw Error('C3A inventory already exists');
  const r5File = path.join(root, 'docs/validacion-fase1a4b/r5/authorization/inputs.sha256.json');
  const r5 = JSON.parse(fs.readFileSync(r5File, 'utf8'));
  if (r5.phase !== '1a.4B r5') throw Error('Not the r5 inventory');
  const current = inventory();
  const changedSinceR5 = Object.entries(r5.sources).filter(([name, digest]) => current[name] !== digest && name in current).map(([name]) => name).sort();
  const removedSinceR5 = Object.keys(r5.sources).filter(name => !(name in current)).sort();
  const addedSinceR5 = Object.keys(current).filter(name => !(name in r5.sources)).sort();
  const classification = {
    c3aProduction: changedSinceR5.filter(name => C3A_PRODUCTION.includes(name)),
    c3aNewProduction: addedSinceR5.filter(name => C3A_NEW_PRODUCTION.includes(name)),
    guardsChanged: changedSinceR5.filter(guard), guardsAdded: addedSinceR5.filter(guard),
    oraclesChanged: changedSinceR5.filter(name => ORACLES.includes(name)),
    migrationsChanged: [...changedSinceR5, ...addedSinceR5].filter(migration),
    earlierEvidenceChanged: [...changedSinceR5, ...removedSinceR5].filter(name => name.startsWith('docs/validacion-fase1a4b/')),
    otherChanged: changedSinceR5.filter(name => !C3A_PRODUCTION.includes(name) && !guard(name)),
  };
  // C3A r9: differences from the C3A r8 inventory (same scope).
  const c3aR8File = path.join(tools, 'docs/validacion-resolvedor-c3a-r8/authorization/inputs.sha256.json');
  const c3aR8 = JSON.parse(fs.readFileSync(c3aR8File, 'utf8'));
  if (c3aR8.phase !== 'C3A r8') throw Error('Not the C3A r8 inventory');
  const changedSinceC3AR8 = Object.entries(c3aR8.sources).filter(([name, digest]) => name in current && current[name] !== digest).map(([name]) => name).sort();
  const removedSinceC3AR8 = Object.keys(c3aR8.sources).filter(name => !(name in current)).sort();
  const addedSinceC3AR8 = Object.keys(current).filter(name => !(name in c3aR8.sources)).sort();
  const r9Allowed = name => ['scripts/c3a/PhaseC3AProbe.kt', 'scripts/c3a/phaseC3ADiagnosticR9.js', 'scripts/c3a/phaseC3APhysicalR9.cjs', 'scripts/c3a/adaptR9.cjs',
    '__tests__/phaseC3APhysicalR9.test.ts', '__tests__/phaseC3ADiagnosticR9.test.ts'].includes(name) ||
    /^scripts\/c3a\/(?:(?:apk-identity|inventory|prepare-android|run-android)-c3a-r9\.(?:cjs|ps1)|run-c3a-diagnostic-r9\.ps1)$/.test(name);
  const r9Classification = {
    productionChanged: [...changedSinceC3AR8, ...addedSinceC3AR8, ...removedSinceC3AR8].filter(name => name.startsWith('src/') || name.startsWith('android/')),
    guardsChanged: [...changedSinceC3AR8, ...addedSinceC3AR8, ...removedSinceC3AR8].filter(guard),
    oraclesChanged: changedSinceC3AR8.filter(name => ORACLES.includes(name)),
    migrationsChanged: [...changedSinceC3AR8, ...addedSinceC3AR8].filter(migration),
    earlierEvidenceChanged: [...changedSinceC3AR8, ...removedSinceC3AR8].filter(name => name.startsWith('docs/')),
    outsideR9Scope: [...changedSinceC3AR8, ...addedSinceC3AR8, ...removedSinceC3AR8].filter(name => !r9Allowed(name)),
  };
  if (Object.values(r9Classification).some(list => list.length)) throw Error('Differences from C3A r8 outside the r9 scope: ' + JSON.stringify(r9Classification));
  fs.writeFileSync(target, JSON.stringify({phase: 'C3A r9', capturedAt: new Date().toISOString(), r5Inventory: sha(r5File),
    c3aR8Inventory: sha(c3aR8File), changedSinceC3AR8, removedSinceC3AR8, addedSinceC3AR8, r9Classification,
    changedSinceR5, removedSinceR5, addedSinceR5, classification, sources: current}, null, 2) + '\n');
  console.log(JSON.stringify({changedSinceC3AR8, removedSinceC3AR8, addedSinceC3AR8, r9Classification}, null, 1));
} else {
  const before = JSON.parse(fs.readFileSync(target, 'utf8'));
  const current = inventory();
  const changed = Object.entries(before.sources).filter(([name, digest]) => current[name] !== digest).map(([name]) => name);
  const added = Object.keys(current).filter(name => !(name in before.sources));
  const removed = Object.keys(before.sources).filter(name => !(name in current));
  const all = [...changed, ...added, ...removed];
  const result = {
    protectedFilesUnchanged: !all.some(guard), productionUnchanged: !all.some(name => name.startsWith('src/') || name.startsWith('android/')),
    migrationsUnchanged: !all.some(migration), oraclesUnchanged: !all.some(name => ORACLES.includes(name)),
    earlierEvidenceUnchanged: ![...changed, ...removed].some(name => name.startsWith('docs/validacion-fase1a4b/')), changed, added, removed,
  };
  fs.writeFileSync(path.join(output, 'integrity-after.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result));
  if (!result.protectedFilesUnchanged || !result.productionUnchanged || !result.migrationsUnchanged || !result.oraclesUnchanged ||
      !result.earlierEvidenceUnchanged) process.exitCode = 1;
}
