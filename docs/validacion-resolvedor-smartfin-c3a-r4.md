# C3A r4: arnés de adopción en dos procesos y nuevo APK sintético

8 de noviembre de 2026, America/Bogota. Se aplica la **opción A** autorizada: solo cambia el arnés sintético. Producción, el
driver parcheado, las referencias y los guards son idénticos a r3. El APK nuevo está compilado, identificado y atestado.
**No se instaló ni se ejecutó nada en Android.** C3A no está validada en Android.

## 1. Causa del fallo r3 y estado de los metadatos de B

En r3, `phasec3a-js-adopt` hacía todo en **un único proceso JS**:

1. `seed()` abría una instalación nueva; la generación A quedaba activa en `databaseLocation.ts` (`current = A`).
2. Se cerraba la base.
3. La sonda borraba los metadatos.
4. `adoptOnly` registraba la generación B.
5. La apertura JS resolvía B, y `isDatabaseBindingCurrent` la rechazaba porque `current` seguía siendo A: «SQLite connection
   belongs to an obsolete database generation».

Se reprodujo en Node **sin reiniciar módulos** (`phaseC3AAdoptionR4.test.ts`, escenario r3):

- el rechazo se produce;
- **B queda persistida** en los metadatos del resolvedor (`legacyAdoption`, con la identidad del archivo);
- el SHA-256 de la base no cambia, así que no hay escrituras financieras ni en `schema_migrations` o
  `financial_data_revision`;
- `jsBinding` vuelve a `null`;
- un segundo intento en el mismo proceso sigue fallando (`openingFailure` queda fijado).

**Por qué no equivale a una actualización real:** una versión nueva siempre arranca en un proceso nuevo, con `current` sin
definir. El fallo procede de mezclar en un mismo proceso dos instalaciones distintas. No se califica como defecto de
producción; ver §4 y §16.

## 2. Ubicación de los metadatos y oráculos elegidos

| Pregunta | Respuesta (código) |
|---|---|
| Dónde persisten | Fuera de SQLite: `noBackupFilesDir/smartfin-database-location.json`, escrito con `AtomicFile` (`SmartFinDatabaseLocation.writeMetadata`) |
| Qué escribe la adopción | Solo ese archivo (más el temporal de `AtomicFile`). Antes, `inspect` abre la base en `OPEN_READONLY \| NO_LOCALIZED_COLLATORS`, con un manejador que no borra: no escribe, no crea `android_metadata` y no migra |
| Triggers | Ninguno: no hay escritura en SQLite, así que no hay trigger de `financial_data_revision` |

**Oráculo:** como los metadatos viven fuera del archivo SQLite, se exige **el mismo SHA-256 de la base antes y después de
adoptar**, medido con el archivo cerrado y consistente (`adoptOnly` devuelve `before`/`after`; la etapa B lo exige y lo
compara con la etapa A). Además se exige el volcado completo idéntico tras abrir desde JS. En la variante WAL, los bytes del
archivo principal se comparan antes y después de la adopción, y las filas pendientes del `-wal` deben aparecer en el
volcado.

## 3. Por qué se corrige el arnés

El contrato que se quiere probar es «una base heredada válida se adopta en un proceso nuevo sin cambiar su contenido».
La campaña r3 no lo reproducía. Cambiar producción (opción B) alteraría la semántica de D-2 sin evidencia de un defecto real.

## 4. Prueba negativa en el mismo proceso, y después del reinicio

`phasec3a-js-adopt-same-process` conserva el escenario r3. Exige:

- el rechazo «obsolete database generation», con mensaje, `name` y `code` registrados;
- SHA-256 de la base y lista de archivos sin cambios;
- metadatos sin cambios por el rechazo (registrados antes y después: B persistida);
- un segundo intento también rechazado;
- ninguna base creada.

`phasec3a-js-adopt-same-process-restart` se ejecuta en un **proceso nuevo real** (`force-stop` verificado y relanzamiento).
Exige los mismos metadatos y bytes, y registra si B **se acepta** (mismo volcado y la generación persistida) o **se rechaza**
con un código tipado.

En Node, tras reiniciar, **B se acepta** con las mismas filas. Clasificación: **comportamiento aceptado con riesgo**. El
rechazo es seguro, pero el mensaje describe como obsoleta una generación más nueva y el bloqueo dura hasta reiniciar el
proceso. Se propone para decisión en C3B (§16). No se cambió producción.

