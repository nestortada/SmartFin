# C3A r7: separación de `driver-open-corrupt` y auditoría de campañas Android (9 de noviembre de 2026)

Ciclo autorizado solo sobre el arnés sintético, sus pruebas, los runners y la preparación del APK. **No cambian** producción,
el driver ni su parche, el contrato `attemptId`, migraciones, triggers, guards ni oráculos. No se instaló ni se ejecutó nada
en Android, no hubo commit ni push y no se avanzó a C3B. Las evidencias de r6 (`docs/validacion-resolvedor-c3a-r6/`) se
conservan sin cambios; sus resultados parciales (21/28 en API 24) **no** son una validación.

## 1. Causa comprobada del fallo r6

`phasec3a-driver-open-existing`, registro 3: `SQLite connection belongs to an obsolete database generation`, durante
`d.seed()`. El registro 2 había **activado** en ese proceso una generación G2 (`current` en `databaseLocation.ts`). El
registro 3 ejecutó `arrange('reset')`, que borra los metadatos, y sembró otra generación G3 en el mismo proceso.
`isDatabaseBindingCurrent` solo acepta la generación activa del proceso, así que rechazó G3: es la garantía «rechazo de
cambio de generación en el mismo proceso», la que exige y aprobó `phasec3a-js-adopt-same-process`. Defecto del arnés.

## 2. Diff exacto del arnés (`diff/harness-r6-to-r7.diff`)

Solo cambia `scripts/c3a/phaseC3AHarness.js`; `phaseC3ADriverRuntime.js` es el de r6, byte a byte.

- `PHASE_C3A_CAMPAIGNS`: `phasec3a-driver-open-corrupt` justo después de `phasec3a-driver-open-existing`, con su despacho.
- El registro `registered-database-corrupted-between-resolution-and-open-is-not-lost` pasa, **sin cambiar una aserción**, a
  `runDriverOpenCorrupt`. Se añaden:
  - una precondición de proceso limpio;
  - una comprobación de paquete limpio tras `reset`;
  - más evidencia en el resultado.
- Se importa `currentDatabaseBinding` (exportación existente de producción, sin cambios).
- Comprobado por hash frente al arnés r6: los registros 1 y 2 de `driver-open-existing` y el bloque de aserciones del caso de
  corrupción son idénticos byte a byte.

## 3. Diseño de las dos campañas

**`phasec3a-driver-open-existing`** (mismo proceso, registros 1 y 2 de r6 intactos):
- inicialización del driver (modo promesa antes de abrir, devuelto al terminar) con una sola copia de SQLite;
- cierre completo, sin transacciones pendientes;
- base registrada desaparecida: rechazo sin `CREATE`, callback genérico real y `DATABASE_LOST` tipado;
- vínculo y tentativa liberados; segundo intento rechazado sin llegar al driver;
- conexión concurrente intacta, sin migraciones.

**`phasec3a-driver-open-corrupt`** (proceso propio: el runner hace `am force-stop` antes de cada lanzamiento):
1. Proceso nuevo sin herencia, demostrado en la app: `driverRuntime.mode() === 'callback'` (producción no abrió nada en este
   runtime JS), `currentDatabaseBinding() === undefined`, y en Kotlin `jsBinding` nulo y `pendingOpenAttempts` 0.
2. `arrange('reset')` y comprobación de paquete limpio (sin archivos ni metadatos).
3. Base sintética válida con el procedimiento autorizado (`d.seed()`), cerrada; se registra su identidad, generación y hash.
4. Corrupción controlada `race-corrupt` entre la resolución y la apertura nativa (interceptor de r5, sin cambios).
5. Mismo caso que r6:
   - `DATABASE_INVALID`, nunca `DATABASE_LOST`;
   - mismo archivo físico (identidad) y bytes corruptos conservados (tamaño exacto), es decir, sin reparación ni sustitución
     y sin migraciones;
   - estado nativo liberado y metadatos intactos.
6. Evidencia: proceso (nonce y PID), generación, identidad, hash sembrado y tamaño corrupto.

