// Android build guard for the patched react-native-sqlite-storage driver (android/smartfin-sqlite-driver-guard.gradle).
// Layer: Node, static contract of the Gradle script plus the provenance of its fixed reference. The real Gradle behaviour
// (positive builds, blocked builds, task-graph coverage, -x, --ignore-scripts) is proven by builds in isolated clones; see
// docs/validacion-resolvedor-c3a-r11/guard-compilacion/.
export {};
const fs = require('node:fs') as { readFileSync: (file: string, encoding: 'utf8') => string };
import { ORIGINAL_DRIVER_JAVA_SHA256, readInstalledDriverJava, sha256, verifyInstalledDriverJava } from './helpers/c3a/installedDriverJava';

const GUARD = fs.readFileSync('android/smartfin-sqlite-driver-guard.gradle', 'utf8');
const ROOT_BUILD = fs.readFileSync('android/build.gradle', 'utf8');
const table = require('./helpers/c3a/driverFidelity.json') as { version: string; files: Record<string, string>; patchedSQLitePluginJava: string };
const RECOVERY_ONLY = table.files['platforms/android/src/main/java/org/pgsqlite/SQLitePlugin.java']!;
const code = GUARD.replace(/^\s*\/\/.*$/gm, '');
const reference = (GUARD.match(/patchedJavaSha256: '([0-9a-f]{64})'/) ?? [])[1];

describe('guard de compilación del driver SQLite', () => {
  test('lo aplica el build raíz de Android, después del plugin raíz de React Native', () => {
    const plugin = ROOT_BUILD.indexOf('apply plugin: "com.facebook.react.rootproject"');
    const guard = ROOT_BUILD.indexOf('apply from: "smartfin-sqlite-driver-guard.gradle"');
    expect(plugin).toBeGreaterThan(-1);
    expect(guard).toBeGreaterThan(plugin);
  });

  test('la referencia es un literal fijo: el Java aprobado con los dos parches, distinto de los estados previos', () => {
    expect(reference).toBe(table.patchedSQLitePluginJava);
    expect(reference).not.toBe(ORIGINAL_DRIVER_JAVA_SHA256);
    expect(reference).not.toBe(RECOVERY_ONLY);
    expect(GUARD).toContain("version: '6.0.1'");
    expect(table.version).toBe('6.0.1');
    // The installed driver of this checkout is that file, proven independently (npm package + approved patch text).
    const states = verifyInstalledDriverJava(readInstalledDriverJava(), table.version, RECOVERY_ONLY, reference!);
    expect(sha256(states.installed)).toBe(reference);
    // Never derived from the file being checked: the only hash compared is the literal.
    expect(code.match(/patchedJavaSha256/g)).toHaveLength(3); // declaration, comparison, message
    expect(code).toContain('if (actual != config.patchedJavaSha256)');
  });

  test('comprueba el Java que compila Gradle (proyecto del autolinking), su versión, y falla cerrado', () => {
    expect(code).toContain("project: ':react-native-sqlite-storage'");
    expect(code).toContain('def driver = rootProject.findProject(config.project)');
    expect(code).toContain("new File(driver.projectDir, 'src/main/java/org/pgsqlite/SQLitePlugin.java')");
    for (const failure of ['not found (autolinking)', 'SQLitePlugin.java missing', 'package.json missing', 'package.json unreadable',
      'driver version', 'SQLitePlugin.java unreadable', 'is not the approved'])
      expect(code).toContain(failure);
    expect(code.match(/throw smartfinSqliteDriverFailure\(/g)).toHaveLength(7);
    expect(GUARD).toContain('npm ci');
    expect(GUARD).toContain('never --ignore-scripts');
  });

  test('se ejecuta antes de cualquier tarea de :app o del driver y también como dependencia de cada preBuild', () => {
    expect(code).toContain('gradle.beforeProject { project ->');
    expect(code).toContain('if (project.path == rootProject.ext.smartfinSqliteDriver.project) {');
    expect(code.indexOf('gradle.beforeProject')).toBeLessThan(code.indexOf('gradle.taskGraph.whenReady'));
    expect(code).toContain('gradle.taskGraph.whenReady { graph ->');
    expect(code).toContain("def guarded = [':app', rootProject.ext.smartfinSqliteDriver.project]");
    expect(code).toContain("if (graph.allTasks.any { task -> task.project.path in guarded && task.name != 'clean' }) {");
    expect(code).toContain("project.tasks.matching { it.name == 'preBuild' }.configureEach { it.dependsOn(rootProject.tasks.named('verifySmartFinSqliteDriver')) }");
    expect(code).toContain("tasks.register('verifySmartFinSqliteDriver')");
  });

  test('solo verifica: no parchea, escribe, copia ni borra nada', () => {
    expect(code).not.toMatch(/\.write|setText|setBytes|<<|\.delete|copy\s*\{|Files\.|exec\s*\{|commandLine|patchReactNativeSqliteStorage\.js'\)|\.renameTo/);
  });
});
