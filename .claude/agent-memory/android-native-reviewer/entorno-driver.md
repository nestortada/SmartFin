# Entorno del driver SQLite

## E1: el `node_modules` instalado puede llevar otro estado del driver
- Estado: confirmado
- Problema o decisión: los worktrees de `.claude/worktrees/` y los clones `C:\sf-*` suelen usar una junction al `node_modules` del checkout principal. Si el lockfile difiere, el hook `SessionStart` manda ejecutar `npm ci`, así que compruébalo en cada caso. El driver de esa junction es el que dejó el último `npm ci` del checkout principal, no necesariamente el postinstall de la rama.
- Efecto: si su `SQLitePlugin.java` no es `196e56b6…`, el guard de Gradle bloquea cualquier compilación, también `compileDebugKotlin`, y fallan las pruebas Jest del driver.
- Cuándo es un fallo de entorno y no del cambio: solo si el cambio no toca la cadena del driver, que forman `scripts/patchReactNativeSqliteStorage.js`, `scripts/sqliteAndroid*Patch.js`, `__tests__/helpers/c3a/installedDriverJava.ts`, `__tests__/helpers/c3a/driverFidelity.json`, `android/smartfin-sqlite-driver-guard.gradle` y sus pruebas. Si la toca, ni el rojo ni el verde con un `node_modules` compartido acreditan nada: hay que validar con un `npm ci` propio en un clon aislado. Instalar en el checkout principal no te corresponde.
- Diagnóstico de solo lectura: el SHA-256 del Java instalado. `de5a19e0…` es el tarball original, `dba0b39c…` solo lleva el parche de recuperación y `196e56b6…` es el estado aprobado. No uses un recuento de pruebas como huella: con `dba0b39c…`, `sqliteOpenExistingPatch` ni siquiera carga.
- Evidencia: el 2026-11-28, con el Java instalado en `dba0b39c…` y sin cambios en la cadena, `sqliteDriverBuildGuard` y `driverSimulatorFidelityC3AR5` fallaron y `sqliteOpenExistingPatch` no cargó. En el commit b018520 ocurrió el desajuste contrario: las pruebas suponían el driver solo con recuperación y fallaban en la CI.
- Archivos y pruebas: `android/smartfin-sqlite-driver-guard.gradle:27-29`, `__tests__/helpers/c3a/installedDriverJava.ts` (cabecera).
- Aplicable mientras: el guard fije `196e56b6…`. El estado del `node_modules` compartido cambia con cada `npm ci`: compruébalo, no lo supongas por esta entrada.
- Última validación: 2026-11-28 en 5d30c3a.