Una sola generación positiva en todo el proceso; no se necesita un reinicio intermedio.

## 4. Auditoría de secuencia de las 29 campañas

Notación del flujo (análisis estático `generationFlow` en `phaseC3AHarnessR7.test.ts`):
- **R:** `reset` o `forget-metadata` de los metadatos.
- **A:** `adoptOnly`, que persiste una generación nueva.
- **O:** apertura de producción.
- La secuencia O…(R|A)…O equivale a una segunda generación en el mismo proceso.

Todas las campañas arrancan en un proceso nuevo: el runner hace `force-stop` antes de cada lanzamiento.

| # | Campaña | Estado inicial | Datos previos | Flujo | Generaciones | Final |
|---|---|---|---|---|---|---|
| 1 | `native` | `pm clear` | no | matrices Kotlin (sin aperturas JS) | — | cada caso resetea |
| 2 | `js-fresh` | `reset`: vacío | no | R O O | 1 (misma reabierta) | cerrada |
| 3 | `js-adopt-stage` | `reset` + base heredada sin resolvedor | no | R | 0 (sin metadatos) | stageMarker; proceso detenido |
| 4 | `js-adopt-verify` | base heredada, sin metadatos | **sí** (par, nonce verificado) | A O O | 1 adoptada | cerrada |
| 5 | `js-adopt-wal-stage` | `reset` + WAL pendiente | no | R | 0 | conexión abierta a propósito; force-stop |
| 6 | `js-adopt-wal-verify` | base + `-wal` | **sí** (par) | A O O | 1 | cerrada |
| 7 | `js-adopt-same-process` | `reset` | no | R O O R A O O | **2 a propósito (negativa)** | rechazo exigido |
| 8 | `js-adopt-same-process-restart` | metadatos B | **sí** (par) | O O | 1 (B) | cerrada |
| 9–21 | `refused-*` (13) | `arrange(kind)` | no | O (rechazo) | 0 | sin cambios |
| 22 | `driver-open-existing` | `reset` | no | R R · R O O O R | 1 | `reset` |
| 23 | **`driver-open-corrupt`** | proceso limpio + `reset` | no | R O O R | 1 | `reset` |
| 24 | `stale` | `reset` | no | R O O O | 1 (invalidada a propósito) | reapertura rechazada |
| 25 | `capture` | `reset` | no | R O O | 1 | cerrada |
| 26 | `init-interrupted` | `reset` | no | R O (fallo inyectado) | 1 «initializing» | `saveRestart` |
| 27 | `init-resume` | pendiente | **sí** (`PreserveData`) | O | la misma | cerrada |
| 28 | `restart-stage` | `reset` | no | R O O O | 1 | `saveRestart` |
| 29 | `restart-verify` | datos de 28 | **sí** (`PreserveData`) | O O | la misma | cerrada |

Defectos buscados:

- **Dos generaciones incompatibles en una campaña positiva:** solo había uno, el de r6, corregido. La única campaña con dos
  generaciones es la negativa `same-process`, que sigue exigiendo el rechazo (comprobado por prueba).
- **Apertura antes de preparar el resolvedor:** no. Toda apertura de producción resuelve primero; las aperturas directas del
  driver (registro 1) usan nombres `c3a-*` ajenos al resolvedor.
- **Conexión usada tras invalidarla:** solo en `stale`, a propósito, donde se exige el rechazo.
- **Cierre sin esperar:** no. Todos los `close`/`closeSmartFinDatabase` usan `await`; el registro 1 lo verifica con el
  runtime.
- **Doble `enablePromise`:** no. El runtime de r6 devuelve el estado; `phaseC3ALegacyR4.ts` llama a `enablePromise(true)`
  directamente, pero solo en `adopt-stage`, donde no hay apertura de producción (prueba estática). Depende del orden y queda
  anotado.
- **Datos compartidos entre campañas:** solo los pares declarados `PreserveData`/dos etapas. El resto parte de `pm clear` y
  `reset`.