## 5. Adopción en dos procesos, con variante WAL

**Etapa A** (`phasec3a-js-adopt-stage`, paquete sintético limpio). `scripts/c3a/phaseC3ALegacyR4.ts` crea
`phase5b2_synthetic.db` **sin el resolvedor**:

- `openConfirmedSQLiteConnection` del driver, como en cualquier versión anterior a C3A;
- conexión gestionada sin `DatabaseBinding`;
- el esquema vigente con el mismo conjunto diferido que `applySchema`, y las migraciones versionadas (versión 5; C3A no
  cambió el esquema);
- la historia real de 1a.4B (`runPhase1A4BIdempotency`): compras a cuotas, abonos extraordinarios con `command_id`,
  imputaciones, revisiones y reversión D6;
- escrituras contadas con `total_changes()`.

Antes de terminar exige que no haya metadatos ni `jsBinding`, y registra:

- nonce de proceso, PID, hora de arranque y `BOOT_COUNT`;
- SHA-256 con el archivo cerrado, identidad `st_dev:st_ino`, tamaños de archivo;
- volcado completo y resumen: recuentos, `schema_migrations`, `financial_data_revision`, `command_id`.

Por último escribe un marcador con su nonce.

**Variante WAL** (`phasec3a-js-adopt-wal-stage`): igual, más `PRAGMA journal_mode=WAL` y dos transacciones confirmadas que se
quedan en el `-wal` (exige tamaño mayor que 0 y las filas visibles). **No cierra la conexión**: el `force-stop` la deja como
la dejaría una versión terminada de forma abrupta.

**Etapa B** (`phasec3a-js-adopt-verify` / `-wal-verify`, proceso nuevo, sin `pm clear`). Lee la **copia del host** de la
etapa A (no archivos que la propia etapa B pueda modificar) y exige:

1. Un proceso nuevo: nonce de `Application.onCreate` distinto, creación posterior, otra hora de arranque. El PID no basta.
2. El marcador de la etapa A presente, lo que prueba que no se limpiaron los datos.
3. Ningún metadato ni `jsBinding` previos: la conexión JS anterior no existe.
4. La misma identidad física.
5. El mismo SHA-256 (no WAL) o un `-wal` todavía pendiente (WAL).
6. Una adopción que no cambia un byte, con metadatos `legacyAdoption` y la identidad de la etapa A.
7. Ningún archivo de base creado ni eliminado.
8. La conexión JS ligada a la generación adoptada.
9. El volcado completo idéntico al del host, con `schema_migrations`, `financial_data_revision` y el número de movimientos
   iguales (sin duplicados), y en la variante WAL las filas pendientes presentes.

## 6. Evidencia entre etapas

`scripts/c3a/run-c3a-twostage-r4.ps1`, una ejecución por par:

1. Ejecuta la etapa A con `-KeepRunning`.
2. **Extrae y calcula el hash** de `result.json` antes de la etapa B.
3. Ejecuta `am force-stop com.smartfin.snapshot5b2.tests` y **confirma con `pidof` y `ps`** que el proceso terminó, con un
   bucle que comprueba el estado y un límite de 15 s, no una espera fija.
4. Empuja la copia del host a `Android/data/<paquete>/files/phasec3a-stageA.json` y comprueba su MD5.
5. Ejecuta la etapa B con `-PreserveData` (relanzamiento con `am start`).
6. Calcula el veredicto conjunto con `verify-twostage-r4.cjs`.

El veredicto falla si falta una etapa, si alguna no pasó, si la evidencia A cambió tras el hash, si la etapa B leyó una
copia distinta de la del host, si el nonce es el mismo o si el proceso A seguía vivo. El nonce se crea en
`Application.onCreate` del `MainApplication` sintético (`PhaseC3AProcess.onApplicationCreate()`, antes de cargar React
Native).

**Efectos del `force-stop`:** mata el proceso, cancela las alarmas y el trabajo de WorkManager del paquete sintético y lo
deja *stopped* hasta `am start`. No afecta a ninguna aserción de la etapa B: la recuperación está desactivada por el arnés,
como en todas las campañas C3A.

## 7. Archivos del arnés

