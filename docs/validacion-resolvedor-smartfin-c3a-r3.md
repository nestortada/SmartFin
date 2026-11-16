# C3A r3: corrección de la sonda Kotlin y nuevo APK sintético

7–8 de noviembre de 2026, America/Bogota. Solo se ha corregido la sonda sintética. Producción, el driver parcheado y
el arnés JS son idénticos a r2. Nuevo APK compilado, identificado y atestado. **No se instaló ni se ejecutó nada en
Android.** C3A no está validada en Android.

## 1. Causa del fallo r2 (confirmada)

`scripts/c3a/PhaseC3AProbe.kt:70` (r2, SHA-256 `bc3965561d0495131e86e2319171693575283e1999eb21c5bffc47c0a914c6a4`, igual
al de la atestación r2):

```kotlin
private fun metadataJson(): JSONObject? = if (metadata().isFile) JSONObject(metadata().readText()) else null
```

`case()` primero calcula el resultado del resolvedor real, `outcome(policy)`, que ya capturaba `Unavailable`. Después
registra la evidencia en la línea 135 con `metadataJson()`. Con los metadatos corruptos intencionados (`{not json`), el
resolvedor devolvió `METADATA_CORRUPT`, pero `JSONObject(texto)` de la sonda lanzó `JSONException` y abortó la matriz.
`state()` (línea 482) usa la misma función, así que `phasec3a-refused-corrupt` habría fallado igual al llamar a
`arrange("corrupt")`. Reproducción estática sobre la sonda r2: [log](validacion-resolvedor-c3a-r3/logs/reproduction-r2-probe.log).

## 2. Archivo y línea modificados

Solo `scripts/c3a/PhaseC3AProbe.kt` (r3 `9306a73247b81091dff10e185896ad8d4be36760b4e856b5f01e019183ec70dd`).
[Diff exacto r2→r3](validacion-resolvedor-c3a-r3/probe-r2-to-r3.diff): tres bloques, **ninguna línea eliminada salvo
las tres reemplazadas**.

1. Línea 70 → `metadataJson()`:
   - un JSON objeto válido se devuelve igual que antes;
   - un texto no interpretable devuelve `{diagnostic: "metadataParseFailed", parseFailed: true, parseError, unparsedText}`
     con el texto exacto.

   **Solo captura `org.json.JSONException`.** Los errores de archivo, permisos y cualquier otro siguen fallando el caso.
   No escribe, repara ni borra nada.
2. `resolverMatrix`:
   - el caso `metadata-corrupt-$p` exige ahora además `parseFailed`, el texto original y `recoveryRequired`;
   - se añaden seis formas no interpretables (truncado, vacío, array, `null`, cadena y número JSON) con `METADATA_CORRUPT`
     y su texto registrado;
   - se añade `after-corrupt-valid-adoption-$p`: la matriz continúa y adopta normalmente en un estado limpio.

   Todo ello con las dos políticas.
3. `metadata-future-format-$p`: metadatos registrados tal cual (sin `parseFailed`), `formatVersion` 2 y `recoveryRequired`.

`resolverMatrix` pasa de 26 a 28 llamadas a `case()` (+2 bucles); no se elimina ningún caso ni aserción. El arnés JS
(`phaseC3AHarness.js`) no cambia: `phasec3a-refused-corrupt` compara `state()` antes y después y ahora recibe la copia
diagnóstica en ambos.

Ajuste del helper de pruebas `__tests__/helpers/c3a/locationModel.ts` (especificación, no producción): un array JSON se
trataba como objeto (`METADATA_UNSUPPORTED`), mientras que Kotlin (`JSONObject(texto)`) lo rechaza como `METADATA_CORRUPT`.
Se alinea con Kotlin.

## 3. Pruebas del arnés

`__tests__/phaseC3AProbeDiagnosticR3.test.ts` (15 pruebas). **Límite:** Node no puede ejecutar Kotlin ni `org.json`.

- **(A) Fuente Kotlin, estática:**
  - captura solo `JSONException` y no hay `catch` general;
  - la captura no escribe;
  - `case()` y `state()` la usan;
  - en `case()` el resultado del resolvedor se calcula **antes** de la copia diagnóstica;
  - siguen presentes los 28 nombres de casos (los 26 de r2 más 2).
