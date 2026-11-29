# Validación Android del resolvedor C3A: compilación Kotlin y preparación instrumental

7 de noviembre de 2026, America/Bogota. **Kotlin compilado y APK sintético generado, identificado y atestado.** No se
instaló ni se ejecutó nada en dispositivos. C3A **no** está validada en Android: faltan las campañas en API 24 y API 35.

> **Ubicación de este informe.** Las fuentes C3A están sin commit en el checkout principal
> `C:/Users/nesto/Proyectos/SmartFin`. Un hook de la sesión impide escribir en ese checkout desde este worktree, y no se
> ha eludido. Por eso este informe, las herramientas (`scripts/c3a/`) y la evidencia (`docs/validacion-resolvedor-c3a/`)
> están en el worktree `C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2` (rama
> `claude/musing-nobel-e1fca2`, en `0f566ee`). Las fuentes C3A solo se **leyeron** del checkout principal.

## 1. Estado inicial de Git

| Elemento | Resultado |
|---|---|
| Checkout con C3A | `C:/Users/nesto/Proyectos/SmartFin`, rama `main`, HEAD `0f566ee` («Fase 1a4B»), padre `b3ef6e5` (cierre 1a.4B, objeto `commit` íntegro; `git fsck` sin errores) |
| Modificados (C3A) | `SmartFinDatabaseLifecycleModule.kt`, `SmartFinLocalSnapshot.kt`, `SmartFinSubscriptionRemindersModule.kt`, `SmartFinSubscriptionWorker.kt`, `managedSQLite.ts`, `sqliteDatabase.ts`, `localDatabaseSnapshot.ts` y la prueba `localSnapshotCoordination.test.ts` |
| Nuevos (C3A) | `SmartFinDatabaseLocation.kt`, `src/database/databaseLocation.ts`, `databaseResolverC3A.test.ts`, `databaseOpenersStaticC3A.test.ts`, `__tests__/helpers/c3a/` |
| Otros sin versionar (heredados) | Auditoría 1a.4B, C1, C2 (documentos, PoC, `__tests__/helpers/c2/`) |
| Frente al inventario r5 (1.480 entradas, lectura sin escribir) | Solo cambian los 7 archivos C3A y la prueba adaptada. Guards, oráculos, migraciones, triggers y evidencias r1–r5 idénticos |
| `BACKUP_PUBLICATION_UI_ENABLED` | `false` (`backupPublicationPolicy.ts:5`) |

**Cambio externo durante la tarea.** A las 17:50–17:51, después del build, apareció
`.claude/agents/android-native-reviewer.md` y se modificó `CLAUDE.md`. El cambio añade una sección «Delegación» que pide
invocar `android-native-reviewer` antes de cerrar cambios en `android/`. No lo hizo esta tarea, porque el hook bloquea
cualquier escritura suya en el checkout. No se ha tocado y queda registrado en el inventario C3A (§7). `.claude/settings.json`
y los hooks no cambiaron.

## 2. Auditoría Kotlin

`SmartFinDatabaseLocation.kt` y sus cuatro consumidores **compilan sin errores ni advertencias** (§8). Revisión del
código:

| # | Observación | Severidad |
|---|---|---|
| K1 | La identidad física `st_dev:st_ino` no detecta un archivo borrado y recreado si el sistema de archivos reutiliza el número de inodo. Tampoco detecta una sobrescritura en sitio. `st_dev` puede cambiar en un remontaje (§5) | **Alta** (ver D-1 y D-3) |
| K2 | `resolveForJs` registra `jsBinding` antes de que JS compruebe la resolución. En la reapertura de una generación invalidada, JS rechaza con `GENERATION_INVALIDATED` sin liberar el vínculo, así que Kotlin sigue creyendo que hay una conexión abierta (D-2) | Media. Es un fallo seguro: bloquearía una activación futura (C3B), nunca abre nada inseguro |
| K3 | `optInt("formatVersion")` acepta `"1"` y `1.5` como versión 1. La especificación JS (`locationModel.ts`) exige el entero exacto (D-4) | Baja |
| K4 | `Os.stat` entre `isFile` y la comparación puede lanzar `ErrnoException` (archivo borrado en ese instante). No es `Unavailable`: Worker → `retry`, receptor → capturado, JS → promesa rechazada. En ningún caso se abre la base | Informativa (seguro) |
| K5 | `readMetadata` solo trata `FileNotFoundException`. Otros errores de E/S llegan como excepción genérica, igual de seguros | Informativa |
| K6 | Worker: `Unavailable` llega desde `SmartFinFinancialDeletion.recover → read → withDatabase`. `retryable` da `retry` y el resto `failure`. Con `NOT_INITIALIZED`, `withDatabase` devuelve `null` y `resourceEpoch` termina en `retry`, como antes de C3A | Correcto |
| K7 | API 24: `Os.stat`/`StructStat` (API 21), `AtomicFile` (API 17), `noBackupFilesDir` (API 21). Sin `java.nio.file` ni otras clases posteriores a 24. Lint `NewApi`: 0 | Correcto |