- **Reinicios simulados solo en JS:** no. Todo reinicio es un `force-stop` y un `am start` reales del runner. **Observación
  no bloqueante:**
  - los pares en dos procesos prueban el proceso nuevo con nonce;
  - `init-resume` y `restart-verify` no lo comprueban dentro de la app (solo lo garantiza el runner, que registra el PID en
    `device-conditions.json`);
  - propuesta para un ciclo posterior: guardar el nonce en `saveRestart` y exigirlo distinto.
- **Dependencias ocultas del orden:** solo las de esos pares. Si la etapa previa falta, la segunda falla (`readRestart` o la
  evidencia del host), nunca aprueba en falso.

No se encontró ningún otro defecto que exija cambios fuera del alcance.

## 5. El archivo creado antes del rechazo (r6, §14.3)

Prueba sintética `__tests__/generationChangeBeforeOpenC3AR7.test.ts`, sobre:
- el JS real de producción;
- archivos SQLite reales;
- el simulador fiel del driver y el modelo de `SmartFinDatabaseLocation.kt`.

1. **Secuencia que lo permite:**
   1. Se borran los metadatos en el **mismo** proceso que ya activó G1.
   2. Kotlin resuelve una instalación nueva (G2, «initializing»).
   3. `assertResolutionUsable` solo mira generaciones invalidadas, así que el driver abre con `CREATE` (permitido por D-1 para
      una instalación nueva verificada).
   4. El préstamo de inicialización rechaza G2 en `validate`.
2. **¿Escrituras?** Ninguna de SmartFin: ni esquema, ni migraciones, ni filas (cero sentencias de escritura, cero tablas). En
   Android el archivo tenía un hash no vacío, atribuible a la tabla `android_metadata` que crea el framework al abrir. No se
   puede verificar sin dispositivo.
3. **¿Requiere manipulación artificial?** Sí: borrar los metadatos con el proceso vivo.
4. **¿Ruta ordinaria de producción?** No hay ninguna conocida:
   - producción nunca borra los metadatos; solo los escribe en la adopción, en la instalación nueva (si no existen) y en la
     confirmación;
   - `invalidateDatabaseGeneration` no tiene llamadas en producción;
   - borrar los datos de la app mata el proceso;
   - si solo desaparece el archivo, el resultado es `DATABASE_LOST` sin crear nada (prueba);
   - el cambio de generación previsto para C3B pasa por invalidar G1, que limpia la generación actual (prueba).
5. **¿Residuo?** Quedan el archivo y la generación G2 en «initializing». La apertura queda bloqueada en ese proceso. En el
   siguiente, G2 se reanuda como una inicialización pendiente (la ruta de `init-resume`) y nunca se usa una generación
   equivocada (prueba).
6. **¿Vulnera D-1 o D-2?** No:
   - D-1: la creación corresponde a una instalación nueva resuelta por Kotlin;
   - D-2: G2 no estaba invalidada y no hubo llamada al driver para una generación invalidada.
7. **¿Exige corrección de producción antes de C3B?** No para C3A. **Riesgo registrado para C3B:** comprobar, antes del driver,
   que la generación resuelta coincide con la actual del proceso (ampliar `assertResolutionUsable`). Así se evitaría crear el
   archivo en este escenario.

**Clasificación:** artificial, no bloqueante. Se conserva en los riesgos pendientes.

## 6. Riesgos reales y artificiales

| Riesgo | Tipo | Estado |
|---|---|---|
| Creación del archivo de una generación nueva antes del rechazo (§5) | Artificial (exige borrar metadatos en vivo) | Registrado para C3B |
| `init-resume`/`restart-verify` sin nonce en la app | Real, de evidencia (no de producto) | Mitigado por el runner; propuesta para un ciclo posterior |
| `enablePromise` directo en `phaseC3ALegacyR4.ts` | Real, del arnés (depende del orden) | Sin efecto en la secuencia actual; protegido por prueba estática |
| Error nativo de `close()` sin mensaje (rechazo `undefined`) | Real, del driver | Sin cambio (fuera de alcance) |
| Reutilización de inodos, sustitución en sitio de una base válida, D-3 (`st_dev`), identidad persistente del dataset, vínculo residual L-3, L-4, divergencia T1 del simulador | Real | Pendientes de C3B, sin cambios |