| Archivo | Antes (r3) | Después (r4) |
|---|---|---|
| `scripts/c3a/PhaseC3AProbe.kt` | `9306a732…` | `539855e2…` ([diff](validacion-resolvedor-c3a-r4/probe-r3-to-r4.diff): solo añade `PhaseC3AProcess`, `processIdentity`, `stageMarker`, `readHostEvidence` y `fileSizes` en `state()`) |
| `scripts/c3a/phaseC3AHarness.js` | `2f272537…` | `fc41adf9…` ([diff](validacion-resolvedor-c3a-r4/harness-r3-to-r4.diff): `phasec3a-js-adopt` sustituida por los tres pares; `runtime` registra el proceso) |
| `scripts/c3a/phaseC3ALegacyR4.ts` | — | `50172f23…` (nuevo) |
| `scripts/c3a/verify-twostage-r4.cjs` | — | `b01a266d…` (nuevo) |
| `scripts/c3a/run-c3a-twostage-r4.ps1` | — | `ca77a78a…` (nuevo) |
| `MainApplication.kt` del workspace (sintético) | `onCreate` sin nonce | `PhaseC3AProcess.onApplicationCreate()` |
| Herramientas `*-r4.*` | — | Derivadas por sustitución exacta de las r3 (con hash fijado) |

Todos los casos existentes se conservan. `resolverMatrix` sigue con 28 llamadas a `case()`.

## 8. Producción intacta

- **Hash del árbol de producción** (fuentes atestadas `src/`, `android/` y el driver instalado): r3
  `1e81c7d91620dd87ce5d4b33a8b218ff2a691b99d6cb7092c7206aaa737e59e1` = r4 `1e81c7d9…`.
- `r4DifferencesFromR3` = `MainApplication.kt`, `PhaseC3AProbe.kt`, `phaseC3AHarness.js` y `phaseC3ALegacyR4.ts`; cero
  diferencias en las 391 fuentes del checkout.
- Driver: la fuente del workspace (`196e56b6…`) y el dexdump de `SQLitePlugin`/`DBRunner` son instrucción por instrucción
  iguales a r2 y r3 (sin `CREATE` para las generaciones registradas, manejador que no borra).

## 9. Pruebas Node y regresiones

**`phaseC3AAdoptionR4.test.ts`, 13/13:**

- la base heredada se construye sin llamar al resolvedor (`resolveDatabase` y `verifyOpenedDatabase` no se invocan), sin
  metadatos y con la historia completa;
- la fuente del constructor no usa el resolvedor;
- adopción en un «proceso nuevo»: mismo SHA-256, mismo volcado, `schema_migrations` y `financial_data_revision` iguales,
  y solo una escritura de metadatos;
- variante WAL sobre una imagen de cierre abrupto: las filas pendientes se conservan;
- escenario r3 sin reiniciar módulos (§1, §4);
- veredicto conjunto: un par correcto se aprueba; la evidencia A alterada, el mismo nonce, la etapa B ausente o no aprobada
  y el proceso A vivo se rechazan;
- fuente del arnés y del runner (comparación con el host, `force-stop` y `pidof`, sin `pm clear`).

Límite: en Node, «proceso nuevo» es `jest.resetModules`, no un reinicio real de Android.

| Verificación | Resultado |
|---|---|
| Jest completo (`C:/sf-c3a-r2-lf`, base `0f566ee` + conjunto de cambios) | **1.667 aprobadas, 0 fallos, 14 omitidas** (103 suites, 7 omitidas) ([log](validacion-resolvedor-c3a-r4/logs/jest-full.log)) = 1.654 + 13 |
| Incluidas | C3A, C3A r2, sonda r3, aperturas estáticas, C2, PoC C1, auditoría de respaldos, equivalencia 1a.4B y abonos extraordinarios 1a.4B |
| `npx tsc --noEmit` | Sin errores |
| `npm run lint` | 0 errores; las 5 advertencias preexistentes (`phase5e3`, `phase6a`, `phase6b`) |
| `git diff --check` | Limpio |

Ningún oráculo regenerado.

## 10. Hooks y guards

En el worktree, `.claude/` y `AGENTS.md` siguen en `0f566ee`; no se modificaron. Inventario r4 `verify`: guards, oráculos,
migraciones y evidencias anteriores sin cambios.

El checkout principal avanzó durante la tarea por commits **del propietario**:

