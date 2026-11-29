# C3A r2: corrección de D-1, D-2 y D-4 y preparación Android

7 de noviembre de 2026, America/Bogota. Correcciones aplicadas y probadas en Node; APK sintético nuevo compilado,
identificado y atestado. **No se instaló ni ejecutó nada en Android.** C3A no está validada en Android. D-3 sigue
pendiente de decisión.

> **Ubicación.** Por decisión del propietario, las fuentes C3A se importaron byte a byte del checkout principal a este
> worktree (`musing-nobel-e1fca2`, rama `claude/musing-nobel-e1fca2`, HEAD `0f566ee`), y las correcciones se aplicaron
> aquí. El checkout principal **no se ha tocado** (mismo `git status` que al inicio). Manifiesto de la importación:
> `docs/validacion-resolvedor-c3a-r2/import-manifest.json` (24 archivos, con hash). Se excluyeron los cambios externos
> en `CLAUDE.md` y `.claude/agents/`. Hay que trasladar esta rama al checkout principal para que las correcciones
> lleguen a producción.

## 1. Estado de Git

| | Inicio | Final |
|---|---|---|
| Checkout principal | `main` `0f566ee`; C3A sin commit (8 modificados, 2 nuevos de producción, pruebas y documentos); `CLAUDE.md` y `.claude/agents/android-native-reviewer.md` cambiados por un actor externo | Idéntico (no se escribió nada) |
| Worktree | `0f566ee`, limpio salvo las herramientas y la evidencia de C3A r1 | C3A importada + correcciones r2 (9 versionados modificados, 131+/23−; archivos nuevos en §11). Sin commit ni push |

El hook que impide escribir en el checkout principal se respetó.

## 2. Reproducción de D-1

`__tests__/databaseResolverC3AR2.test.ts` se escribió **antes** de corregir
([log](validacion-resolvedor-c3a-r2/logs/reproduction-before.log)): **15 fallos de 29**. El código anterior aceptaba
(«open accepted») cinco situaciones:

- una base registrada de 0 bytes;
- un `smartfin.db` heredado vacío, no SQLite o con esquema ajeno;
- un archivo borrado entre la resolución y la apertura: el driver lo creaba y la app lo inicializaba;
- un archivo sustituido entre la resolución y la apertura: se migraba sin volver a comprobarlo;
- un archivo registrado con esquema ajeno.

En todos los casos se ejecutaban sentencias de esquema y migraciones sobre la base incorrecta.

## 3. Causa y corrección de D-1

**Causa:** el driver crea cualquier base ausente (`CREATE_IF_NECESSARY`). La resolución solo comprobaba el nombre y
`st_dev:st_ino`. `applySchema` crea el esquema e inserta la fila de `financial_data_revision`, así que una base vacía
pasaba la verificación.

**Corrección**, en tres capas, sin migración nueva ni tablas nuevas:

1. **Kotlin: comprobación de contenido de solo lectura** (`SmartFinDatabaseLocation.inspect`). Se ejecuta antes de que
   nada abra la base para escribir:
   - 0 bytes → `DATABASE_EMPTY`;
   - cabecera distinta de `SQLite format 3\0` → `DATABASE_INVALID`;
   - si la cabecera es correcta, se abre con `OPEN_READONLY | NO_LOCALIZED_COLLATORS` y un manejador que nunca borra,
     y se exigen `accounts`, `categories` y `transactions` (presentes desde el primer esquema, `37726bd`); si faltan →
     `SCHEMA_UNRECOGNIZED`.

   Se aplica en la generación activa y en la adopción heredada: si falla, no se escriben metadatos y el archivo no se
   modifica.
2. **Verificación de la base efectivamente abierta**: nuevo `verifyOpened` / `verifyOpenedDatabase`. JS lo llama justo
   después de abrir el driver y **antes de cualquier sentencia de esquema o migración**. Kotlin vuelve a leer los
   metadatos y exige la misma generación (si no, `GENERATION_CHANGED`), el archivo presente, la misma identidad física
   y contenido SmartFin. Después, JS comprueba en solo lectura la estructura mínima (`SCHEMA_UNRECOGNIZED`). Si algo
   falla, se descarta la conexión, se libera el vínculo y no se migra.