## 7. Pruebas nuevas

- **`__tests__/phaseC3AHarnessR7.test.ts` (27 pruebas):**
  - separación de las campañas;
  - aserciones de r6 por hash;
  - proceso limpio antes de `reset` y siembra;
  - runtime del driver idéntico a r6;
  - análisis «una generación positiva por proceso», con la negativa `same-process` exigida y la variante de r6 detectada;
  - `enablePromise` directo acotado;
  - `run-all` igual a r6 más la campaña nueva y las 32 regresiones sin cambios;
  - puerta C3A antes de las regresiones;
  - manifiesto del verificador igual al del arnés, y tablas 568/356 copiadas literalmente del verificador 1a.4B r5;
  - veredicto negativo ante 12 tipos de evidencia incompleta o incorrecta, y ante la falta de etapa B en dos procesos.
- **`__tests__/generationChangeBeforeOpenC3AR7.test.ts` (4 pruebas):** §5.
- **Mutaciones** (`node/mutations.txt`), 8 de 8 detectadas:
  - el caso devuelto a `existing`;
  - sin precondición;
  - aserción relajada;
  - campaña fuera de `run-all`;
  - puerta después de las regresiones;
  - runner sin la campaña;
  - manifiesto sin un registro;
  - verificador laxo.

**Verificador nuevo `scripts/c3a/check-coverage-c3a-r7.cjs`:**
- comprobado sobre la evidencia real de r6: da 21/29 y enumera exactamente el fallo y las campañas no ejecutadas;
- comprobado sobre la de 1a.4B r5: 32/32, 568/568, 356/356 y 0 diferencias.

## 8. Jest completo y regresiones (árbol LF `C:/sf-c3a-r7-src`)

| Verificación | Resultado |
|---|---|
| Arnés r7, r6 y r5; D-5; resolvedor C3A (r1, r2); fidelidad del driver; aperturas estáticas; adopción r4; C1; C2; regresiones 1a.4B | aprobadas |
| Jest completo (`node/jest-full.txt`, con la compilación Gradle en paralelo) | 108 suites aprobadas, **1 fallo**: `transactionsScreen.test.tsx` por timeout de 5 s en su primera prueba |
| Reejecución aislada de esa suite (`node/jest-transactionsScreen-rerun.txt`) | 14/14; la prueba tarda 1,9 s. Mismo precedente que r5. Intermitente, ajeno al arnés |
| Jest completo final, sin carga en paralelo (`node/jest-full-final.txt`) | 108 suites aprobadas, 1.766 pruebas, 14 omitidas, **1 fallo**: `subscriptionAtomicityPhase4` («maintenance requests share one run…»), `RangeError: Maximum call stack size exceeded` en `__tests__/helpers/realSQLite.ts:140`. Es el intermitente conocido y documentado en `docs/validacion-fase1a4b/r5/README.md` |
| Reejecución aislada de esa suite, tres veces (`node/jest-subscriptionAtomicityPhase4-rerun.txt`) | 14/14 cada vez |
| Reproducciones | 29/29 |
| TypeScript | exit 0 |
| ESLint | 0 errores, las 5 advertencias previas (`phase5e3`, `phase6a`, `phase6b`) |
| `git diff --check` | sin errores |

**Lectura conjunta de las dos ejecuciones completas:**
- Cada ejecución tuvo un fallo intermitente distinto, y cada suite fallida **aprobó en la otra**: `transactionsScreen` en la
  final, `subscriptionAtomicityPhase4` en la primera.
- Ambas aprueban aisladas.
- Ninguna toca el arnés, C3A ni las áreas cambiadas.
- Las 2 suites nuevas de r7 (31 pruebas) y todas las de C3A, C1, C2 y 1a.4B aprobaron en las dos ejecuciones.