- `124cd3b`;
- después `fc0c114`, con el revisor de seguridad, las skills de fase y campaña, el hook `reviewer-reminder`,
  `settings.json`, CI y `CLAUDE.md`.

Esos commits no tocan `src`, `android`, `scripts`, pruebas, migraciones ni evidencias. Las fuentes C3A sin commit siguen
idénticas al manifiesto de importación. No se revirtieron ni eludieron.

## 11. Workspace y árbol base

- `C:/sf-c3a-r4-20261108`, nuevo, desde el r5 verificado.
- Fuente: `C:/sf-c3a-r2-lf` = **misma base que r3 (`0f566ee`)** más el conjunto de cambios C3A del worktree. No incorpora
  `124cd3b` ni `fc0c114`.
- El preparador comprueba:
  - el conjunto de cambios, byte a byte contra el worktree;
  - los archivos que el propietario cambió después de `0f566ee`, contra su contenido en `0f566ee` (fines de línea
    normalizados);
  - el resto, byte a byte contra el checkout principal.

## 12. APK

| Campo | Valor |
|---|---|
| Ruta | `C:/sf-c3a-r4-20261108/android/app/build/outputs/apk/release/app-release.apk` |
| SHA-256 | `694d77ad5acb72ab9edadfb376d025872491fad42bb733b3dc6020555b457e9d` |
| Tamaño | 33.921.212 bytes |
| Paquete y variante | `com.smartfin.snapshot5b2.tests`, release, no depurable, minSdk 24 |
| Bundle | Hermes `c61fbc03` |
| Compilación | `assembleRelease` offline, **BUILD SUCCESSFUL** en 3 min 39 s ([log](validacion-resolvedor-c3a-r4/build/android-build.log)). Se ejecutaron el driver Java, el bundle, Kotlin y `lintVital`; las advertencias son las mismas que en r3, ninguna en producción C3A |
| `lintRelease` | 0 `NewApi`/`InlinedApi`; los 2 errores preexistentes |
| Contenido verificado | `PhaseC3AProcess` (incluida la llamada desde `onCreate`), `processIdentity`, `readHostEvidence` y las campañas r4 en el dex y en Hermes |
| Rechazados | Los APK de r3, r2, r1 e intento 1 |
| Identidad | [apk-identity.json](validacion-resolvedor-c3a-r4/authorization/apk-identity.json) `7f2b2f95…` |

## 13. Atestación

`e2be08ef2501f88eb5b45c2a966f4b408447c3d86eb773d32ae12069bc7a27c8`, fase `C3A r4`, 395 archivos. Está embebida en el APK de
forma idéntica e incluye `r4DifferencesFromR3`, `productionTreeSha256` y `c3aR3Superseded`. Inventario
`870ed1cb…` (2.054 entradas).

## 14. Runners, terminaciones y relanzamientos

`run-android-c3a-r4.ps1` y `run-all-c3a-r4.ps1` se derivan de r3 con las mismas comprobaciones (identidad del APK y de
la atestación, paquete, aislamiento, `com.smartfin` sin cambios, mutex por dispositivo, sin sobrescribir evidencias) y la
misma política de detención. `run-c3a-twostage-r4.ps1` es nuevo.

| Campaña o par | Terminaciones (`am force-stop` del paquete sintético) | Relanzamientos |
|---|---|---|
| Cada campaña ordinaria (como en r3) | Una antes de lanzar y otra al terminar | `am start` |
| Par `adopt` | Antes de A, la explícita tras A (verificada con `pidof` y `ps`), la previa al lanzamiento de B (sin efecto) y una al terminar B | `am start` para A y para B |
| Par `adopt-wal` | Igual; la terminación tras A ocurre con la conexión WAL abierta | Igual |
| Par `same-process` | Igual | Igual |
| `init-resume`, `restart-verify` (como en r3) | Las del runner ordinario | `am start` con `-PreserveData` |

No hay reinicios del dispositivo en `run-all`. `phasec3a-reboot-verify` sigue siendo manual y, en el HONOR, requiere
autorización específica.

## 15. Recuento

| | r3 | r4 |
|---|---:|---:|
| Campañas C3A en `run-all` | 23 | **28** (sale `phasec3a-js-adopt`; entran 6, en 3 pares) |
| Regresiones r5 | 32 | 32 |
| Total por dispositivo | 55 | **60** |
| Casos de las matrices nativas (`phasec3a-native`) | 99 | 99 |