3. **Driver sin `CREATE` para generaciones registradas** (§4).

Otras salvaguardas:

- Las aperturas nativas de la base activa (`withDatabase` y el origen de la captura) usan `KEEP_FILE`. El manejador por
  defecto de Android **borra** las bases que detecta como corruptas.
- `smartfin.db` nunca se elimina, sobrescribe ni reconstruye.
- La verificación de esquema no sustituye a la identidad de generación: ver §7.

## 4. Capacidad real del driver

`react-native-sqlite-storage` 6.0.1 (`SQLitePlugin.java`) **no puede abrir sin crear**. Para cualquier base de
`databases/` fuerza `OPEN_READWRITE | CREATE_IF_NECESSARY`. Solo admite solo lectura para recursos externos en
`filesDir`, que no sirven aquí. El propietario autorizó la adaptación mínima: el parche
`scripts/sqliteAndroidOpenExistingPatch.js`, aplicado por el `postinstall` existente después del parche de recuperación
aprobado.

- **Opción `smartfinOpenExisting: true`** (solo para generaciones registradas): abre con `OPEN_READWRITE` sin `CREATE`.
  Si el archivo falta, rechaza con «SmartFin: registered database missing; not created» y JS lo convierte en
  `DATABASE_LOST` con el vínculo liberado. Si desaparece después de esa comprobación, SQLite falla al abrir y tampoco
  crea nada. La reapertura del lock workaround reutiliza esos mismos flags.
- **Manejador de corrupción**: el driver nunca usa el manejador que borra.
- **Sin la opción**, el comportamiento es el de antes (instalación nueva).
- El parche falla cerrado ante otro diseño del driver y es idempotente (prueba `sqliteOpenExistingPatch.test.ts`, 3/3).

**Producción:** el `node_modules` instalado **no** se ha re-parcheado (lo comparten el checkout principal y los
workspaces). Hay que ejecutar `npm install`/`postinstall` en el checkout donde se integre. En el APK sintético, el
parche se aplica a la copia `vendor/sqlite` del workspace con la misma función.

## 5. Base heredada vacía

Un `smartfin.db` sin metadatos que esté vacío, no sea SQLite o no tenga la estructura mínima **no se adopta ni se trata
como instalación nueva**. Recibe `DATABASE_EMPTY`, `DATABASE_INVALID` o `SCHEMA_UNRECOGNIZED` con recuperación requerida,
sin escribir metadatos y con el archivo intacto (pruebas 6 y 6b). Antes de C3A, un archivo de 0 bytes se inicializaba;
ese cambio de comportamiento fue el aprobado.

## 6. Protección de la instalación nueva

Solo se crea cuando no hay metadatos, no hay `smartfin.db` ni generaciones, y el que abre es el dueño JS
(`initializing`). El driver crea el archivo; `verifyOpened` exige que exista y que la generación sea la misma; luego se
aplican el esquema, las migraciones y las verificaciones. **Solo entonces** `confirmFreshInstall` registra `active` con la
identidad física. Una inicialización interrumpida se reanuda con la misma generación (pruebas existentes de C3A).

## 7. Identidad física: garantías y límites

- Se detectan: sustitución por renombrado, archivo nuevo con otra identidad, archivo eliminado (sin creación), archivo
  vacío o ajeno aunque reutilice el inodo, y corrupción (sin borrarla).
- **No es distinguible**: otra base SmartFin **válida** colocada con la **misma** identidad `st_dev:st_ino` (reutilización
  de inodo tras borrar), o una sobrescritura en sitio con contenido SmartFin válido. La prueba 11 lo deja explícito
  (se acepta). Cerrarlo requiere una identidad persistente de dataset dentro de la base, que hoy no existe (C3B).
- La carrera resolución-apertura queda cerrada para la **creación**: el driver ya no puede crear un archivo para una
  generación registrada. Para la **sustitución**, `verifyOpened` la detecta después de abrir y antes de migrar, con el
  mismo límite de inodo reutilizado.