No se regeneró ningún oráculo ni se desactivó ninguna prueba.

## 9. Producción, driver, guards y oráculos

- Atestación r7:
  - `originalHashes` igual a r6 (391 fuentes) y `productionTreeSha256` sin cambio;
  - árbol completo del workspace igual a r6 salvo `phaseC3AHarness.js`.
- Driver: `vendor/sqlite` y `SQLitePlugin.java` parcheado iguales a la tabla de fidelidad; DEX del APK idénticos a r6.
- Inventario r7 frente a C3A r6: cambia solo el arnés; se añaden las 2 pruebas y las 7 herramientas r7. `verify` después de
  la compilación: sin cambios en producción, guards, migraciones, oráculos ni evidencias.
- `git-integrity.json`:
  - ningún archivo de r1–r6 escrito durante r7;
  - los seis logs con finales de línea cambiados, intactos;
  - HEAD `fc0c114`, `main` `c179e6e` y stash `f49570ef` sin cambios.

  Hay un worktree ajeno nuevo, `wfval2-20261108`; no se tocó.

## 10. Workspace, compilación y APK r7

| Elemento | Valor |
|---|---|
| Workspace | `C:/sf-c3a-r7-20261108` (desde el workspace r6 auditado) |
| Compilación | `gradlew.bat --offline --no-daemon --max-workers=2 assembleRelease`: **BUILD SUCCESSFUL en 8 min 44 s**, con las mismas 21 advertencias Kotlin de r6 |
| **APK SHA-256** | **`a388eba66cc7723d3593b71f59b054f69e5e73b6f05c0a1962be7369b4244123`**, 33.936.904 bytes; release, no depurable, minSdk 24, targetSdk 36 |
| **Atestación** | **`4080b75c263498dc1187fe7820d4fdaf2ca45f61e314dd74556c73c193484cd0`**, embebida byte a byte |
| Hermes | `c61fbc03`; el bundle contiene la campaña nueva y sus mensajes, y una sola `sqlite.core.js` (`vendor/sqlite`) |
| Frente a r6 | DEX idénticos. Difieren el bundle, la atestación y 4 `.so` de codegen, idénticos salvo el build-id (`authorization/apk-r6-r7-entries.json`) |
| Rechazos | `apk-identity-c3a-r7.cjs` rechaza el APK `eb2f02d1…` y la atestación `96ffbe91…` de r6 |

## 11. Manifiesto de las 61 campañas por dispositivo (`authorization/campaign-manifest.json`)

| Bloque | Campañas | Detalle |
|---|---|---|
| C3A | 29 | 94 registros; 7 matrices nativas con 113 casos Kotlin; 3 veredictos del host en dos procesos |
| Puerta | — | `check-coverage-c3a-r7.cjs <api> c3a`: si C3A no aprueba completo, las regresiones no empiezan |
| Regresiones | 32 | 568 casos, 356 puntos de fallo, 0 diferencias frente a Node |
| Final | — | `check-coverage-c3a-r7.cjs <api> all` |
| Manual | — | `phasec3a-reboot-verify` (reinicio del dispositivo; fuera de `run-all`) |

## 12. Runners preparados (no ejecutados)

Desde `C:/sf-c3a-r7-src`:

- **API 24:** `run-all-c3a-r7.ps1 -Serial emulator-5554 -Api 24`.
- **API 35:** `run-all-c3a-r7.ps1 -Serial AXCC6R3919012932 -Api 35`, mismo APK, solo tras aprobar API 24 por completo.
- **`run-android-c3a-r7.ps1`** (derivado de r6 por sustitución exacta):
  - autoriza la campaña nueva;
  - verifica serial, API, AVD/HONOR, el hash del APK y de la atestación, y la ruta exacta de la evidencia sin sobrescribir;
  - rechaza un resultado de otra campaña o no aprobado.
- **`run-c3a-twostage-r7.ps1`:** mismo procedimiento y verificador (`verify-twostage-r4.cjs`).

## 13. Veredicto de preparación