- **(B) Especificación ejecutable del contrato**, junto al modelo del resolvedor:
  - JSON válido;
  - malformado, truncado, vacío, array, `null`, cadena y número: `METADATA_CORRUPT` tipado e intacto, texto registrado,
    metadatos y archivos sin cambios, con las dos políticas;
  - formato futuro: `METADATA_UNSUPPORTED` sin marca;
  - diario pendiente: `RESTORE_PENDING` reintentable intacto;
  - continuación de la matriz;
  - un error que no es de interpretación no se silencia.

La ejecución real de Kotlin queda preparada como prueba instrumental: `resolverMatrix` en `phasec3a-native` y
`phasec3a-refused-corrupt`.

## 4. El rechazo del resolvedor sigue intacto

No se modificó `SmartFinDatabaseLocation.kt` ni su `readMetadata`, que sigue lanzando `METADATA_CORRUPT`. En la sonda, el
código observado procede de `outcome()`, calculado antes de la copia. La matriz exige el código esperado, sin escritura
de metadatos, los mismos archivos y la base sin cambios, además de `parseFailed` y el texto. Un rechazo nunca puede
pasar a éxito.

## 5. Producción sin cambios

El preparador r3 exige que **todo lo atestado sea igual a la atestación r2 (`e57b0648…`) salvo `PhaseC3AProbe.kt`**, y
que las 391 fuentes del checkout tengan los mismos hashes que en r2. Resultado: `r3DifferencesFromR2 =
[PhaseC3AProbe.kt]`, con cero diferencias en las fuentes. El driver parcheado del workspace tiene el mismo SHA-256 que en
r2 (`196e56b6…`).

## 6. Kotlin y Gradle

`assembleRelease` offline (comando auditado): **BUILD SUCCESSFUL** en 3 min 43 s
([log](validacion-resolvedor-c3a-r3/build/android-build.log)). Se ejecutaron `compileReleaseJavaWithJavac` del driver,
`createBundleReleaseJsAndAssets`, `compileReleaseKotlin` y `lintVital`. Hay 0 errores; las advertencias son las mismas
que en r2, ninguna en código C3A de producción. `lintRelease`: 0 `NewApi`/`InlinedApi`; solo los 2 errores preexistentes.

## 7. APK

| Campo | Valor |
|---|---|
| Ruta | `C:/sf-c3a-r3-20261107/android/app/build/outputs/apk/release/app-release.apk` |
| SHA-256 | `8bf770c47c5c54de64332d8251a6585192f85f849e4237d1e5bee679699a9946` |
| Tamaño | 33.897.004 bytes |
| Paquete y variante | `com.smartfin.snapshot5b2.tests`, release, no depurable, minSdk 24, targetSdk 36 |
| Bundle | Hermes `c61fbc03` |
| Contenido | 2 dex con las clases C3A; cadenas `metadataParseFailed`, `unparsedText` y `after-corrupt-valid-adoption-` |
| Rechazados | Los APK y atestaciones de C3A r2, r1 e intento 1, y los anteriores |
| Identidad | [apk-identity.json](validacion-resolvedor-c3a-r3/authorization/apk-identity.json), `deb58b2c…` |

## 8. Atestación

`8b30565a3d73264db1e3474bade5b68618eea7abdf29c535a7df59aa405407e9`, fase `C3A r3`, 394 archivos. Está embebida en el APK de
forma idéntica e incluye `c3aR2Superseded` y `r3DifferencesFromR2`.

## 9. Driver parcheado

[Evidencia](validacion-resolvedor-c3a-r3/driver-proof/):

- dexdump de `SQLitePlugin` y `SQLitePlugin$DBRunner` del APK r3, **instrucción por instrucción idéntico al de r2** una
  vez normalizados los índices de constantes;
- con `smartfinOpenExisting`, `openFlags` vale 0 (`OPEN_READWRITE` sin `CREATE`); `0x10000000` solo sin la opción;
- `File.isFile()` falso → «SmartFin: registered database missing; not created»;
- apertura con `SQLitePlugin$1` (no borra);
- la sonda captura solo `Lorg/json/JSONException;` (tabla de excepciones del dex).

## 10. Inventario y guards

[Inventario r3](validacion-resolvedor-c3a-r3/authorization/inputs.sha256.json) (`aa43543000d75881…`, 2.045 entradas):
frente a r5 cambian solo los mismos archivos que en r2. `verify`: guards, producción, migraciones, oráculos y evidencias
anteriores sin cambios.

## 11. Git