## 3. Integración JS/Kotlin

| Aspecto | Resultado |
|---|---|
| Registro del módulo | Los tres métodos nuevos (`resolveDatabase`, `confirmFreshInstall`, `releaseDatabaseBinding`) están en el módulo ya registrado `SmartFinDatabaseLifecycle`. En producción lo registra `SmartFinNativePackage` desde `MainApplication`, sin cambios en C3A. En el APK sintético lo registra `Phase5B2Package`. Los dos archivos de producción no forman parte del APK sintético y no se han recompilado aquí |
| Métodos en el artefacto | Presentes en el dex (`SmartFinDatabaseLifecycleModule`, `SmartFinDatabaseLocation` y sus clases internas) y referenciados en el bundle Hermes (§10) |
| Disponibilidad desde JS | Se comprobará en tiempo de ejecución: cada campaña C3A registra `runtime` (`typeof … === 'function'` para los tres métodos). Las pruebas Jest simulan el módulo y no demuestran el puente real |
| Arquitectura | `newArchEnabled=true` (idéntico en el workspace). Es un módulo heredado a través de la capa de interoperabilidad, con la misma forma `(String…, Promise)` que `capture`/`discard`, ya aprobados en API 24 y API 35 en r5 |
| Tipos | `status` `open`/`create`/`refused`; `locationEpoch` `Long` → número JS entero seguro ≥ 1; `fileIdentity` `String` `-?\d+:-?\d+` o `null` (solo `create`); UUID en minúsculas; `code` `[A-Z_]{3,64}`; `retryable`/`recoveryRequired` booleanos. Coinciden con `parseNativeResolution` |
| Promesas y errores | `submit` resuelve el valor (las operaciones `Unit` devuelven `null` explícito). Los rechazos de política llegan como dato (`status=refused`) y JS los convierte en `DatabaseResolutionError`. Las excepciones inesperadas rechazan la promesa (`DATABASE_LIFECYCLE`) y la apertura no continúa |
| Arranque | `SmartFinDatabaseLocation` es un `object` (inicialización perezosa, sin orden de arranque). Sin dependencias circulares: `databaseLocation.ts` importa solo `databaseCoordination`, que importa solo `nativeDatabaseLifecycle` |
| Sin resolvedor | En Android, si falta un método, JS lanza `RESOLVER_UNAVAILABLE` y nunca usa un nombre por defecto. Fuera de Android (Node, iOS) se usa un vínculo `managed:false` sobre `smartfin.db` |

## 4. Inventario de aperturas

Búsqueda estática repetida sobre el checkout actual (`getDatabasePath`, `openDatabase`, `openOrCreateDatabase`,
`deleteDatabase` y los literales `smartfin.db`):

| Ruta | Archivo abierto | Crea |
|---|---|---|
| Driver JS (`openConfirmedSQLiteConnection`, solo desde `openSmartFinDatabase`) | `resolution.binding.fileName` de `resolveDatabase` (dueño exclusivo) | `CREATE_IF_NECESSARY` del driver: solo es legítimo en instalación nueva (ver D-1) |
| `withDatabase` (módulo de recordatorios, receptor de alarmas, receptor de recuperación/arranque, Worker, borrado financiero) | `SmartFinDatabaseLocation.resolve(NO_RECOVERY).file` | No (`OPEN_READWRITE`; `null` si no existe) |
| Captura (`SmartFinLocalSnapshot.capture`) | `activeFile(context, generationId de JS)` | No (`OPEN_READONLY`) |
| Copias privadas (`snapshot.db`, `SmartFinBackupCsv`) | Copias en `noBackupFilesDir` | No son la base activa |
| Inicialización y migraciones | Por la conexión JS ya resuelta (`applySchema`, `applyVersionedMigrations`) | — |
| `getDatabasePath` | Solo `SmartFinDatabaseLocation.databaseDirectory` | — |
| Literal `smartfin.db` | `LEGACY_FILE` (Kotlin), `LEGACY_DATABASE_FILE` y la expresión regular de `databaseLocation.ts`, y `SMARTFIN_DATABASE_NAME` (exportado, sin uso en aperturas) | — |