C3A r7 queda **preparada para Android**:
- las dos campañas están aisladas y las aserciones de r6 se conservan (por hash);
- la auditoría no encontró otros defectos bloqueantes;
- producción y driver son idénticos a r6 (fuentes y DEX);
- las pruebas Node aprueban (§8);
- Kotlin compila y el APK nuevo está identificado y atestado;
- evidencias y oráculos históricos intactos.

C3A r7 **no está validada en Android**: no se instaló ni se ejecutó nada. C3B no se considera resuelta.

## 14. Ejecución Android r7, intento 1 (10 de noviembre de 2026): detenida por el entorno (ADB) antes de la campaña 17

### 14.1 Comprobaciones previas (solo lectura)

`android-run/preflight.json`: todo correcto (`allOk: true`).

- **Identidad:**
  - APK `a388eba6…` de 33.936.904 bytes; atestación `4080b75c…` embebida y copia en `assets`, idénticas;
  - paquete `com.smartfin.snapshot5b2.tests`, release, no depurable, minSdk 24.
- **Sin deriva:** 396 archivos del workspace, 391 fuentes y 4 fuentes del arnés.
- **Igual que r6:** producción (fuentes y árbol), driver (tabla de fidelidad) y DEX.
- **Hermes:** contiene las cadenas r7 y una sola `sqlite.core.js` (`vendor/sqlite`).
- **Inventario:** 2.074 entradas, sin cambios.
- **Runners y verificador:** con los bytes fijados, sin rutas de rondas anteriores e iguales en el árbol LF.
- **Coherencia:** `run-all` = manifiesto = verificador (61 campañas por dispositivo). Destino de la evidencia: solo r7, que
  aún no existía.
- **Git:** HEAD `fc0c114`, `main` `c179e6e`, stash `f49570ef`; los 22 cambios sin commit del checkout principal, sin variación.
  El worktree ajeno `smartfin-contextual-rules-0e35e9` avanzó a `4787f45`, trabajo de otra sesión; no se tocó.
- **Sin ejecuciones previas activas:** ningún runner, Jest ni emulador.
- **Suites intermitentes de Jest:** quedan registradas como **no aprobadas en ninguna ejecución completa que falló**:
  - `transactionsScreen` falló en `jest-full.txt` y aprobó aislada y en `jest-full-final.txt`;
  - `subscriptionAtomicityPhase4` falló en `jest-full-final.txt` y aprobó aislada (3 de 3) y en `jest-full.txt`.

### 14.2 API 24 (`emulator-5554`, `SmartFin_Guard_Synthetic_API24`, arranque nuevo con `-no-snapshot-save`)

`run-all-c3a-r7.ps1 -Serial emulator-5554 -Api 24` ([log](validacion-resolvedor-c3a-r7/android-run/android-api24.log)), de
03:22:43Z a 03:26:18Z. **Aprobadas 16 de 29 campañas C3A**, según `check-coverage-c3a-r7.cjs` sobre la evidencia parcial:

| Campaña | Resultado |
|---|---|
| `phasec3a-native` | 9/9 registros; matrices 113/113 casos Kotlin |
| `phasec3a-js-fresh` | ✓ |
| Pares `adopt`, `adopt-wal`, `same-process` (6 campañas) | ✓, veredicto del host `approved: true` en los tres |
| `refused-journal`, `-corrupt`, `-unsupported`, `-incomplete`, `-unrecognized`, `-lost`, `-identity`, `-pointer` (8) | ✓ |
| `refused-legacy-empty` (17) y las 12 siguientes, entre ellas `driver-open-existing` y `driver-open-corrupt` | **No ejecutadas** |
| 32 regresiones | No ejecutadas (la puerta C3A no se alcanzó) |

### 14.3 Detención: fallo transitorio de ADB (entorno)

- **Dónde.** Preparación de `phasec3a-refused-legacy-empty`, antes de lanzar la app: la carpeta solo contiene
  `apk-badging.txt`. La llamada que falló es `run-android-c3a-r7.ps1:108`,
  `Invoke-SyntheticAdb shell getprop ro.build.version.sdk`.