- Checkout principal: `main` `0f566ee`, el mismo estado que al inicio (no se escribió nada).
- Worktree `claude/musing-nobel-e1fca2` `0f566ee`, sin commit. Novedades r3:
  - `PhaseC3AProbe.kt` y `locationModel.ts`;
  - `phaseC3AProbeDiagnosticR3.test.ts`;
  - las herramientas `*-r3.*`;
  - `docs/validacion-resolvedor-c3a-r3/`.

## 12. Evidencias anteriores

APK r2 (`e1f7345…`), atestación r2 (`e57b0648…`), `apk-identity.json` r2 (`97bfe941…`), inventario r2 (`aaaf5d13…`) y
`result.json` de la parada r2 (`c964e0f7…`), sin cambios. El workspace r2 sigue intacto. No se reutilizan resultados r2
para r3.

## 13. Pruebas Node

| Verificación | Resultado |
|---|---|
| Específicas (r3 15, C3A, C3A r2, estática de aperturas, coordinación de capturas, parches del driver) | 99/99 |
| `npx tsc --noEmit` | Sin errores |
| ESLint (archivos nuevos y modificados) | 0 |
| `git diff --check` | Limpio |
| Jest completo (árbol fuente LF `C:/sf-c3a-r2-lf`) | **1.654 aprobadas, 0 fallos, 14 omitidas** (102 suites, 7 omitidas) ([log](validacion-resolvedor-c3a-r3/logs/jest-full.log)). 1.654 = 1.639 (r2) + 15 (r3) |

## 14. Campañas preparadas

Runner `run-android-c3a-r3.ps1` (derivado del r2 por sustitución exacta: workspace, evidencia e identidad) y
`run-all-c3a-r3.ps1`. Cada campaña C3A registra `isolation` y `runtime`. Orden en API 24:

1. `phasec3a-native` (incluye `resolverMatrix` completa).
2. `phasec3a-js-fresh`, `phasec3a-js-adopt`.
3. Las 13 campañas `phasec3a-refused-*`, `corrupt` incluida.
4. `phasec3a-driver-open-existing`, `phasec3a-stale`, `phasec3a-capture`.
5. `phasec3a-init-interrupted` → `phasec3a-init-resume`.
6. `phasec3a-restart-stage` → `phasec3a-restart-verify`.
7. Las 32 regresiones r5.

El reinicio del dispositivo es manual: `phasec3a-restart-stage`, `adb reboot` y `phasec3a-reboot-verify -PreserveData`.
En el HONOR requiere consentimiento explícito.

## 15. Comandos (requieren autorización)

Desde `C:/sf-c3a-r2-lf` (árbol fuente LF; los runners comprueban esa ruta):

```bash
node C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2/scripts/c3a/inventory-c3a-r3.cjs verify
```

```bash
C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2/scripts/c3a/run-all-c3a-r3.ps1 -Serial emulator-5554 -Api 24
```

Solo si API 24 aprueba:

```bash
C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2/scripts/c3a/run-all-c3a-r3.ps1 -Serial AXCC6R3919012932 -Api 35
```

## 16. Riesgos pendientes

- El comportamiento real de Kotlin (`org.json` con las formas no interpretables, la inspección, `Os.stat` y el driver)
  solo se demostrará en el dispositivo.
- Las demás sondas no ejecutadas aún en Android pueden tener defectos propios. La política sigue siendo detenerse sin
  reintentar.
- Sigue abierto lo documentado en r2: inodo reutilizado o sobrescritura en sitio con una base SmartFin válida (C3B), D-3,
  el parche del driver pendiente de `postinstall` en producción y la integración de la rama.

## 17. Veredicto

**Preparación C3A r3 aprobada.**

- La sonda registra metadatos corruptos sin lanzar una excepción secundaria y sin alterar el rechazo tipado del
  resolvedor.
- Producción, el driver parcheado (con la misma garantía de apertura sin `CREATE`), el arnés JS, guards, migraciones,
  triggers y oráculos no cambiaron.
- Las pruebas Node aprueban.
- El APK `8bf770c4…` está compilado, identificado y atestado (`8b30565a…`).

C3A **no** está validada en Android: faltan las campañas en API 24 y API 35, que requieren una nueva autorización. No se
instaló ni ejecutó nada, sin commit, push ni integración. D-3 y la identidad persistente del dataset siguen pendientes de
C3B.

## 18. Ejecución Android r3, intento 1 (8 de noviembre de 2026): detenida en `phasec3a-js-adopt`

**Verificaciones previas: superadas.**