## 8. D-2

**Reproducción:** después de `GENERATION_INVALIDATED`, Kotlin seguía registrando la generación como conectada
(`jsBinding = 00000000-…-027`).

**Corrección:** si `assertResolutionUsable` rechaza, el vínculo se libera antes de propagar el error (no hubo llamada al
driver).

La prueba 14-16 verifica el estado posterior, no solo la excepción:

- la lectura y la escritura se rechazan;
- dos reaperturas sucesivas dan `GENERATION_INVALIDATED` con el vínculo nativo en `null`;
- la conexión queda `closed`;
- no hay reapertura del driver;
- el SHA-256 de la base no cambia.

## 9. D-4

**Reproducción:** la prueba estática detectaba `optInt("formatVersion")`, que acepta `"1"` y trunca `1.5`.

**Corrección:** `val version = value.opt("formatVersion"); if (version !is Int || version != FORMAT_VERSION)` →
`METADATA_UNSUPPORTED`. Se rechazan `"1"`, `1.5`, `1.0`, `true`, `null`, objetos, `4294967297` (`Long`), `-1` y `2`
(especificación: 9 casos × 2 políticas; sondas Android con texto JSON crudo). El comportamiento real de `org.json` en
Kotlin solo queda demostrado en el dispositivo (campaña `phasec3a-native`).

## 10. D-3 (pendiente)

No se reasigna ninguna identidad automáticamente: cualquier diferencia de identidad sigue dando
`FILE_IDENTITY_MISMATCH`. Criterios propuestos para C3B:

| Situación | `st_dev` | `st_ino` | Contenido | Señal adicional necesaria |
|---|---|---|---|---|
| Reapertura legítima | igual | igual | SmartFin | ninguna |
| Archivo sustituido | igual o distinto | distinto (o reutilizado) | cualquiera | identidad de dataset dentro de la base |
| Cambio de dispositivo de almacenamiento o remontaje | distinto | igual o distinto | SmartFin | identidad de dataset, `installationId` y huella de contenido |
| Actualización de Android (OTA) | posible cambio | igual | SmartFin | idem; registrar la versión de compilación del sistema para explicar el cambio |

Hasta diseñar y verificar esa recuperación, el rechazo controlado se mantiene. La campaña Android registrará
`st_dev`/`st_ino` antes y después de cada operación como evidencia.

## 11. Archivos

**Producción modificados por r2** (sobre C3A importada):

| Archivo | Cambio |
|---|---|
| `SmartFinDatabaseLocation.kt` | `inspect`, verificación en activa y adopción, `verifyOpened`/`verifyOpenedForJs`, `formatVersion` estricto, `KEEP_FILE` |
| `SmartFinDatabaseLifecycleModule.kt` | Método de puente `verifyOpenedDatabase` |
| `SmartFinSubscriptionRemindersModule.kt` | `withDatabase` abre con `KEEP_FILE` |
| `SmartFinLocalSnapshot.kt` | El origen de la captura se abre con `KEEP_FILE` |
| `src/database/databaseLocation.ts` | `verifyOpenedDatabase`, `REQUIRED_SMARTFIN_TABLES`, método nativo obligatorio |
| `src/database/sqliteDatabase.ts` | D-2; `smartfinOpenExisting`; verificación y estructura antes de cualquier esquema o migración; `DATABASE_LOST` tipado |
| `scripts/patchReactNativeSqliteStorage.js` | Aplica el parche nuevo |
| `scripts/sqliteAndroidOpenExistingPatch.js` | Nuevo (parche del driver) |

**Pruebas:**

- Nuevas: `databaseResolverC3AR2.test.ts` (29) y `sqliteOpenExistingPatch.test.ts` (3).
- Adaptadas solo en los simuladores, sin cambiar aserciones de comportamiento: `databaseResolverC3A.test.ts` (sustituto
  de `verifyOpenedDatabase`), `localSnapshotCoordination.test.ts` (responde `create` cuando el archivo aún no existe; antes
  respondía `open` siempre, lo que ahora se rechaza correctamente) y `databaseOpenersStaticC3A.test.ts` (inventario
  ampliado con la apertura de inspección de solo lectura y `KEEP_FILE`).