- **Qué pasó.** El comando devolvió el valor correcto (`24`), pero ADB terminó con un código distinto de 0, y
  `Invoke-SyntheticAdb` lo trata como error: `ADB failed: shell getprop ro.build.version.sdk: 24`.
- **Por qué es un fallo del entorno:**
  - segundos antes, la misma consulta (línea 35, `adb` directo) había pasado;
  - después de la detención, el servidor ADB era el mismo (PID 31552, iniciado a las 03:20:45Z, sin reinicio);
  - el emulador seguía vivo y la misma consulta devolvía `24` con exit 0;
  - no había otro cliente ADB activo.

  No intervienen producción, el arnés ni el driver: la app no llegó a lanzarse.
- **Política aplicada.** Sin reintento, sin cambios en código, runners ni pruebas, sin recompilar y sin pasar a API 35.

### 14.4 Estado final

- Emulador apagado. El HONOR no recibió ninguna orden.
- `com.smartfin` no está instalado en el emulador; `production-package-unchanged.json` vale `true` en todas las campañas
  ejecutadas.
- Las 1.731 evidencias anteriores (C3A r1–r6 y 1a.4B) son idénticas a la huella tomada antes de la ejecución.
- Atestación y APK con sus hashes. Sin commit, push ni merge.
- **Ninguna aserción de C3A falló.** `driver-open-existing` y `driver-open-corrupt` no llegaron a ejecutarse, así que el
  objetivo de r7 sigue **sin demostrar en Android**.

**Propuesta (requiere autorización): repetir la ejecución r7 completa desde el principio en API 24, con el mismo APK, la
misma atestación y los mismos runners.** No hace falta cambiar código. La carpeta `android/api24` de este intento debe
conservarse y el runner no sobrescribe evidencia, así que la repetición necesita un destino nuevo. Hay dos opciones, ambas
sujetas a tu decisión:
1. Una variante del runner, solo con la ruta de evidencia cambiada (`api24-attempt2`).
2. Mover este intento a `android/attempt-1/` antes de repetir.

## 15. Ejecución Android r7, intento 2 (9 de noviembre de 2026, 03:52–04:14Z del 10): API 24 aprobada 61/61; API 35 detenida en `phasec3a-js-adopt-verify`

### 15.1 Preparación

