// Android build guard for the patched react-native-sqlite-storage driver (android/smartfin-sqlite-driver-guard.gradle).
// Layer: Node, static contract of the Gradle script plus the provenance of its fixed references. The real Gradle behaviour
// (positive builds, blocked builds, task-graph coverage, -x, --ignore-scripts, configuration cache, configure on demand)
// is proven by builds in isolated clones: docs/validacion-resolvedor-c3a-r11/guard-compilacion/.
export {};
const fs = require('node:fs') as {
  readFileSync: (file: string, encoding?: 'utf8') => string & Uint8Array;
  readdirSync: (dir: string, options: { recursive: boolean }) => string[]; statSync: (file: string) => { isFile: () => boolean };
};
import { ORIGINAL_DRIVER_JAVA_SHA256, readInstalledDriverJava, sha256, verifyInstalledDriverJava } from './helpers/c3a/installedDriverJava';

const GUARD = fs.readFileSync('android/smartfin-sqlite-driver-guard.gradle', 'utf8');
const ROOT_BUILD = fs.readFileSync('android/build.gradle', 'utf8');
const table = require('./helpers/c3a/driverFidelity.json') as { version: string; files: Record<string, string>; patchedSQLitePluginJava: string };
const JAVA = 'platforms/android/src/main/java/org/pgsqlite/SQLitePlugin.java';
const code = GUARD.replace(/^\s*\/\/.*$/gm, '');
/** The fixed references of the guard, read from its literal map (relative to <package>/platforms/android). */
const references = Object.fromEntries([...GUARD.matchAll(/'((?:src\/[^']+)|build\.gradle)': '([0-9a-f]{64})'/g)].map(m => [m[1]!, m[2]!]));
const DRIVER = 'node_modules/react-native-sqlite-storage/platforms/android/';

describe('guard de compilación del driver SQLite', () => {
  test('lo aplica el build raíz de Android, después del plugin raíz de React Native', () => {
    const plugin = ROOT_BUILD.indexOf('apply plugin: "com.facebook.react.rootproject"');
    const guard = ROOT_BUILD.indexOf('apply from: "smartfin-sqlite-driver-guard.gradle"');
    expect(plugin).toBeGreaterThan(-1);
    expect(guard).toBeGreaterThan(plugin);
  });

  test('referencias fijas: SQLitePlugin.java con los dos parches, distinto de los estados previos; el resto, pins auditados', () => {
    expect(Object.keys(references).sort()).toEqual(['build.gradle', 'src/main/AndroidManifest.xml',
      'src/main/java/org/pgsqlite/CallbackContext.java', 'src/main/java/org/pgsqlite/SQLitePlugin.java',
      'src/main/java/org/pgsqlite/SQLitePluginConverter.java', 'src/main/java/org/pgsqlite/SQLitePluginPackage.java']);
    const java = references['src/main/java/org/pgsqlite/SQLitePlugin.java'];
    expect(java).toBe(table.patchedSQLitePluginJava);
    expect(java).not.toBe(ORIGINAL_DRIVER_JAVA_SHA256);
    expect(java).not.toBe(table.files[JAVA]);
    // The audited C3A r5 pin of the unpatched CallbackContext.java agrees with the guard.
    expect(references['src/main/java/org/pgsqlite/CallbackContext.java']).toBe(table.files['platforms/android/src/main/java/org/pgsqlite/CallbackContext.java']);
    expect(GUARD).toContain("version: '6.0.1'");
    expect(table.version).toBe('6.0.1');
    // The installed SQLitePlugin.java of this checkout is that file, proven independently (npm package + approved patch text).
    const states = verifyInstalledDriverJava(readInstalledDriverJava(), table.version, table.files[JAVA]!, java!);
    expect(sha256(states.installed)).toBe(java);
  });

  test('el driver instalado en este checkout es exactamente el conjunto aprobado (archivos de src/ y build.gradle)', () => {
    const present = fs.readdirSync(DRIVER + 'src', { recursive: true }).map(name => 'src/' + name.replace(/\\/g, '/'))
      .filter(name => fs.statSync(DRIVER + name).isFile()).sort();
    expect(present).toEqual(Object.keys(references).filter(name => name.startsWith('src/')).sort());
    for (const [relative, hash] of Object.entries(references)) expect([relative, sha256(fs.readFileSync(DRIVER + relative))]).toEqual([relative, hash]);
  });

  test('compara solo contra los literales, comprueba el proyecto del autolinking y falla cerrado', () => {
    expect(code).toContain('def driver = rootProject.findProject(config.project)');
    expect(code).toContain('if (actual != hash)');
    expect(code).toContain('if (present != expected)');
    expect(code).not.toMatch(/(?:hash|expected)\s*=\s*smartfinSqliteDriverSha256/);
    for (const failure of ['configuration cache is requested', 'configure on demand is enabled', 'not found (autolinking)',
      'package.json missing', 'package.json unreadable', 'driver version', 'driver sources differ', 'missing:', 'unreadable ', 'is not the approved'])
      expect(code).toContain(failure);
    // Every throw of the script goes through the single failure message (instructions included).
    expect((code.match(/\bthrow\b/g) ?? []).length).toBe((code.match(/throw smartfinSqliteDriverFailure\(/g) ?? []).length);
    expect(GUARD).toContain('npm ci');
    expect(GUARD).toContain('never --ignore-scripts');
  });

  test('se ejecuta antes de configurar el driver, antes de cualquier tarea de :app o del driver y como dependencia de preBuild', () => {
    expect(code).toContain('gradle.beforeProject { project ->');
    expect(code.indexOf('gradle.beforeProject')).toBeLessThan(code.indexOf('gradle.taskGraph.whenReady'));
    expect(code).toContain("def guarded = [':app', rootProject.ext.smartfinSqliteDriver.project]");
    expect(code).toContain("task.name != 'clean'");
    expect(code).toContain("it.dependsOn(rootProject.tasks.named('verifySmartFinSqliteDriver'))");
    expect(code).toContain('notCompatibleWithConfigurationCache(');
  });

  test('solo verifica: no parchea, escribe, copia, ejecuta ni borra nada', () => {
    expect(code).not.toMatch(/\.write|setText|setBytes|withOutputStream|withWriter|FileOutputStream|\.delete|project\.delete|copy\s*\{|ant\.|Files\.(?:write|copy|move|delete)|exec\s*\{|commandLine|\.execute\(\)|\.renameTo/);
  });
});