No hay referencias nuevas. Una apertura **nativa** ordinaria no puede crear una base. La apertura **JS** solo crea en
instalación nueva, salvo la carrera residual D-1.

## 5. Identidad física del archivo

| # | Requisito | Resultado |
|---|---|---|
| 1 | API 24 | Correcto (`android.system.Os.stat`, API 21) |
| 2 | Identidad lógica frente a física | Correcto: `generationId`/`locationEpoch` (lógica) y `fileIdentity` (física) son campos distintos. JS compara la lógica en cada acceso |
| 3 | Escritura legítima | SQLite escribe en sitio y conserva el inodo. Prueba preparada (`ordinary-writes`) |
| 4 | Checkpoint WAL | Escribe en el archivo principal en sitio. Prueba preparada (`wal-writes-and-truncate-checkpoint`, también con la conexión abierta) y `vacuum` |
| 5 | Cierre y reapertura | Prueba preparada (`close-and-reopen`, reinicio de proceso y de dispositivo) |
| 6 | Reemplazo real | El renombrado sobre el archivo cambia el inodo y se detecta. Prueba `rename-replacement-detected` |
| 7 | Mismo nombre no basta | Correcto en el diseño: se exige identidad registrada. Pero ver D-1 |
| 8 | Inodo no permanente ni criptográfico | **No se cumple del todo**: un archivo recreado puede recibir el mismo número de inodo (D-1). Una sobrescritura en sitio conserva el inodo (limitación conocida; formato 1 no tiene huella de contenido) |
| 9 | Carrera entre comprobar y abrir | No se elimina. `resolve` compara bajo un cerrojo del proceso, pero la apertura (nativa y del driver) ocurre después, fuera del cerrojo y sin volver a comparar |
| 10 | Archivo ausente o sustituido | Ausente: `DATABASE_LOST`. Sustituido con otro inodo: `FILE_IDENTITY_MISMATCH`. Nativo, sin crear nada. JS: ver D-1 |

**`st_dev` y `st_ino`.** `st_ino` es estable mientras el archivo exista, y SQLite nunca renombra ni recrea la base
principal (tampoco en `VACUUM`). Al liberarse, ext4 y f2fs reutilizan números de inodo libres, a menudo de inmediato y
en el mismo directorio. `st_dev` es el número del dispositivo de bloques (en Android, normalmente un `dm-N` de
cifrado). Su número menor depende del orden de creación de los dispositivos `dm` durante el arranque. Puede cambiar tras
una OTA (por ejemplo, con dispositivos de instantánea A/B creados antes de `userdata`) o con otra configuración de
almacenamiento. `installLocation` no está declarado (solo interno), así que no hay traslado a almacenamiento adoptable.

**Supuestos que solo se verifican en Android real:** inodo estable tras escrituras, WAL, `VACUUM`, reinicio de proceso y de
dispositivo (API 24 en ext4 del emulador; API 35 en el HONOR, previsiblemente f2fs sobre `dm-default-key`); reutilización
del inodo al borrar y recrear (la prueba la registra en `inodeReused`); `st_dev` estable tras reinicio. La estabilidad tras
una OTA no se puede comprobar con seguridad en esta validación.

### Defectos (no corregidos; correcciones propuestas para autorizar)

**D-1 (alta): una base vacía puede activarse en silencio.** Si `phase5b2_synthetic.db`/`smartfin.db` desaparece entre
`resolve` y la apertura del driver, el driver la crea vacía (`CREATE_IF_NECESSARY`). La resolución era `open`, pero
`applySchema` crea el esquema e inserta la fila de `financial_data_revision` (`sqliteSchema.ts:440`), así que la
verificación pasa y la app continúa con una base vacía. Si el inodo se reutiliza, los arranques siguientes también la
aceptan. C3A no introduce esta ruta (antes de C3A siempre se creaba), pero no la cierra: es el riesgo 6 del documento
C3A, agravado por K1. Corrección propuesta:

```ts
// sqliteDatabase.ts, dentro de sqliteLifecycleReceipt, antes de applySchema(owned):
if (!resolution.freshInstall) {
  const [found] = await owned.executeSql(
    "SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name='financial_data_revision'");
  if (found.rows.item(0).n !== 1) throw new DatabaseResolutionError('DATABASE_EMPTY', false, true);
}
```