- APK `8bf770c47c5c54de64332d8251a6585192f85f849e4237d1e5bee679699a9946`, 33.897.004 bytes, release no depurable.
- Atestación `8b30565a3d73264db1e3474bade5b68618eea7abdf29c535a7df59aa405407e9`; las 391 fuentes y las 2 del arnés
  coinciden.
- Herramientas r3 idénticas en el worktree y en `C:/sf-c3a-r2-lf`.
- Inventario r3: `verify` sin cambios.
- Evidencia r2 preservada (`e1f7345…`, `e57b0648…`, `c964e0f7…`).
- Destino de la evidencia nuevo (`docs/validacion-resolvedor-c3a-r3/android/`).
- Sin emulador ni campañas activos.

**Cambio externo detectado (no es de esta tarea).** El checkout principal pasó de `0f566ee` a `124cd3b`: cinco commits
del propietario del 7 de noviembre (de `cc6dbd8` a `124cd3b`):

- guard v2 y retirada de los hooks v1;
- `CLAUDE.md` y `AGENTS.md` (nuevas reglas de dinero, fechas y persistencia);
- `.claude/settings.json` y la skill financiera;
- CI y documentación.

No tocan `src`, `android`, `scripts`, pruebas, migraciones ni oráculos. Las fuentes C3A sin commit del checkout siguen
idénticas byte a byte al manifiesto de importación. El árbol fuente de la ejecución (`0f566ee`) y el APK no dependen de
esos commits.

**API 24** (`emulator-5554`, `SmartFin_Guard_Synthetic_API24`, arranque nuevo con `-no-snapshot-save`, SDK 24;
[log](validacion-resolvedor-c3a-r3/android-run/android-api24.log), 42 s):

| Campaña | Resultado |
|---|---|
| `phasec3a-native` | **Aprobada**: 8/8 registros; las matrices suman **99/99 casos** (detalle abajo) |
| `phasec3a-js-fresh` | **Aprobada** (3/3) |
| `phasec3a-js-adopt` | **Fallo** en `pre-c3a-installation-adopted-without-changes` |
| Resto (20 campañas C3A y las 32 regresiones r5) | No ejecutadas |

`com.smartfin` no está instalado en el emulador; `production-package-unchanged.json` vale `unchanged: true` en las tres
campañas.

**Detalle de `phasec3a-native`** (evidencia válida de r3, ejecutada en el dispositivo):

- `isolation` ✓.
- `runtime` ✓: Hermes y los cuatro métodos nativos, `verifyOpenedDatabase` incluido, son accesibles desde JS.
- **`resolverMatrix` 65/65.** Las 28 llamadas a `case()` se expanden en 65 casos por las dos políticas y los bucles.
  - Corrupto: `METADATA_CORRUPT`, `recoveryRequired: true`, `parseFailed: true` y el texto original (`{not json`), sin
    escribir metadatos ni excepción secundaria. Lo mismo con las formas truncada, vacía, array, `null`, cadena y número.
  - `after-corrupt-valid-adoption-*`: adopción normal después del rechazo.
  - D-1, contenido: heredado o registrado vacío → `DATABASE_EMPTY`; no SQLite → `DATABASE_INVALID`; ajeno →
    `SCHEMA_UNRECOGNIZED`; base o generación registrada ausente → `DATABASE_LOST`. Sin metadatos escritos ni archivos
    creados.
  - **D-4 en Kotlin real:** `"1"`, `1.5`, `1.0`, `true`, `null`, `4294967297`, `-1`, `{}` y `2` → `METADATA_UNSUPPORTED`.
- `confirmationMatrix` 4/4.
- `verifyOpenedMatrix` 6/6: mismo archivo; otra generación → `GENERATION_CHANGED`; sustituido después de resolver →
  `FILE_IDENTITY_MISMATCH`; borrado después de resolver → `DATABASE_LOST`, sin recrearlo.
- `concurrencyMatrix` 2/2.
- **`nativeOpenersMatrix` 13/13:**
  - `withDatabase` en instalación nueva → `null` sin crear nada; heredada → adopta y abre;
  - `RESTORE_PENDING`, `METADATA_CORRUPT`, `DATABASE_LOST`, `FILE_IDENTITY_MISMATCH`, `DATABASE_EMPTY` y
    `SCHEMA_UNRECOGNIZED` → no abre;
  - la captura usa solo la generación descrita;
  - `enqueueRecovery` y el receptor real, con el diario pendiente, no abren ni encolan;
  - **WorkManager real:** `RESTORE_PENDING` → reintento; metadatos corruptos → `FAILED`.