Los casos financieros de las regresiones no cambian: 568 casos y 356 puntos de fallo.

## 16. Riesgos abiertos

- **Identidad de dataset.** En API 24, borrar y recrear la base reutilizó el mismo inodo y la sustituta se aceptó.
  `st_dev:st_ino` no demuestra la continuidad financiera. El límite está aceptado, no aprobado; pendiente de C3B.
- **D-3.** Un cambio legítimo de `st_dev` puede provocar un bloqueo seguro. Sin reasignación automática.
- **Restauración.** No hay activación de generaciones restauradas; no se implementa ni se simula.
- **Rechazo por generación obsoleta** (sin corregir):
  - el mensaje llama obsoleta a una generación más nueva;
  - el bloqueo dura hasta reiniciar el proceso;
  - los metadatos de B quedan persistidos y, tras reiniciar, B se acepta (Node; Android en la campaña `-restart`);
  - candidato para C3B: comprobar la generación activa antes de adoptar.
- La ejecución real del arnés nuevo solo se demostrará en el dispositivo (la variante WAL de solo lectura en API 24, el
  empuje a `Android/data` en API 35).

## 17. Veredicto

**Preparación C3A r4 aprobada para ejecutar en Android**, con autorización posterior:

- la adopción se prueba con dos procesos reales, nonce y evidencia extraída entre etapas;
- la conexión obsoleta se sigue rechazando en el mismo proceso y su efecto posterior queda medido;
- los oráculos corresponden a la ubicación real de los metadatos;
- producción, driver, oráculos y guards no cambian (hash del árbol igual a r3);
- Jest, TypeScript, lint y `diff --check` aprueban; Kotlin compila;
- el APK `694d77ad…` está identificado y atestado (`e2be08ef…`);
- los runners están listos, con la política de detención de r3.

C3A **no** está validada. No se instaló ni se ejecutó nada, sin commit ni push.

Comandos para la ejecución futura, desde `C:/sf-c3a-r2-lf`:

```bash
node C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2/scripts/c3a/inventory-c3a-r4.cjs verify
```

```bash
C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2/scripts/c3a/run-all-c3a-r4.ps1 -Serial emulator-5554 -Api 24
```

Solo si API 24 aprueba por completo:

```bash
C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2/scripts/c3a/run-all-c3a-r4.ps1 -Serial AXCC6R3919012932 -Api 35
```

## 18. Ejecución Android r4, intento 1 (8 de noviembre de 2026): detenida en `phasec3a-driver-open-existing`

### 18.1 Incidencia previa: stash externo del worktree

Al iniciar, el worktree no estaba como se dejó. A las 23:30 del 7 de noviembre, un actor externo (el propietario o la
sincronización de la app) hizo `git stash` («Cambios antes de fusionar main», `f49570ef…`: 138 archivos, todo el trabajo
C3A) y fusionó `main` (`fc0c114`) en la rama del worktree. Con autorización expresa del propietario:

- Se aplicó ese stash concreto con `git stash apply f49570ef…`, sin `pop` ni `drop`; el stash se conserva. No había
  solapamiento con lo fusionado.
- `core.autocrlf=true` reescribió en CRLF los archivos restaurados. Los bytes exactos se recuperaron de fuentes
  verificables, sin adivinar (`scratchpad/restore-exact-bytes.cjs`, informe `restore-report.json`):
  - 59 archivos desde el árbol fuente LF `C:/sf-c3a-r2-lf`, verificado byte a byte con el worktree al preparar r4;
  - 31 desde los blobs del stash que coinciden con un hash registrado antes del stash;
  - 27 ya exactos.
- **Coinciden byte a byte:** la atestación r4 (`e2be08ef…`), las tres fuentes del arnés (`harnessSources`), las herramientas
  r4, los archivos de autorización r2/r3/r4 (`apk-identity` `97bfe941…`/`deb58b2c…`/`7f2b2f95…`, inventario r4 `870ed1cb…`)
  y el inventario r4 (`verify` sin cambios).
