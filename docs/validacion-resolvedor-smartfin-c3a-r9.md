# C3A r9 — diagnóstico de las escrituras físicas durante la adopción nativa (preparación)

Fecha: 15 de noviembre de 2026. Alcance: análisis estático, instrumentación **exclusiva del APK sintético**, pruebas Node,
workspace, atestación y APK de diagnóstico. **No se instaló ni se ejecutó nada en Android.** Producción, driver,
migraciones, triggers, guards, oráculos y las 29 campañas C3A de r8 no cambian. Sin commit, push ni merge por esta sesión.

Partida: [C3A r8, §13](validacion-resolvedor-smartfin-c3a-r8.md). En API 35 la adopción nativa anticipada (receptor de
recuperación tras `BOOT_COMPLETED`) cambió el SHA-256 de la base heredada cerrada (`155cc822…` → `4a8fa18a…`; mismo
tamaño, misma identidad, sin WAL/SHM) con las 43 tablas idénticas.

## 1. Diagnóstico estático

### 1.1 Apertura de `withDatabase` (copia sintética del archivo de producción, idéntica en estas líneas)

`SQLiteDatabase.openDatabase(file.path, null, SQLiteDatabase.OPEN_READWRITE, SmartFinDatabaseLocation.KEEP_FILE)`

| Pregunta | Respuesta |
|---|---|
| Lectura-escritura | **Sí** (`OPEN_READWRITE` = 0) |
| `OPEN_READONLY` | No |
| `NO_LOCALIZED_COLLATORS` | **No** |
| `CREATE_IF_NECESSARY` | No (nunca crea) |
| Configuración regional | La del proceso (`Locale.getDefault()`, que el framework guarda al abrir). r9 la registra en cada captura |
| `onConfigure`/`onOpen`/SQL de inicialización | No hay `SQLiteOpenHelper` ni SQL de inicialización propio; tras abrir: `setForeignKeyConstraintsEnabled(true)` y `PRAGMA foreign_keys` (lectura). En el workspace, la sonda sintética `Phase5B2Probe.connection` consulta `sqlite_version()`, `PRAGMA journal_mode` y `PRAGMA foreign_keys` (lecturas) |
| Lectura de recuperación | `SmartFinFinancialDeletion.state(db)`: `SELECT setting_value FROM app_settings WHERE setting_key=?` |
| Identidad física | Se verifica **antes** de abrir, dentro de `SmartFinDatabaseLocation.resolve` (para una adopción, se registra en ese momento). Esa verificación abre la base con `OPEN_READONLY | NO_LOCALIZED_COLLATORS`. Después de la apertura de `withDatabase` no se vuelve a verificar (la verificación posterior a la apertura, `verifyOpened`, es solo de la ruta JS) |
| Garantía de no modificar | **Ninguna**: la conexión es de lectura-escritura y el contrato de `withDatabase` solo exige no crear ni borrar |

### 1.2 Lo que hace el framework al abrir (AOSP; el del fabricante puede diferir)

`SQLiteConnection.open` en una conexión de lectura-escritura ejecuta, por este orden: tamaño de página (sin efecto en una
base existente), modo de claves foráneas, **modo de diario** (`PRAGMA journal_mode`, el HONOR informó `truncate`),
`synchronous`, `journal_size_limit` y la **configuración regional**: si no se pidió `NO_LOCALIZED_COLLATORS`, registra
los collators localizados y, por ser lectura-escritura, ejecuta `CREATE TABLE IF NOT EXISTS android_metadata (locale TEXT)`,
lee el locale guardado y, **si difiere**, hace `BEGIN; DELETE FROM android_metadata; INSERT …; REINDEX LOCALIZED; COMMIT`.
En una conexión de solo lectura se omiten el diario y el locale.