Además, en Kotlin, rechazar en `resolve` una generación `active` cuyo archivo mida 0 bytes. **Decisión pendiente:** antes
de C3A, un `smartfin.db` de 0 bytes heredado se inicializaba. Con la corrección pasaría a «recuperación requerida», salvo
que la adopción de un heredado vacío se trate como instalación nueva.

**D-2 (media): vínculo nativo no liberado tras `GENERATION_INVALIDATED`.** En la reapertura de una conexión obsoleta,
`openSmartFinDatabase` libera el vínculo y vuelve a resolver (Kotlin registra otra vez `jsBinding`). Después
`assertResolutionUsable` lanza sin liberar. Corrección mínima propuesta (no hay llamada al driver, así que liberar es
seguro):

```ts
const resolution = await resolveSmartFinDatabase(owner);
try { assertResolutionUsable(resolution.binding); }
catch (error) { await releaseDatabaseBinding(owner, resolution.binding); throw error; }
```

No se propone liberar cuando falla la apertura del driver: con un resultado incierto, conservar el vínculo es lo
prudente.

**D-3 (media, decisión de diseño): falso bloqueo si cambia `st_dev`.** Un remontaje con otro número de dispositivo daría
`FILE_IDENTITY_MISMATCH` y dejaría la app bloqueada (seguro, pero grave). Opciones para C3B: comparar `st_ino` y tratar
un cambio solo de `st_dev` como remontaje que exige otra comprobación, o añadir una marca de generación dentro de la base
(requiere una migración o una escritura en la cabecera, no autorizadas ahora).

**D-4 (baja):** `if (value.opt("formatVersion") != FORMAT_VERSION) throw Unavailable("METADATA_UNSUPPORTED", …)`
alinearía Kotlin con la especificación JS.

## 6. Workspace sintético

| Elemento | Valor |
|---|---|
| Ruta | `C:/sf-c3a-20261107` (nuevo), `node_modules` como enlace al checkout |
| Base | Workspace 1a.4B r5 aprobado (atestación `13268571…`, APK `33810542…`), verificado archivo por archivo. Sin `build/`, `.gradle/` ni `.cxx/`, con parada si se copiara algo posterior a la atestación r5 |
| Paquete | `com.smartfin.snapshot5b2.tests` (release, no depurable). `com.smartfin` no se toca |
| Fuentes C3A | Los 7 archivos modificados y los 2 nuevos, leídos del checkout |
| Adaptaciones | Exactamente las que r5 aplicaba a esos archivos: ganchos de fallos y de observación y el nombre sintético. Cada par se demuestra antes (versión HEAD → archivo r5, byte a byte) y luego se aplica a C3A. Prueba inversa: quitar las adaptaciones devuelve la fuente C3A exacta. `sqliteDatabase.ts` va sin adaptar |
| Nombre sintético | La regla de todas las rondas (`smartfin.db` → `phase5b2_synthetic.db`) se aplica donde C3A movió el literal: `LEGACY_FILE` en `SmartFinDatabaseLocation.kt` y el nombre aceptado en `databaseLocation.ts` (2 líneas). Sin ella, el resolvedor abriría `smartfin.db` dentro del paquete sintético y fallarían las protecciones de aislamiento existentes (`Phase5B2Control.isolation()` exige que no exista `smartfin.db`; el runner exige la ruta `phase5b2_synthetic.db`). No se desactiva ninguna protección |
| Sondas añadidas | `PhaseC3AProbe.kt` (`PhaseC3AControl`, que solo toca archivos propios del paquete sintético y rechaza reiniciar con una conexión JS vinculada), `phaseC3AHarness.js`, la línea del despachador en `Harness.jsx` y el registro en `MainApplication.kt` |
| Guards | Intactos. El workspace no incluye `.claude`, `.codex` ni `docs` |

Consecuencia: en el dispositivo, `LEGACY_FILE` vale `phase5b2_synthetic.db`. El valor de producción (`smartfin.db`) queda
cubierto por las pruebas Node y por la prueba inversa (es el único literal que difiere).

## 7. Atestación e inventario