- **Desviación no recuperable:** 6 de las 70 evidencias r2/r3 no se pueden reconstruir byte a byte: los logs de los
  runners r2/r3 y los cuatro `logcat.txt`. Sus blobs no contienen `\r`: los originales tenían finales de línea mixtos (salida
  de `adb`/`logcat`) y la normalización de git los perdió. Su texto se conserva. Los `result.json` y las autorizaciones son
  exactos. No afecta a ninguna entrada de r4.

`main` siguió avanzando por commits del propietario (`9a5d8cc`, skills y guard). No tocan producción y las fuentes C3A del
checkout siguen idénticas al manifiesto. El worktree está ahora en `fc0c114` (fusión externa), más el trabajo restaurado;
el árbol fuente y el APK no cambian.

### 18.2 Verificaciones previas

- APK `694d77ad5acb72ab9edadfb376d025872491fad42bb733b3dc6020555b457e9d`, 33.921.212 bytes, release no depurable.
- Atestación `e2be08ef…`; 0 diferencias en el workspace, las 391 fuentes y el arnés.
- Hash del árbol de producción `1e81c7d9…` = r3.
- Inventario r4 limpio; destinos nuevos; sin emulador previo.

### 18.3 API 24 (`emulator-5554`, `SmartFin_Guard_Synthetic_API24`, arranque nuevo, SDK 24)

[Log](validacion-resolvedor-c3a-r4/android-run/android-api24.log), 2 min 32 s.

**Aprobadas 19 de 28 campañas** (los tres pares cuentan como 6 campañas):

| Campaña | Resultado |
|---|---|
| `phasec3a-native` | 8/8 registros; matrices **99/99** (`resolverMatrix` 65, `confirmationMatrix` 4, `verifyOpenedMatrix` 6, `identityMatrix` 9, `concurrencyMatrix` 2, `nativeOpenersMatrix` 13) |
| `phasec3a-js-fresh` | ✓ |
| Par **`adopt`** | ✓, veredicto del host `approved` |
| Par **`adopt-wal`** | ✓, veredicto del host `approved` |
| Par **`same-process`** | ✓, veredicto del host `approved` |
| `phasec3a-refused-*` (13: `journal`, `corrupt`, `unsupported`, `incomplete`, `unrecognized`, `lost`, `identity`, `pointer`, `legacy-empty`, `legacy-invalid`, `legacy-foreign`, `registered-empty`, `registered-foreign`) | ✓, todas: rechazo tipado por la ruta JS real, sin cambios de archivos ni de metadatos |
| **`phasec3a-driver-open-existing`** | **✗ (§18.5)** |
| `phasec3a-stale`, `phasec3a-capture`, `init-interrupted`/`init-resume`, `restart-stage`/`restart-verify` y las 32 regresiones | No ejecutadas |

En todas las campañas, `production-package-unchanged.json` vale `unchanged: true` (`com.smartfin` no está instalado en el
emulador).

### 18.4 Adopción en dos procesos reales (evidencia de API 24)

| | `adopt` | `adopt-wal` |
|---|---|---|
| PID etapa A → B | 4078 → 4265 | 4434 → 4590 |
| Arranque del proceso (`elapsedRealtime`) | 60402 → 66806 | 73087 → 79304 |
| Nonce `Application.onCreate` A → B | `57e85404…` → `d4bba198…` | `47460333…` → `de57e519…` |
| PID antes del `force-stop` / después | 4078 / ninguno (`pidof` y `ps`) | 4434 / ninguno |
| Copia del host empujada (MD5) | Igual | Igual |
| Identidad `st_dev:st_ino` A → B | `64512:115778` → igual | `64512:115772` → igual |
| SHA-256 de la base antes de adoptar | `256f2298…` (igual al de A) | `100b914b…` (igual; principal sin checkpoint) |
| `-wal` pendiente | — | 24.752 bytes en A y en B, antes de adoptar |
| Adopción | Bytes iguales antes y después; `legacyAdoption` | Igual |
| Historia (A = B) | 43 tablas, 2 movimientos, 1 imputación, 4 revisiones, 5 migraciones, `command_id` `cmd-1`, `financial_data_revision` 46 | Igual; `financial_data_revision` 48; las 2 filas confirmadas del `-wal` presentes |
| Volcado completo B frente a la copia del host de A | Idéntico | Idéntico |