Matiz importante: la base heredada se crea en la etapa A con el driver, que abre con `OPEN_READWRITE | CREATE_IF_NECESSARY`
sin `NO_LOCALIZED_COLLATORS`, así que `android_metadata` ya existe con el locale del proceso A. Según AOSP, en la etapa B
solo habría escritura si el locale del proceso B fuera distinto. La hipótesis de `android_metadata` es plausible, pero
**no** está prevista por el código: decide la evidencia.

### 1.3 Secuencia exacta de `withDatabase`

`assertParticipant` → `resolve(NO_RECOVERY)` (lectura de metadatos; si no hay metadatos y existe el archivo heredado:
`inspect` de solo lectura, identidad, escritura atómica de metadatos externos) → `file.exists()` → `openDatabase` (incluye
lo del §1.2) → claves foráneas → sonda sintética → bloque (lectura de recuperación) → `close()`. En la etapa B la barrera
sintética `phase5d-suppress-recovery` suprime `enqueueRecovery` y el Worker: el receptor solo abre una vez (coincide con
los eventos de r8).

## 2. Hipótesis evaluables

| Hipótesis | Cómo la decide r9 |
|---|---|
| H1 `android_metadata`/locale al abrir | Cambio lógico en `android_metadata` + páginas cambiadas que pertenecen a esa tabla o al esquema, en la transición `afterResolve → afterOpen`; locale registrado frente al guardado; experimentos `a` (sí) frente a `c` (`NO_LOCALIZED_COLLATORS`) |
| H2 solo cabecera (contador de cambios, versión de SQLite) | Diferencias confinadas a los primeros 100 bytes, con el campo exacto |
| H3 escritura interna (esquema, lista libre, `sqlite_sequence`, estadísticas) | Propietario de cada página cambiada y comparación de esos objetos |
| H4 escritura en una tabla financiera | Huella canónica de las tablas de la aplicación (bloqueante) |
| H5 la verificación del resolvedor | Transición `beforeResolve → afterResolve` |
| H6 otra causa | Páginas sin propietario o de tablas de la aplicación sin cambio lógico ⇒ **inconcluso** |

## 3. Instrumentación (solo APK sintético)

- **`PhaseC3APhysical`** (en `scripts/c3a/PhaseC3AProbe.kt`, tres inserciones puras sobre la sonda r8). Cada captura:
  - lee el archivo entero con E/S de archivo, **sin abrir SQLite**;
  - registra proceso, nonce, `elapsedRealtimeNanos`, hilo, pila (`com.smartfin.*`), componente, identidad, tamaño, ctime/mtime antes y después de leer, SHA-256, tamaño de página, SHA-256 por página, cabecera, tamaños de `-journal`/`-wal`/`-shm`, estado de la conexión, generación de los metadatos, resultado y locale;
  - guarda una **copia exacta** y una línea JSON en el almacenamiento externo propio del paquete sintético (`phasec3a-physical/`).
  - Está desarmada salvo que la campaña de diagnóstico cree su marcador, y nunca lanza hacia el llamador.
- **Capturas en `withDatabase`** (7 inserciones puras en la copia sintética del workspace: `adaptR9.cjs`): `beforeResolve`,
  `refused`, `afterResolve`, `afterOpen`, `afterConfigure`, `afterBlock`, `afterClose`. No se mueve, quita ni reordena
  ninguna sentencia (comprobado contra el archivo de producción).
- **Campañas de diagnóstico** (`phaseC3ADiagnosticR9.js`, despachadas aparte en `Harness.jsx`; `phaseC3AHarness.js` intacto):
  - `phasec3adiag-stage`:
    - la misma base heredada que `phasec3a-js-adopt-stage`;
    - autocomprobación de que dos capturas seguidas son idénticas;
    - tres copias para experimentos.
  - `phasec3adiag-verify` (proceso nuevo, mismos datos):
    - capturas del abridor nativo que actúe antes de JS;
    - `stageB.beforeJsCheck`;
    - apertura directa de producción (`withDatabase` sin receptor);
    - `stageB.afterDirect`;
    - apertura JS de producción (`resolveForJs` + driver + `verifyOpened`) y `stageB.afterJsVerify`;
    - cierre y `stageB.afterJsClose`;
    - experimentos `a` (`OPEN_READWRITE`, como `withDatabase`), `b` (`OPEN_READONLY`) y `c` (`OPEN_READWRITE | NO_LOCALIZED_COLLATORS`), cada uno con capturas `before/afterOpen/afterConfigure/afterRead/afterClose`.