- **`identityMatrix` 9/9.**
  - `st_dev:st_ino` = `64512:115303`, estable con escrituras, WAL con checkpoint `TRUNCATE` (también con la conexión
    abierta), `VACUUM`, y cierre y reapertura.
  - Un renombrado da `64512:115895` → `FILE_IDENTITY_MISMATCH`.
  - Una recreación vacía → `DATABASE_EMPTY`.
  - Una corrupción → `DATABASE_INVALID`, y **el archivo se conserva**.
  - **Límite confirmado en el dispositivo:** al borrar y recrear con estructura válida, ext4 **reutilizó el inodo**
    (`64512:115303` antes y después; `inodeReused: true`, `limitationObserved: true`) y la base sustituta se aceptó.
    La sobrescritura en sitio tampoco se detecta. Ambos son observaciones, no protecciones: requieren una identidad de
    dataset dentro de la base (C3B).

**Fallo de `phasec3a-js-adopt`.** Error completo: `Error: SQLite connection belongs to an obsolete database generation`.
El `stack` pasa por `validate` → `borrowSQLiteDatabase` → inicialización de `openSmartFinDatabase`.

Secuencia de la campaña, toda en **el mismo proceso JS**:

1. `seed()` abre una instalación nueva: generación A, activada (`current = A` en `databaseLocation.ts`).
2. Cierre.
3. La sonda borra solo los metadatos (`forget-metadata`) para simular una instalación anterior a C3A.
4. `adoptOnly` registra la generación B.
5. `openBinding()` resuelve B, y `borrowSQLiteDatabase` valida B con `isDatabaseBindingCurrent`, que la rechaza porque
   `current` sigue siendo A. `closeSmartFinDatabase` no borra `current`; solo lo hace `invalidateDatabaseGeneration`.

Clasificación (sin dar por cerrada la causa raíz):

- **Arnés:** el escenario no representa una actualización real desde una versión anterior a C3A. En una actualización
  real, la adopción ocurre en un proceso nuevo, con `current` sin definir. En Node, la prueba equivalente reinicia los
  módulos entre la siembra y la adopción, por eso no lo detectó.
- **Producción (observación):** dentro de un mismo proceso, una generación distinta que aparezca sin invalidación
  explícita se rechaza. Es un fallo seguro: no abre nada incorrecto. Pero el mensaje habla de «generación obsoleta»
  refiriéndose a la nueva, y el fallo queda fijado (`openingFailure`) hasta reiniciar el proceso. En C3A solo aparece si
  los metadatos desaparecen con la app en marcha.

**Opciones (requieren autorización; no se aplicó ninguna):**

- **A, recomendada (solo arnés).** Dividir la campaña en `phasec3a-js-adopt-stage` (sembrar, cerrar, olvidar metadatos)
  y `phasec3a-js-adopt-verify` (`-PreserveData`, proceso nuevo: adoptar sin cambiar bytes, abrir y comparar filas), como
  en una actualización real. Producción no cambia. Requiere cambiar el arnés y el runner, y un nuevo workspace,
  atestación y APK (r4).
- **B (producción).** Borrar `current` en el cierre confirmado o devolver un código propio (por ejemplo
  `GENERATION_CHANGED`) en lugar de «obsoleta». Cambia la semántica de C3A y obliga a revisar D-2. No se recomienda sin
  una decisión explícita.

**Estado al detenerse.**

- No se reintentó, recompiló ni modificó nada.
- Emulador apagado; el paquete sintético queda instalado. HONOR: nada instalado ni ejecutado.
- Inventario r3: `verify` sin cambios (guards, producción, migraciones, oráculos y evidencias anteriores).
- Worktree `0f566ee`, sin commit.
- Checkout principal en `124cd3b` (commits del propietario), con las fuentes C3A sin commit intactas.

**Veredicto.** C3A r3 **no** está validada en Android.

- Demostrado en API 24: el puente nativo, la matriz del resolvedor (incluida la corrección de la sonda), D-1 en el
  resolvedor nativo y en `verifyOpened`, D-4 en Kotlin, WorkManager y el receptor, y la estabilidad de la identidad física.
- Pendiente: la adopción por la ruta JS, los rechazos por la ruta JS, el driver parcheado en el dispositivo
  (`phasec3a-driver-open-existing`), D-2 en el dispositivo (`phasec3a-stale`), la captura, la interrupción y el reinicio,
  las 32 regresiones y todo API 35.
- D-3, la reutilización de inodo (ahora observada) y la sobrescritura en sitio siguen pendientes de C3B.