- `__tests__/helpers/c3a/locationModel.ts`: especificación con `inspect`, `verifyOpened` y `activeFile`.

**Sin cambios:** lógica de abonos extraordinarios, D6, cálculos financieros, migraciones, triggers, oráculos, hooks,
guards, `BACKUP_PUBLICATION_UI_ENABLED` (`false`) e interfaz.

## 12. Pruebas Node (los 20 casos obligatorios)

`databaseResolverC3AR2.test.ts`, 29/29 tras corregir ([log](validacion-resolvedor-c3a-r2/logs/reproduction-after.log)).
Correspondencia:

- 1 instalación nueva;
- 2 registrada válida (abre sin `CREATE`; la primera sentencia es un `SELECT` de verificación);
- 3 desaparecida;
- 4 de 0 bytes;
- 5 heredada válida;
- 6 y 6b heredada vacía, no SQLite y ajena;
- 7 sustituida antes de abrir (sin sentencias de esquema);
- 8 eliminada entre resolución y apertura (no se crea);
- 8b driver sin parche que crea en la carrera, con identidad nueva o reutilizada (**ninguna migración**; el archivo
  accidental no recibe el esquema);
- 9 esquema incorrecto;
- 10 archivo nuevo con el mismo nombre;
- 11 reutilización de inodo, con el límite explícito;
- 12-13 escritura legítima, cierre y reapertura;
- 14-16 conexión invalidada, lectura y escritura;
- 17 y 17b `formatVersion`;
- 18 WorkManager antes de JS;
- 19 receptor con recuperación pendiente;
- 20 respaldo de la generación activa.

En los casos con datos, el SHA-256 y la huella C2 de la base no cambian.

## 13. Regresiones financieras

Las equivalencias 1a.4B, 1a.4A, 1a.3B, 1a.3A, 1a.2, 6B.3 y 6A, `extraordinaryInstallmentPaymentPhase1a4B`, C2, la PoC C1
y la auditoría de respaldos están todas aprobadas en el Jest completo. Las referencias se comprueban por hash y no se
regeneraron.

## 14. TypeScript, ESLint y Jest

| Verificación | Resultado |
|---|---|
| `npx tsc --noEmit` | Sin errores ([log](validacion-resolvedor-c3a-r2/logs/tsc.log)) |
| ESLint (archivos modificados y nuevos) | 0 errores, 0 advertencias |
| `git diff --check` y espacios finales en archivos nuevos | Limpios |
| Jest completo, fuente con los bytes del checkout principal (`C:/sf-c3a-r2-lf`) | **1.639 aprobadas, 0 fallos, 14 omitidas** (101 suites, 7 omitidas) ([log](validacion-resolvedor-c3a-r2/logs/jest-full-aligned.log)). Repetido antes sobre un clon todo en LF, con el mismo resultado ([log](validacion-resolvedor-c3a-r2/logs/jest-full-lf.log)) |
| Jest completo en el propio worktree | 17 fallos en 7 suites, **todos por el entorno**: el worktree convierte LF→CRLF (`core.autocrlf=true`) y esas suites comparan hashes fijados sobre los bytes reales de oráculos y evidencias. Comprobado: los mismos archivos tienen otro SHA en el worktree (p. ej. `validacion-fase1a3a/node/results.json`: `cbfd7108…` frente a `19b01c30…`). No tocan código C3A ([log](validacion-resolvedor-c3a-r2/logs/jest-full.log)) |

1.639 = 1.607 (línea base C3A) + 29 + 3. La intermitencia conocida de `subscriptionAtomicityPhase4` no apareció.

**Árbol fuente r2.** `C:/sf-c3a-r2-lf` es un clon local en `0f566ee`. Sus archivos versionados son byte a byte iguales a
los del checkout principal (10.854 alineados; solo diferían en fin de línea, verificado), salvo el conjunto de cambios,
que es igual byte a byte al del worktree, y `CLAUDE.md`, que conserva HEAD. El preparador r2 lo verifica entero en cada
ejecución. Es la raíz desde la que deben ejecutarse los runners r2.