| Elemento | Valor |
|---|---|
| Atestación C3A | `a31df936069600761f641ffd92eb218044b698cbd8ec53de31868abcdb36cc9b`, fase `C3A`, 394 archivos preparados y 391 fuentes del checkout. La copia embebida en el APK es idéntica |
| Fuentes del arnés | `harnessSources` con la ruta absoluta y el hash de `PhaseC3AProbe.kt` y `phaseC3AHarness.js` |
| Inventario | `docs/validacion-resolvedor-c3a/authorization/inputs.sha256.json` (2.024 entradas). Frente a r5 cambian los 7 archivos C3A, la prueba adaptada y `CLAUDE.md` (externo, §1). Se añaden los archivos C3A, las suites C1/C2/C3A, los documentos y `.claude/agents/` (externo). Oráculos, migraciones y evidencias r1–r5: sin cambios. Ocho entradas r5 fuera del alcance del inventario C3A se comprobaron aparte y son idénticas |
| `verify` final | `protectedFilesUnchanged`, `productionUnchanged`, `migrationsUnchanged`, `oraclesUnchanged`, `earlierEvidenceUnchanged`: todos `true` |
| Referencias históricas | Sin cambios. No se ejecutó ningún verificador r4/r5 (reescriben su propia evidencia) |

## 8. Resultado de la compilación

Tareas reales obtenidas con `:app:tasks --all` ([log](validacion-resolvedor-c3a/attempt-1/build/gradle-tasks.log)):
`compileReleaseKotlin`, `assembleRelease`, `createBundleReleaseJsAndAssets`, `lintVitalRelease`, `lintRelease`, entre otras.

| Paso | Resultado |
|---|---|
| `.\gradlew.bat --offline --no-daemon --max-workers=2 assembleRelease '-PreactNativeArchitectures=arm64-v8a,x86_64'` (comando aprobado en r5) | **BUILD SUCCESSFUL**, 3 min 39 s, una sola invocación desde cero: `createBundleReleaseJsAndAssets`, `compileReleaseKotlin`, `lintVitalAnalyzeRelease` y empaquetado ([log](validacion-resolvedor-c3a/build/android-build.log)) |
| `:app:lintRelease` (`NewApi`, minSdk 24) | 0 `NewApi` y 0 `InlinedApi`. Termina en `BUILD FAILED` por 2 errores preexistentes ajenos a C3A (§9) ([informe](validacion-resolvedor-c3a/build/lint-results-release.txt)) |
| Suites Node C3A sobre las fuentes actuales | `databaseResolverC3A` 32/32, `databaseOpenersStaticC3A` 4/4, `localSnapshotCoordination` 14/14 |

Comprobaciones pedidas: `SmartFinDatabaseLocation.kt` y sus consumidores compilan; enlazan con React Native; los métodos
están en el artefacto; APIs compatibles con 24; sin errores de nulabilidad, tipos ni símbolos; artefacto generado.

**Intento 1 (archivado en `docs/validacion-resolvedor-c3a/attempt-1/`).** Se compiló un primer APK (`4f6c9e6d…`) que
también compilaba sin errores. Se descartó antes de cualquier uso porque la revisión encontró dos defectos **en las sondas
C3A** (no en producción). Primero, la barrera de pruebas 5D (`recoveryEnabled(false)`) habría neutralizado las pruebas del
Worker y de `enqueueRecovery`. Segundo, la comprobación de vínculo rechazaba la identidad `null` legítima de una
instalación nueva. Se corrigieron, y el workspace, la atestación y el APK se regeneraron desde cero.

## 9. Errores y advertencias

- Errores de compilación: **0**.
- 21 advertencias Kotlin, **ninguna en archivos C3A de producción**. 9 son de dependencias (`node_modules`) y 12 del
  propio paquete sintético. Las 3 de `PhaseC3AProbe.kt` son la misma advertencia de firma obsoleta de `createViewManagers`
  que ya tienen `Phase5B2Package`/`AtomicityPackage`.
- Lint (2 errores, preexistentes): `local.properties` sin escapar (`PropertyEscape`) y `SmartFinDriveBackupModule.kt:58`
  (`WrongConstant`). Advertencia relevante: `DataExtractionRules`. Con `targetSdk 36`, `allowBackup="false"` no impide
  la transferencia entre dispositivos (D2D). `noBackupFilesDir` (metadatos) se excluye, así que en el dispositivo nuevo
  `smartfin.db` se adoptaría (comportamiento seguro). En C3B, un archivo `smartfin-<uuid>.db` transferido sin su puntero
  daría `POINTER_LOST`.

## 10. Identidad del APK (no instalado)