- **Analizador del host** (`phaseC3APhysicalR9.cjs`, solo lectura; SQLite únicamente sobre copias temporales abiertas en solo lectura):
  - verifica cada copia contra su captura;
  - comprueba orden, capturas obligatorias, inercia y trazabilidad (llamador autorizado en la pila y, antes de JS, una ejecución del receptor o del Worker que contenga la secuencia);
  - para cada transición da las páginas cambiadas, los bytes, los rangos, los campos de cabecera y el propietario de cada página (recorre los árboles B desde `sqlite_master`, el desbordamiento y la lista libre);
  - inspecciona `android_metadata`, `sqlite_master`, `sqlite_sequence`, `sqlite_stat*`, `schema_version`, `user_version`, `application_id`, `page_size`, `page_count`, `freelist_count`, el formato de diario de la cabecera (bytes 18/19) y la huella de las tablas de la aplicación.
  - Clasifica cada transición como `unchanged`, `sidecar-only`, `header-only`, `internal-only`, `financial-change`, `replaced` o `inconclusive`.
- **Runner** `run-c3a-diagnostic-r9.ps1`: solo el par de diagnóstico, `force-stop` verificado, `adb pull` de las capturas y
  análisis. No sobrescribe evidencia, no reinicia, no limpia ni toca `com.smartfin`.
- Diff de los componentes sintéticos del workspace: [workspace-r8-to-r9.diff](validacion-resolvedor-c3a-r9/diff/workspace-r8-to-r9.diff)
  (la única línea con `-` es `return block(db)`, que recibe dos inserciones dentro de la misma línea).

### Cobertura de los puntos pedidos

| Punto | Captura |
|---|---|
| Antes de la resolución nativa | `withDatabase.beforeResolve` |
| Después de validar, antes de abrir | `withDatabase.afterResolve` (después de `inspect`, la identidad y la escritura de metadatos; no se pueden separar sin instrumentar el resolvedor, que se dejó idéntico) |
| Inmediatamente después de abrir | `withDatabase.afterOpen` (tras `openDatabase`; las sentencias internas del framework no se pueden separar entre sí; los experimentos aíslan su efecto) |
| Después de la lectura de recuperación | `withDatabase.afterBlock` (y `afterConfigure` antes) |
| Después de cerrar | `withDatabase.afterClose` |
| Antes de la primera operación JS | `stageB.beforeJsCheck` |
| Después de la verificación JS | `stageB.afterJsVerify` y `stageB.afterJsClose` |

## 4. Pruebas

| Suite | Pruebas | Capa |
|---|---|---|
| `__tests__/phaseC3APhysicalR9.test.ts` | 19 | Node con imágenes SQLite reales (`node:sqlite`) y capturas fabricadas |
| `__tests__/phaseC3ADiagnosticR9.test.ts` | 22 | Estática (fuentes sintéticas, archivo de producción, runners) |

Casos pedidos, todos detectados:
1. diferencia física con contenido lógico idéntico;
2. solo cabecera (campo `fileChangeCounter`);
3. `android_metadata` (hipótesis confirmada solo por correspondencia de páginas);
4. páginas internas (esquema y lista libre);
5. tabla financiera modificada (bloqueante);
6. datos de páginas incompletos o copia alterada;
7. archivo sustituido con el mismo nombre;
8. cambio de tamaño;
9. cambio solo en el journal;
10. identidad física distinta entre etapas;
11. capturas fuera de orden;
12. falta una captura obligatoria;
13. captura que modifica la base (autocomprobación distinta o archivo cambiando mientras se lee);
14. operación nativa sin trazabilidad (incluida la mera proximidad temporal);
15. página de una tabla reescrita sin cambio lógico, que queda inconclusa y nunca se aprueba.