## 15. Compilación Kotlin

`assembleRelease` offline con el comando auditado: **BUILD SUCCESSFUL** en 3 min 16 s
([log](validacion-resolvedor-c3a-r2/build/android-build.log)). Compilaron el driver Java parcheado, Kotlin, el bundle
Hermes y `lintVital`. Hay 0 errores y ninguna advertencia en archivos C3A de producción; las 3 de `PhaseC3AProbe.kt` son
de firma obsoleta, iguales a las de r1. `lintRelease`: 0 `NewApi`/`InlinedApi`; solo los 2 errores preexistentes
(`local.properties`, `SmartFinDriveBackupModule.kt:58`).

**Intento 1 (archivado):** el bundle falló al resolver `@babel/runtime` porque el `node_modules` del workspace era un
enlace a otro enlace. Se corrigió en el preparador (enlace directo al `node_modules` del checkout principal, igual que en
r1). La atestación no cambió.

## 16. Workspace nuevo

`C:/sf-c3a-r2-20261107`, nuevo, desde el r5 verificado, paquete `com.smartfin.snapshot5b2.tests`. Se aplicaron las mismas
adaptaciones r5 demostradas (HEAD → r5, con prueba inversa), el nombre sintético, las sondas r2 y el parche del driver en
`vendor/sqlite`. Diferencias con r5: los 13 archivos de r1 más el driver. Guards, migraciones, triggers y referencias
están intactos.

**Sondas r2:**

- `resolverMatrix`: heredado y registrado vacío, no SQLite y ajeno, y 9 variantes de `formatVersion`.
- `verifyOpenedMatrix` (6 casos).
- `identityMatrix`: borrado y recreación con estructura válida (registra `inodeReused`/`limitationObserved`), recreación
  vacía nunca aceptada, y corrupción rechazada y **conservada**.
- `nativeOpenersMatrix`: `withDatabase` sobre base vacía y ajena.
- Campañas JS nuevas: `phasec3a-refused-{legacy-empty, legacy-invalid, legacy-foreign, registered-empty,
  registered-foreign}` y `phasec3a-driver-open-existing` (el driver parcheado en el dispositivo: un archivo ausente se
  rechaza y no se crea; uno existente se abre).

## 17. APK y atestación

| Campo | Valor |
|---|---|
| APK | `C:/sf-c3a-r2-20261107/android/app/build/outputs/apk/release/app-release.apk` |
| SHA-256 | `e1f7345802264a6ccf9a1a165b6235dcfdcde2ea7f4b40a43c1b3cc87e88d357` |
| Tamaño | 33.880.504 bytes; release no depurable, minSdk 24, targetSdk 36, Hermes `c61fbc03` |
| Atestación | `e57b06487b1adc0ff55a65e76900f130de8e3e575014f4276808b650d6a5501b` (fase `C3A r2`), embebida idéntica |
| Contenido verificado | Clases C3A; `verifyOpenedDatabase`, `DATABASE_EMPTY`, `SCHEMA_UNRECOGNIZED`, `GENERATION_CHANGED` y `verifyOpenedMatrix` en el dex; `smartfinOpenExisting` y el mensaje del driver parcheado; el bundle con el código r2 |
| Rechazados | Los APK de C3A r1 (`f67241b3…`) y del intento 1 (`4f6c9e6d…`) y sus atestaciones (`a31df936…`, `32f24d75…`); también r5, r4, r1 y 1a.4A |
| Identidad | [apk-identity.json](validacion-resolvedor-c3a-r2/authorization/apk-identity.json) |

## 18. Integridad