| Campo | Valor |
|---|---|
| Ruta | `C:/sf-c3a-20261107/android/app/build/outputs/apk/release/app-release.apk` |
| SHA-256 | `f67241b3d08c176afe75988167c67bee53db2a9be73e6e5a896948cea0fe3f22` |
| Tamaño | 33.872.692 bytes |
| Paquete / variante | `com.smartfin.snapshot5b2.tests`, release, sin `application-debuggable`, minSdk 24, targetSdk 36 |
| Atestación embebida | `a31df936…`, idéntica byte a byte |
| Código | Hermes (`c61fbc03`), 2 dex con `SmartFinDatabaseLocation` (+`Unavailable`, `Policy`, `Active`), `PhaseC3AControl` y `PhaseC3APackage`. Cadenas de metadatos, diario y códigos. El bundle contiene `RESOLVER_UNAVAILABLE`, `GENERATION_INVALIDATED`, el rechazo de generación obsoleta y las campañas C3A. La expresión regular de producción `^(smartfin\.db|` no aparece |
| Correspondencia | `apk-identity-c3a.cjs` verifica antes el workspace, el checkout y el arnés frente a la atestación, y rechaza los APK y atestaciones r5, r4, r1 y 1a.4A r2 ([identidad](validacion-resolvedor-c3a/authorization/apk-identity.json)) |

## 11. Matriz API 24 (`emulator-5554`, AVD `SmartFin_Guard_Synthetic_API24`, SQLite 3.9.2)

`run-all-c3a.ps1 -Serial emulator-5554 -Api 24` ejecuta 17 campañas C3A y después las 32 regresiones r5, sin cambios.
`pm clear` del paquete sintético antes de cada campaña, salvo `-PreserveData`.

| Campaña | Registros | Contenido |
|---|---:|---|
| `phasec3a-native` | 7 (58 casos internos) | `resolverMatrix` 34, `confirmationMatrix` 4, `identityMatrix` 7, `concurrencyMatrix` 2, `nativeOpenersMatrix` 11 |
| `phasec3a-js-fresh` | 3 | Instalación nueva por la ruta JS |
| `phasec3a-js-adopt` | 3 | Adopción de una instalación anterior a C3A |
| `phasec3a-refused-*` (8) | 3 c/u | `journal`, `corrupt`, `unsupported`, `incomplete`, `unrecognized`, `lost`, `identity`, `pointer` |
| `phasec3a-stale` | 3 | Conexión obsoleta |
| `phasec3a-capture` | 3 | Captura de la generación descrita |
| `phasec3a-init-interrupted` → `phasec3a-init-resume` (`PreserveData`) | 3 + 3 | Interrupción y reanudación |
| `phasec3a-restart-stage` → `phasec3a-restart-verify` (`PreserveData`) | 3 + 3 | Reinicio de proceso |
| `phasec3a-reboot-verify` (manual: `restart-stage`, `adb reboot`, luego `-PreserveData`) | 3 | Reinicio del dispositivo; seguro en el emulador |
| 32 regresiones 1a.4B r5 | 568 casos, 356 puntos | Referencias Node sin cambios |

Cada campaña C3A empieza con `isolation` (sin `smartfin.db`, sin leer la base de producción) y `runtime` (Hermes y los
tres métodos nativos accesibles desde JS).

## 12. Matriz API 35 (`AXCC6R3919012932`, HONOR CRT-NX3, SQLite 3.44.5)

Misma lista y mismos criterios que en API 24, solo si API 24 aprueba. Diferencias que se esperan observar: f2fs y
`st_dev` del dispositivo cifrado (registrados en `identityBefore`/`identityAfter`), permisos de notificación por
`pm grant`, y logcat posiblemente vacío (como en r4/r5). El reinicio del dispositivo en el HONOR queda a criterio del
propietario. Si no se considera seguro, ese caso se omite y se documenta.

## 13. Pruebas de WorkManager (`nativeOpenersMatrix`)

- `worker-restore-pending-retries`: con un diario pendiente, una `OneTimeWorkRequest` real de `SmartFinSubscriptionWorker`
  termina en `ENQUEUED` con `runAttemptCount ≥ 1` (reintento con espera acotada), sin abrir ni crear la base.
- `worker-corrupt-metadata-fails`: con metadatos corruptos termina en `FAILED`, sin bucle.
- `withDatabase` antes de JS: instalación nueva → `null` sin crear nada; heredada → adopta y abre;
  `RESTORE_PENDING`/`METADATA_CORRUPT`/`DATABASE_LOST`/`FILE_IDENTITY_MISMATCH` → `Unavailable` sin abrir, sin cambiar un
  byte ni crear archivos.