Además se comprueba que la sonda r9 menos sus inserciones es la sonda r8 (SHA-256 fijado), que las capturas no abren SQLite
ni escriben el archivo medido, que el orden de `withDatabase` no cambia y que `phaseC3AHarness.js` es el de r8.

La evidencia de estas pruebas está fabricada en Node: no es evidencia del dispositivo ni simula Android 15.

## 5. Verificaciones Node (árbol LF `C:/sf-c3a-r9-src`, sin Gradle en paralelo)

- Jest completo ([jest-full.txt](validacion-resolvedor-c3a-r9/node/jest-full.txt)): 112 suites aprobadas, **1 fallida**,
  7 omitidas; 1.876 pruebas aprobadas, 1 fallida, 14 omitidas. **La ejecución completa no aprobó.**
- Suite fallida: `transactionsScreen` (timeout de 5.000 ms, intermitente conocida); aislada 3/3. `subscriptionAtomicityPhase4`
  aprobó en la completa y 3/3 aislada ([jest-intermittent-reruns.txt](validacion-resolvedor-c3a-r9/node/jest-intermittent-reruns.txt)).
- C1, C2, C3A (D-1, D-2, D-4, D-5, r4–r8 y r9) y 1a.4B: aprobadas dentro de la completa.
- Reproducciones 29/29; TypeScript sin errores; ESLint 0 errores (5 avisos previos); `git diff --check` sin problemas.

## 6. Integridad, inventario y APK

- Inventario ([inputs.sha256.json](validacion-resolvedor-c3a-r9/authorization/inputs.sha256.json)): frente a r8 cambia
  solo `scripts/c3a/PhaseC3AProbe.kt` y se añaden los módulos, las pruebas y las herramientas r9. Producción, guards,
  oráculos, migraciones y evidencias anteriores: sin cambios.
- Preparación ([prepare-r9.txt](validacion-resolvedor-c3a-r9/authorization/prepare-r9.txt)):
  - las 391 fuentes atestadas de producción son idénticas a r8 (árbol de producción `f751e1d9…`, el mismo);
  - el workspace difiere de r8 solo en `Harness.jsx`, `PhaseC3AProbe.kt`, `SmartFinSubscriptionRemindersModule.kt` (copia sintética) y `phaseC3ADiagnosticR9.js`;
  - quitar las inserciones devuelve r8 byte a byte;
  - `SmartFinDatabaseLocation.kt`, `SmartFinFinancialDeletion.kt`, el receptor y el coordinador son idénticos a r8;
  - el driver es igual a la tabla de fidelidad;
  - la minificación está desactivada, así que las pilas nombran a los llamadores.

| APK de diagnóstico r9 | |
|---|---|
| SHA-256 | `5fc41fd2ab16d4a15813a2728f999a75646c8bc7df8716e5459a5e7afbe49054` |
| Tamaño | 33.985.884 bytes |
| Atestación | `fc4c04424058f1548b0bffbad7b9b471a86b0b82fdb0fb71b7414d462aae364a` (copia embebida idéntica) |
| Paquete | `com.smartfin.snapshot5b2.tests`, no depurable, minSdk 24, targetSdk 36, Hermes `c61fbc03` |
| Workspace / fuente | `C:/sf-c3a-r9-20261115` / `C:/sf-c3a-r9-src` (`fc0c114`) |

**El APK r9 no es binariamente equivalente a r8:** cambian `classes.dex` (instrumentación Kotlin sintética), el bundle, la
atestación, el perfil `baseline.prof(m)` y las cuatro librerías nativas del código generado
([apk-r8-r9-differing-entries.txt](validacion-resolvedor-c3a-r9/authorization/apk-r8-r9-differing-entries.txt)). La
integridad de producción se demuestra por las fuentes, no por el binario.