Inventario r2 ([inputs](validacion-resolvedor-c3a-r2/authorization/inputs.sha256.json), 2.039 entradas). Frente a r5 solo
cambian los 7 archivos de producción C3A, la prueba adaptada y `patchReactNativeSqliteStorage.js`. Los dos archivos
nuevos de producción son los de C3A. Guards, oráculos, migraciones y evidencias anteriores: sin cambios (`verify`: todos
`true`). `.claude/agents/{financial-reviewer, mechanical, scout}.md` aparecen como «añadidos» solo porque el inventario r5
no cubría esa carpeta; están en HEAD sin cambios. El checkout principal y sus cambios externos (`CLAUDE.md`,
`android-native-reviewer.md`) no se tocaron.

## 19. Riesgos restantes

1. Otra base SmartFin válida con el **mismo** `st_dev:st_ino` (inodo reutilizado) o sobrescrita en sitio no es
   detectable sin una identidad de dataset en la base (C3B).
2. D-3: un cambio de `st_dev` bloquea (seguro, pero grave). Pendiente de decisión.
3. El parche del driver no está aplicado en el `node_modules` de producción hasta ejecutar `postinstall` en el checkout
   integrado. Sin él, la protección cae en la capa 2: la base creada por accidente se rechaza y no se migra, pero el
   archivo vacío sí llega a crearse.
4. La comprobación de contenido abre la base en solo lectura en cada resolución nativa. En el dispositivo hay que
   confirmar la compatibilidad con WAL en API 24 y el coste.
5. Una corrupción profunda con cabecera y tablas mínimas legibles pasa la inspección. Ya no se borra, pero se detectará
   más tarde (integridad o consultas).
6. Las correcciones viven en este worktree; hay que integrarlas en el checkout principal.
7. El comportamiento Kotlin real (`org.json`, `Os.stat`, inspección, driver) no se ha ejecutado en el dispositivo.

## 20. Recomendación para Android

Preparación corregida **aprobada para ejecutar Android**:

- no existe una ruta demostrada que acepte en silencio una base vacía;
- las aperturas existentes no crean bases (driver parcheado y comprobado en Node y en las sondas);
- lo heredado se trata de forma segura;
- D-2 deja un estado coherente;
- `formatVersion` es estricto;
- la lógica financiera no cambia;
- Node aprueba, Kotlin compila y el APK está identificado y atestado.

Siguiente paso (requiere autorización), desde `C:/sf-c3a-r2-lf`:

1. `node <worktree>/scripts/c3a/inventory-c3a-r2.cjs verify`
2. `<worktree>/scripts/c3a/run-all-c3a-r2.ps1 -Serial emulator-5554 -Api 24`
3. Solo si el paso 2 aprueba: `… -Serial AXCC6R3919012932 -Api 35`

Prestar atención a `inodeReused`, `limitationObserved` y a los valores de `st_dev`, como evidencia para D-3. No se
declara Android aprobado por las pruebas Node.

### Herramientas r2 (worktree)

| Archivo | SHA-256 |
|---|---|
| `scripts/c3a/prepare-android-c3a-r2.cjs` | `4b66cdfd…` |
| `scripts/c3a/apk-identity-c3a-r2.cjs` | `be2923b6…` |
| `scripts/c3a/inventory-c3a-r2.cjs` | `d2c020a9…` |
| `scripts/c3a/run-android-c3a-r2.ps1` (derivado del runner C3A por sustitución exacta) | `ceb8e97a…` |
| `scripts/c3a/run-all-c3a-r2.ps1` | `572f2b56…` |
| `scripts/c3a/PhaseC3AProbe.kt` / `phaseC3AHarness.js` | `bc396556…` / `2f272537…` |
| `scripts/sqliteAndroidOpenExistingPatch.js` | `a680b430…` |

## 21. Ejecución Android r2, intento 1 (7 de noviembre de 2026): detenida en la primera campaña por un defecto de la sonda

**Verificaciones previas: todas superadas.**

- Checkout principal `main` `0f566ee`, sin cambios respecto al inicio.
- Worktree `claude/musing-nobel-e1fca2` `0f566ee`. Fuente `C:/sf-c3a-r2-lf` `0f566ee`.
- Sin campañas en curso.
- APK `e1f7345802264a6ccf9a1a165b6235dcfdcde2ea7f4b40a43c1b3cc87e88d357` y atestación
  `e57b06487b1adc0ff55a65e76900f130de8e3e575014f4276808b650d6a5501b`, iguales a `apk-identity.json`.