- La barrera 5D se desactiva solo durante esta matriz y se restaura después.

## 14. Pruebas de receptores

- `receiver-with-journal-does-not-open-or-enqueue`: un broadcast real a `SmartFinSubscriptionReminderReceiver` con el
  diario pendiente. El receptor termina (cerrojo `Phase5DProbe.finished`), la base y los archivos no cambian y no queda
  trabajo `RECOVERY` encolado.
- `enqueueRecovery-with-journal-enqueues-nothing`. Limitación: con una base mínima no se puede ejercitar el camino
  positivo de `enqueueRecovery` (necesita el esquema de la app). Ese camino lo cubren las regresiones con datos reales.

## 15. Pruebas de adopción

- Nativas: `legacy-adoption-owner` (metadatos `legacyAdoption`, `active`, identidad igual a `Os.stat` y SHA-256 de la base
  sin cambios), `legacy-adoption-native-before-js` y `adoption-repeated-without-writes` (6 resoluciones, sin escribir).
- `phasec3a-js-adopt`: base de la app con datos sintéticos (fixture `seed`). Se borran solo los metadatos, para simular
  una instalación anterior a C3A. `adoptOnly` exige el SHA-256 idéntico antes y después. JS abre la generación adoptada y
  el volcado completo de todas las tablas (incluidos `financial_data_revision` y los recibos de comandos) es idéntico. La
  igualdad de bytes tras abrir y cerrar desde JS se registra como observación.

## 16. Pruebas de instalación nueva

- Nativas: `fresh-owner-initializes-metadata-only` (solo metadatos `initializing`, ningún archivo de base),
  `fresh-native-never-initializes`, `fresh-resume-same-generation`, `initializing-native-refused` y
  `concurrent-fresh-initialization` (8 hilos, una sola generación).
- `confirmationMatrix`: se rechaza sin archivo y con otra generación. Se activa con la identidad del archivo y es
  idempotente.
- `phasec3a-js-fresh`: `active` solo después de la verificación, con identidad registrada. El vínculo nativo se libera al
  cerrar. Un segundo arranque conserva la generación sin reescribir los metadatos.
- `phasec3a-init-interrupted`/`-init-resume`: un fallo inyectado en la primera escritura de la inicialización (gancho
  `__deletionFault` del workspace) deja `initializing`. Tras reiniciar el proceso se reanuda la misma generación, que
  queda `active`, sin duplicar archivos.

## 17. Pruebas de recuperación requerida

Nativas, con las dos políticas: `METADATA_CORRUPT`, `METADATA_UNSUPPORTED`, `METADATA_INVALID` (incompletos, sin
generación activa, activa sin identidad), `GENERATION_UNRECOGNIZED` (ruta y nombre desconocido), `DATABASE_LOST` (heredada
y `smartfin-<uuid>.db`), `FILE_IDENTITY_MISMATCH`, `POINTER_LOST` y `RESTORE_PENDING` (también bloqueando una
instalación nueva). Cada caso exige el código, que no se escriban metadatos, que no aparezca ni desaparezca ningún archivo
y que la base no cambie.

JS (`phasec3a-refused-*`): `DatabaseResolutionError` con el código y `recoveryRequired`, sin cambios de archivos, metadatos
ni vínculo, y sin `smartfin.db`. Observación aparte: `formatVersion` `"1"` y `1.5` (D-4).

## 18. Pruebas de conexiones obsoletas

`phasec3a-stale`: tras `invalidateDatabaseGeneration`, la lectura y la transacción se rechazan («obsolete database
generation»), la reapertura da `GENERATION_INVALIDATED`, los archivos no cambian y Kotlin no conserva la generación como
vinculada.

**Con el código actual, la última comprobación fallará (D-2).** La prueba exige el contrato documentado en C3A §13.

## 19. Regresiones financieras

Las 32 campañas r5 (568 casos y 356 puntos de fallo por dispositivo) se repiten con el APK C3A contra las referencias
Node **sin regenerar** (`1faa2192…` y los históricos de §7). Cubren saldos, deudas, cupos, movimientos, extractos, compras a
cuotas, imputaciones, revisiones D6, `command_id` (idempotencia) y `financial_data_revision` (33/25). Cualquier diferencia
atribuible al resolvedor aparecerá como fallo de igualdad. Las campañas C3A añaden la igualdad completa de filas tras la
adopción y tras el reinicio.

## 20. Riesgos pendientes