## 7. Ejecución preparada (no ejecutada)

Primero API 35, limitada a la reproducción controlada:

```
cd C:\sf-c3a-r9-src
run-c3a-diagnostic-r9.ps1 -Serial AXCC6R3919012932 -Api 35
```

Escribe en `docs/validacion-resolvedor-c3a-r9/android/api35/` (`phasec3adiag-stage`, `phasec3adiag-verify`, `diagnostic`,
`physical/` y `analysis.json`). Para comparar después, `-Serial emulator-5554 -Api 24`. No ejecuta las 61 campañas. Requiere
preflight de identidad y de ADB como en r8.

## 8. Limitaciones

- Cerrar el descriptor de lectura libera los bloqueos POSIX del proceso sobre el archivo. Dentro de una conexión solo se
  captura en reposo (sin transacción; en modo rollback SQLite no retiene bloqueo); con `-wal` la captura se omite y se registra.
- Las capturas añaden milisegundos (leer, hashear y copiar unos 650 KB) dentro de la ruta del receptor; no cambian el orden ni el permiso.
- `afterResolve` agrupa `inspect`, identidad y escritura de metadatos; `afterOpen` agrupa las sentencias internas del framework.
- Los experimentos corren en el proceso B después de la apertura JS. Los efectos que dependan de ser la primera apertura en
  otro proceso solo se ven en la ruta del receptor (API 35) o en la apertura directa (API 24).
- Las copias quedan en el almacenamiento externo propio del paquete sintético (datos sintéticos). Se espera que `pm clear`
  las borre; si no, el analizador separa por nonce.
- El veredicto de las campañas de diagnóstico es «evidencia completa», no validación de C3A.
- No se ejecutó una tanda de mutaciones del analizador; las variantes incorrectas se cubren con las pruebas negativas.

## 9. Git y estado

- **Cambio externo detectado:** el 12 de noviembre a las 21:19 y 21:23 (-05:00) se hicieron en esta rama el commit
  `d490efa` («Fase autorización de validación Android con integridad estricta», 1.809 archivos: el trabajo C3A y sus
  evidencias) y el merge de `main` `2d3495c` (que trae `.claude/rules`, el workflow, `/verificar` y cambios en
  `docs/dangerous-command-guard-claude.md`). Esta sesión no los ejecutó. HEAD del worktree: `2d3495c`.
- El contenido de producción del worktree coincide con la atestación salvo finales de línea del checkout (los mismos 25
  archivos con finales mixtos que ya diferían del árbol LF; `git diff fc0c114 HEAD` no los toca).
- Checkout principal: `main` `f955392`, 23 entradas en `git status` (antes 22; aparece `D SmartFin_Objetivos_y_Funcionalidades.pdf`
  y la lista de modificados cambió). No lo tocó esta sesión. Stash `f49570ef` intacto.
- Pendiente sin commit en esta rama: los archivos r9 y `scripts/c3a/PhaseC3AProbe.kt`.
- Evidencias r7 y r8: idénticas a la huella previa de r8 salvo `scripts/c3a/PhaseC3AProbe.kt` (cambio r9) y
  `docs/dangerous-command-guard-claude.md` (merge externo).

## 10. Riesgos y siguiente decisión

- La causa sigue sin identificar; r9 está preparado para localizarla, no la ha localizado.
- Si la ejecución muestra escritura en tablas financieras ⇒ defecto bloqueante de producción.
- Si muestra solo `android_metadata`/cabecera, la decisión de producción (por ejemplo, abrir con `NO_LOCALIZED_COLLATORS` o
  en solo lectura en `withDatabase`) exige antes evaluar los índices localizados y no se toma en esta fase.