- Mismo APK `a388eba6…4123` y misma atestación `4080b75c…4cd0` (`android-run/attempt2/preflight.json`; diferencias con el
  preflight del intento 1 explicadas en `preflight-note.md`: existe la evidencia del intento 1 y `main` pasó de `c179e6e` a
  `f955392` por un `pull --ff-only` externo, PR #3, que no toca fuentes atestadas).
- Los runners fijan la ruta de salida y no admiten otra; se derivó una variante solo de salida, con los originales intactos:

  | Original (sha) | Variante (sha) |
  |---|---|
  | `run-android-c3a-r7.ps1` `d0fcd0a0` | `run-android-c3a-r7-attempt2.ps1` `587b9e26` |
  | `run-c3a-twostage-r7.ps1` `0d02978a` | `run-c3a-twostage-r7-attempt2.ps1` `7aa1e295` |
  | `run-all-c3a-r7.ps1` `b76eb532` | `run-all-c3a-r7-attempt2.ps1` `dd84c760` |
  | `check-coverage-c3a-r7.cjs` `cb998ec0` | `check-coverage-c3a-r7-attempt2.cjs` `4277daf2` |

  Cambios: `android/api<N>` → `android/api<N>-attempt2`, los nombres de las variantes hermanas (incluida la cadena descriptiva
  `relaunch` del manifiesto de dos etapas) y una línea de cabecera. Deshacer las sustituciones reproduce los originales byte a
  byte (`runner-variants.json`, `runner-variants.diff`, `derive-attempt2.cjs`). Las variantes **no** están cubiertas por los
  hashes de preparación de r7; `verify-twostage-r4.cjs` se usa sin cambios.
- ADB (`adb-preflight-api24.json`, `adb-preflight-api35.json`): `get-state` = `device`/0, 40/40 `getprop` con texto y salida
  correctos, 20/20 `echo` con nonce, propagación de salida (`exit 7` → 7). Sin otra validación activa; hay servidores
  `maestro mcp` en reposo (nota en `adb-preflight-api24-note.md`).
- Huella previa de 17.655 archivos (`evidence-before.sha256`): tras ambas ejecuciones, 0 diferencias (intento 1 y r1–r6 intactos).

### 15.2 API 24 (`android/api24-attempt2`, `android-run/android-api24-attempt2.log`)

61/61: 29/29 C3A (94 registros, 113/113 casos Kotlin, 3 veredictos de host), 32/32 regresiones, 568/568 casos, 356/356 puntos
de fallo, 48.699 campos comparados con Node, 0 diferencias (`api24-attempt2-c3a-coverage.json`, `api24-attempt2-coverage.json`).

- `driver-open-existing`: `enablePromise(true)` → aperturas → `enablePromise(false)`, runtime final `callback`; pérdida entre
  resolución y apertura = `DATABASE_LOST` (dos veces), sin archivo creado para la generación registrada.
- `driver-open-corrupt`: proceso propio (PID 7645), sin binding ni estado nativo heredado; `DATABASE_INVALID`, identidad conservada.
- `stale` (D-2): lectura y escritura rechazadas (`obsolete database generation`), reapertura `GENERATION_INVALIDATED`.
- `com.smartfin` no está instalado en el emulador; `unchanged: true` en las 61 campañas.

### 15.3 API 35 (`android/api35-attempt2`, `android-run/android-api35-attempt2.log`): detenida

Aprobadas `phasec3a-native` (113/113), `phasec3a-js-fresh` y `phasec3a-js-adopt-stage`. Falló
`phasec3a-js-adopt-verify`, registro `legacy-installation-adopted-in-new-process`, aserción
`check(before.metadata === null, 'Resolver metadata appeared before adoption')` (`phaseC3AHarness.js:191`). No se ejecutó nada
más (25 campañas C3A y las 32 regresiones). Sin reintento ni cambios.

Datos: ADB correcto (resultado extraído, 1.849 bytes). El proceso de la etapa B es nuevo (PID 12422 ≠ 12155) y la base no cambió
entre etapas (`893dcf81…` en A y antes de B). Los eventos nativos de B empiezan con `cleanup.acquired`,
`participant.independent`, `connection` en un hilo propio: `SmartFinFinancialDeletion.recover` abrió la base por
`SmartFinSubscriptionRemindersModule.withDatabase` (abridor nativo, que adopta la instalación heredada) antes de la
comprobación del arnés. El mismo `cleanup.acquired` abre las tres campañas del HONOR y ninguna de API 24, con el mismo bundle,
así que el origen depende de la plataforma y no del JS.

Clasificación: **no es ADB**. No hay error financiero ni apertura insegura: la adopción la hizo un abridor nativo de
producción por la ruta prevista (D-4/D-5). La aserción del arnés supone que nadie adopta antes que él, y eso no se cumple en
este dispositivo. Hipótesis **no confirmada** del disparador: `SmartFinSubscriptionRecoveryReceiver` por `BOOT_COMPLETED` al
salir el paquete del estado detenido tras `force-stop` (comportamiento de Android 15); el logcat del HONOR quedó vacío y
`dumpsys activity broadcasts` no dio un resultado utilizable. Es la primera vez que un par de adopción C3A se ejecuta en API 35.

### 15.4 Estado final

Emulador apagado; HONOR sin reinicio, `com.smartfin` con los mismos metadatos (`versionCode=1`, actualización 2026-10-11).
HEAD `fc0c114`, stash `f49570ef`, `main` `f955392` (externo), 22 cambios del checkout principal sin variación. Sin commit.
**C3A r7: validada en API 24; no validada en API 35.** Reinicio manual (`phasec3a-reboot-verify`) pendiente.