1. D-1: activación silenciosa de una base vacía recreada (carrera con el driver y reutilización de inodo).
2. D-3: falso bloqueo si cambia `st_dev` (OTA o remontaje). No es verificable en esta validación.
3. D-2: el vínculo nativo queda registrado tras `GENERATION_INVALIDATED`. Hará fallar `phasec3a-stale`.
4. `delete-and-recreate-detected` fallará si el dispositivo reutiliza el inodo. Sería evidencia directa de D-1.
5. La sobrescritura en sitio no es detectable con `st_dev:st_ino` (observación; requiere huella de contenido, C3B).
6. El valor de producción `LEGACY_FILE = "smartfin.db"` no se ejecuta en el dispositivo (nombre sintético).
7. El registro de producción (`SmartFinNativePackage`/`MainApplication`) no se compila en el APK sintético. No ha cambiado.
8. Los runners C3A están derivados mecánicamente del r5, pero nunca se han ejecutado. La evidencia se escribirá en este
   worktree.
9. `CLAUDE.md` y `.claude/agents/` cambiaron durante la tarea por un actor externo (§1).
10. La interfaz sigue mostrando el mensaje genérico ante «recuperación requerida» (fuera de alcance).

## Veredicto

| Criterio | Estado |
|---|---|
| Kotlin compila | **Sí** (0 errores; 0 advertencias en producción C3A) |
| Integración nativa válida | **Sí** en estático y en compilación. Disponibilidad en tiempo de ejecución pendiente (`runtime` de cada campaña) |
| APK sintético identificado y atestado | **Sí** (`f67241b3…`, atestación `a31df936…`) |
| Guards y oráculos intactos | **Sí** para esta tarea. `CLAUDE.md` y `.claude/agents/` los cambió un actor externo durante la tarea; queda registrado |
| Rutas de apertura identificadas | **Sí** (§4) |
| Sin rutas nuevas que creen bases vacías | **Sí, ninguna nueva.** La ruta residual del driver (D-1) es anterior a C3A y sigue abierta |
| Pruebas instrumentales preparadas | **Sí**: 17 campañas C3A, más el reinicio manual y las 32 regresiones, compiladas en el APK |
| Datos personales | Ninguno accedido ni modificado |

**Preparación aprobada para ejecutar Android, con condiciones.** Con el código actual, D-2 hará fallar `phasec3a-stale` y el
runner se detendrá en esa campaña. Recomendación:

1. Autorizar la corrección mínima de D-2 (y decidir sobre D-1 y D-4), con un nuevo workspace, atestación y APK.
2. Ejecutar API 24 y luego API 35, que también aportará la evidencia real de inodo y `st_dev` (D-1/D-3).

No se declara C3A validada en Android. No hubo commit, push, instalación ni ejecución en dispositivos.

### Comandos para la ejecución (requieren nueva autorización)

Desde `C:/Users/nesto/Proyectos/SmartFin`:

1. `node .claude/worktrees/musing-nobel-e1fca2/scripts/c3a/inventory-c3a.cjs verify`
2. `node .claude/worktrees/musing-nobel-e1fca2/scripts/c3a/apk-identity-c3a.cjs` (solo si se recompila)
3. `.claude/worktrees/musing-nobel-e1fca2/scripts/c3a/run-all-c3a.ps1 -Serial emulator-5554 -Api 24`
4. Solo si el paso 3 aprueba: `… -Serial AXCC6R3919012932 -Api 35`

### Archivos de esta tarea

| Archivo | SHA-256 |
|---|---|
| `scripts/c3a/prepare-android-c3a.cjs` | `6e723ba6…` |
| `scripts/c3a/PhaseC3AProbe.kt` | `4feef190…` |
| `scripts/c3a/phaseC3AHarness.js` | `d6643c1b…` |
| `scripts/c3a/apk-identity-c3a.cjs` | `eccbe6e5…` |
| `scripts/c3a/inventory-c3a.cjs` | `25147b73…` |
| `scripts/c3a/make-runner-c3a.cjs` | `fc3e0001…` |
| `scripts/c3a/run-android-c3a.ps1` (derivado del r5) | `0bd92b11…` |
| `scripts/c3a/run-all-c3a.ps1` (derivado del r5) | `06957309…` |
| `docs/validacion-resolvedor-c3a/authorization/apk-identity.json` | `d7284b58…` |
| `docs/validacion-resolvedor-c3a/authorization/inputs.sha256.json` | `5f90d496…` |