- **Decisión necesaria:** autorizar la ejecución diagnóstica en API 35 (y opcionalmente API 24) con el APK `5fc41fd2…`.
- Siguen abiertos: identidad persistente del dataset, reutilización de inodos, sustitución en sitio, D-3, L-3, L-4 y T1;
  `phasec3a-reboot-verify` sin ejecutar. No se avanza a C3B.

## 11. Ejecución diagnóstica en API 35 (2026-11-15, un único intento autorizado)

Evidencia: `docs/validacion-resolvedor-c3a-r9/android/api35/` (`phasec3adiag-stage`, `phasec3adiag-verify`, `diagnostic/termination.json`, `physical/` con 34 copias y `captures.jsonl`, `analysis.json`), preflight en `android-run/preflight-api35.txt` y consola en `android-run/diagnostic-api35-console.txt`.

- Identidad: APK `5fc41fd2…` (33.985.884 bytes), atestación `fc4c0442…` embebida idéntica; 795 fuentes atestadas sin diferencias.
- Etapa A: PID 17147, nonce `f44c3116`; base heredada no WAL de 651.264 bytes (159 páginas de 4096), SHA `8ed7d071…`, `journal_mode` truncate (journal de 0 bytes); `stageA.closed` y `stageA.selfcheck` idénticos; `passed: true`.
- `force-stop` verificado (pidof vacío, ps sin el paquete); datos conservados.
- Etapa B: PID 17403, nonce `9f077d40`. Receptor `BOOT_COMPLETED` → `SmartFinFinancialDeletion.recover` → `read` → `withDatabase` → `SmartFinDatabaseCoordinator.withParticipant` (pila de cada captura) → resolución (los metadatos del resolvedor pasan de ausentes a `active` entre `beforeResolve` y `afterResolve`, sin cambio del archivo) → `openDatabase` → configuración → consulta → cierre; todo antes de `stageB.beforeJsCheck`. `passed: true`.
- **Primera transición con cambio físico:** `withDatabase.afterResolve → withDatabase.afterOpen` (apertura nativa del receptor). 16 bytes: página 1 offsets 24–27/92–95 en rangos [27,28) y [95,96) (`fileChangeCounter` y `versionValidFor` 141→142) y página 3 (propietaria `android_metadata`) rangos [8196,8199), [8200,8202), [12279,12288). Tamaño, identidad (`65050:215425`) y sidecars sin cambios; sin WAL ni SHM.
- Lógico: `android_metadata` pasa de 0 filas a `es_CO`; `sqlite_master`, `sqlite_sequence`, `sqlite_stat*` y PRAGMAs sin cambios; 43/43 tablas iguales; huella financiera `2f4793e5…` igual. Clasificación `internal-only`, hipótesis `android_metadata` confirmada.
- Ninguna transición posterior (apertura directa de producción, apertura JS, cierre JS) cambia el archivo: la fila ya coincide con el locale.
- Experimentos sobre copias de la etapa A (`8ed7d071…`): A (`OPEN_READWRITE`) produce exactamente `7ab90814…`, el mismo SHA que la apertura del receptor; B (`OPEN_READONLY`) y C (`OPEN_READWRITE|NO_LOCALIZED_COLLATORS`) no cambian ningún byte.
- Origen de la tabla vacía (análisis estático, no trazado en ejecución): el constructor sintético `buildLegacyInstallation` llama a `runPhase1A4BIdempotency` → `seed` → `resetSyntheticData` (`scripts/phase6b/probes.ts:66-73`), que ejecuta `DELETE FROM` sobre todas las tablas no `sqlite_%` salvo cuatro, incluida `android_metadata`. Android solo reinserta la fila en la siguiente apertura de lectura-escritura. El esquema de SmartFin no usa `COLLATE LOCALIZED`/`UNICODE`.
- Paquete personal `com.smartfin`: metadatos idénticos antes y después; no se accedió a sus datos. Sin reinicio (uptime continuo).