- Inventario `aaaf5d1386355360e49ca2d37de7c06edce4c52f01b0141150ba223fcbce2dc8`; `verify` sin cambios.

**Parche del driver compilado: demostrado** ([prueba](validacion-resolvedor-c3a-r2/android-run/driver-proof/README.md)).

- Gradle compiló la copia `vendor/sqlite` parcheada (SHA-256 `196e56b6…`, igual a la atestación), no el `node_modules` sin
  parche (`dba0b39c…`). La tarea `compileReleaseJavaWithJavac` se ejecutó (no se reutilizó caché) y la clase es posterior
  a la fuente.
- En el bytecode javac **y en el dex del APK**:
  - `DBRunner` fija los flags a 0 (`OPEN_READWRITE`, sin `CREATE_IF_NECESSARY` = `0x10000000`) con
    `smartfinOpenExisting`;
  - `openDatabase` comprueba `File.isFile()` y lanza «SmartFin: registered database missing; not created»;
  - la apertura usa `SQLitePlugin$1`, un manejador de corrupción vacío.

**API 24** (`emulator-5554`, `SmartFin_Guard_Synthetic_API24`, arranque nuevo con `-no-snapshot-save`;
[log](validacion-resolvedor-c3a-r2/android-run/android-api24.log), 19 s):

| Campaña | Resultado |
|---|---|
| `phasec3a-native` | `isolation` ✓, `runtime` ✓ (los cuatro métodos nativos, `verifyOpenedDatabase` incluido, son accesibles desde JS en el puente real) y `resolverMatrix` **✗** |
| Resto (C3A y las 32 regresiones r5) | No ejecutadas |

Error: `org.json.JSONException: Expected ':' after not at character 6 of {not json`.

**Causa (sonda, no producción).** En `PhaseC3AProbe.kt`, `case()` calcula primero el resultado del resolvedor real, que
ya captura cualquier excepción. Después registra los metadatos con `metadataJson()`, que hace
`JSONObject(metadata().readText())` sin protección. En el primer caso de metadatos corruptos (`metadata-corrupt-RECOVERY_OWNER`,
contenido `{not json`) esa línea lanza y aborta toda la matriz. Los siete casos anteriores (instalación nueva, adopción,
repetición) se ejecutaron, pero su resultado se perdió con la excepción: **no cuentan como evidencia**. El mismo defecto
afectaría a `state()` y, por tanto, a la campaña `phasec3a-refused-corrupt`. Estaba ya en r1, que nunca se ejecutó, y
las pruebas Node no lo cubren porque no ejecutan la sonda Kotlin.

**Corrección propuesta (sin aplicar).** Que `metadataJson()` no falle con un texto no JSON:

```kotlin
private fun metadataJson(): JSONObject? = if (!metadata().isFile) null else metadata().readText().let { text ->
  try { JSONObject(text) } catch (_: Exception) { JSONObject().put("unparsedText", text) }
}
```

Solo cambia la sonda sintética. Producción, oráculos y runners no se tocan. Exige un nuevo workspace, una nueva
atestación y un nuevo APK, y por tanto **una nueva autorización** para recompilar.

**Estado al detenerse.**

- No se reintentó nada ni se recompiló.
- Emulador apagado; el paquete sintético queda instalado, como en rondas anteriores.
- `com.smartfin` no está instalado en el emulador (metadatos de producción idénticos antes y después:
  `production-package-unchanged.json`, `unchanged: true`).
- HONOR: no se instaló ni ejecutó nada.
- `inventory-c3a-r2.cjs verify`: guards, producción, migraciones, oráculos y evidencias anteriores sin cambios.

**Veredicto.** C3A r2 **no** está validada en Android. D-1, D-2 y D-4 siguen sin demostrarse en el dispositivo, excepto lo
siguiente: el parche del driver está presente en el APK, y el puente nativo expone `verifyOpenedDatabase` a JS. D-3 y la
identidad persistente del dataset siguen pendientes de C3B.