Las transacciones del `-wal` estaban confirmadas y aparecen en B. El arnés no deja transacciones sin confirmar, así que no
hay ninguna que pudiera aparecer como confirmada. Los SHA-256 posteriores al cierre JS (`5b0c8427…`/`51355618…`) difieren
de A por la escritura legítima de SQLite al abrir y cerrar con el driver, no por la adopción; el volcado lógico es idéntico.

**Prueba negativa en el mismo proceso** (`same-process`, PID 4759 → 4914):

- Generación A `44f7eac2…`; B `1a9e76c0…` **persistida en los metadatos** mientras el proceso seguía ligado a A.
- Rechazo «SQLite connection belongs to an obsolete database generation» (`Error`, sin código tipado). Un segundo intento
  también se rechaza.
- `jsBinding` vuelve a `null`; ni la base ni los archivos cambian.
- **Tras reiniciar el proceso de verdad, B se acepta** con el mismo volcado.
- No apareció ningún estado con escrituras en dos generaciones.

### 18.5 Fallo de `phasec3a-driver-open-existing`

Error: `Unexpected driver refusal: Error: Could not open database`.

- **El parche nativo funciona** (logcat): `SQLitePlugin: Unexpected error opening database` →
  `java.lang.Exception: SmartFin: registered database missing; not created` en `SQLitePlugin.openDatabase(SQLitePlugin.java:395)`.
  La línea 395 es el `throw`, anterior a `SQLiteDatabase.openDatabase`, así que el driver no llega a abrir ni a crear el
  archivo.
- **La capa JS del driver descarta el mensaje nativo.** En `node_modules/react-native-sqlite-storage/lib/sqlite.core.js`,
  `openerrorcb` siempre entrega `newSQLError("Could not open database")`.
- La sonda exigía el texto nativo, igual que el sustituto Node, que pasaba el mensaje tal cual. **El sustituto Node no
  representaba al driver real.**
- **Consecuencia en producción (D-5, nuevo; no corregido):** `sqliteDatabase.ts` solo convierte el rechazo en
  `DATABASE_LOST` y libera el vínculo nativo si el error contiene «SmartFin: registered database missing». En el
  dispositivo eso **nunca ocurre**. Ante una desaparición entre resolución y apertura, el resultado real es:
  - un error genérico «Could not open database», no un `DATABASE_LOST` tipado;
  - `openingFailure` queda fijado;
  - `jsBinding` queda registrado en Kotlin.

  Es un **fallo seguro**: no se crea ni se abre ninguna base. Pero incumple el contrato D-1 de «error tipado» en ese caso.

**Opciones (requieren autorización):**

- **A (producción, recomendada):** ante cualquier fallo de apertura con `smartfinOpenExisting`, preguntar a Kotlin
  (`verifyOpenedDatabase`) en lugar de interpretar el texto. Devolvería el código tipado real (`DATABASE_LOST`,
  `FILE_IDENTITY_MISMATCH`…) y liberaría el vínculo si no hay conexión. No toca el driver. La campaña pasaría a comprobar
  la no creación mediante el listado nativo.
- **B (driver):** ampliar el parche a `sqlite.core.js` para propagar el mensaje nativo. Toca la capa JS del driver.

Ambas exigen un nuevo ciclo r5 (producción o driver, pruebas, workspace, atestación y APK).

### 18.6 Estado al detenerse

- No se reintentó, recompiló ni modificó nada.
- Emulador apagado. HONOR: nada instalado ni ejecutado.
- Inventario r4: `verify` sin cambios.
- Stash `f49570ef…` conservado.

**Veredicto.** C3A r4 **no** está validada en Android: 19 de 28 campañas C3A aprobadas en API 24, ninguna regresión
ejecutada y API 35 sin ejecutar.

Demostrado en el dispositivo:

- la adopción en dos procesos reales con datos financieros idénticos, también con WAL pendiente;
- la prueba negativa del mismo proceso y su aceptación tras reiniciar;
- D-1 en el resolvedor y en la ruta JS para todos los contenidos inválidos;
- el parche nativo del driver (el archivo ausente no se crea);
- D-4 en Kotlin, WorkManager y el receptor;
- la identidad física, incluida otra vez la reutilización de inodo (`64512:115125`, `limitationObserved`).

Pendiente:

- D-5 (el error tipado en la carrera);
- D-2 en el dispositivo (`phasec3a-stale`);
- la captura, la interrupción y el reinicio;
- las 32 regresiones;
- API 35.
