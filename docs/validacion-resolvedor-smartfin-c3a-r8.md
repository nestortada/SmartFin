# C3A r8 — adopción anticipada por un abridor nativo en Android 15: diagnóstico, corrección del arnés y preparación

Fecha: 10 de noviembre de 2026. Alcance: investigación del fallo de `phasec3a-js-adopt-verify` en API 35 (r7, intento 2),
corrección **solo del arnés sintético**, pruebas, workspace y APK sintético r8. No se instaló ni se ejecutó nada en Android.
Sin commit, push ni merge. Producción, driver, migraciones, triggers, guards y oráculos no cambian.

Estado de partida: [C3A r7, §15](validacion-resolvedor-smartfin-c3a-r7.md) (API 24: 61/61; API 35: detenida en la cuarta campaña).

## 1. Causa raíz

**Confirmado por el código y por la evidencia de r7:**

- En las campañas C3A solo hay un camino que resuelve la base antes de que el arnés JS lo pida:
  `SmartFinFinancialDeletion.recover(context)` → `read` → `SmartFinSubscriptionRemindersModule.withDatabase(context)` →
  `SmartFinDatabaseLocation.resolve(context, Policy.NO_RECOVERY)`.
- `recover` solo tiene tres llamadores en producción: `SmartFinSubscriptionRecoveryReceiver.onReceive`,
  `SmartFinSubscriptionWorker.doWork` y el método JS `recoverFinancialDeletion` (que las campañas C3A no invocan).
  `MainApplication.onCreate` no abre la base ni programa nada.
- Los eventos nativos de la etapa B fallida empiezan por `cleanup.acquired` (la sonda está dentro de `recover`),
  `participant.independent` y `connection:…` en un hilo propio, sin ningún `owner.acquired` de JS. Ese mismo
  `cleanup.acquired` abre las tres campañas JS del HONOR y ninguna de API 24 con el mismo bundle: el origen es nativo.
- El Worker no pudo ser en esa etapa: la barrera sintética `phase5d-suppress-recovery` (creada por la etapa A y conservada)
  lo hace volver antes de llamar a `recover`.

**Hipótesis todavía abierta (no demostrada en el dispositivo):** qué difusión despertó al receptor. Por eliminación el
llamador es `SmartFinSubscriptionRecoveryReceiver`, registrado para `BOOT_COMPLETED`, `MY_PACKAGE_REPLACED`, `TIME_SET` y
`TIMEZONE_CHANGED`. Android 15 documenta que una app que sale del estado detenido (tras `force-stop`) recibe
`ACTION_BOOT_COMPLETED`, y el runner hace `force-stop` antes de cada lanzamiento, lo que encaja con que ocurra en cada campaña
y solo en API 35. Pero el logcat del HONOR quedó vacío y no hay registro de la acción recibida. **No se declara causa.**
r8 la deja registrada: el receptor sintético ya escribe `receiver.start:<acción>` en un log de observación que el arnés
ahora lee e incluye en la evidencia.

Cadena, separada como pide el encargo:

| Eslabón | Estado |
|---|---|
| Evento del sistema | Sin confirmar (`BOOT_COMPLETED` es la hipótesis) |
| Receptor que lo recibe | `SmartFinSubscriptionRecoveryReceiver` por eliminación; r8 lo traza |
| Componente que inicia la recuperación | `SmartFinFinancialDeletion.recover` (confirmado: evento `cleanup.acquired`) |
| Método que abre SQLite | `SmartFinSubscriptionRemindersModule.withDatabase` (confirmado: `participant.independent`, `connection`) |
| Momento en que se crean los metadatos | Dentro de `resolve(NO_RECOVERY)`, una escritura atómica; r8 compara `recordedAt` con la traza |
| Primera lectura del arnés | `c3a.inspect()` en la línea de la aserción fallida, después de todo lo anterior |

## 2. Contrato: la adopción nativa anticipada está permitida

`SmartFinDatabaseLocation` es el único resolvedor. Su cabecera lo dice: nunca crea, borra ni escribe una base, salvo
«the one-time adoption of an existing smartfin.db». La adopción vive en `resolve` y es la misma para las dos políticas;
`NO_RECOVERY` solo prohíbe inicializar una instalación nueva. El propio arnés adoptaba ya con esa política
(`PhaseC3AControl.adoptOnly` llama a `resolve(context, Policy.NO_RECOVERY)`): lo que r7 llamaba «adopción desde JS» es la
misma llamada que hace un abridor nativo.

| Garantía exigida | Dónde se cumple |
|---|---|
| Resolvedor único | `withDatabase` llama a `SmartFinDatabaseLocation.resolve`; no hay otra ruta al archivo |
| Permiso | `SmartFinDatabaseCoordinator.withParticipant`: participante independiente solo si no hay dueño exclusivo ni espera; `assertParticipant` antes de abrir |
| Identidad física | La adopción registra `st_dev:st_ino`; toda resolución posterior la compara (`FILE_IDENTITY_MISMATCH`) |
| Solo una base heredada válida | `inspect` de solo lectura antes de adoptar: vacía, no SQLite o sin `accounts/categories/transactions` ⇒ rechazo |
| Perdida ≠ instalación nueva | Sin archivo y con `NO_RECOVERY` ⇒ `NOT_INITIALIZED` (devuelve `null`); con archivos de generación sin metadatos ⇒ `POINTER_LOST` |
| Sin migraciones | `withDatabase` abre `OPEN_READWRITE` sin `CREATE`, fija `foreign_keys` y ejecuta el bloque; `recover` sin borrado pendiente solo hace un `SELECT` en `app_settings` |
| Sin restauraciones | C3A no tiene recuperación de restauración; no hay código que restaure |
| Restauración pendiente bloquea | `resolve` empieza por `if (journalFile.exists()) throw Unavailable("RESTORE_PENDING")`, para todas las políticas |
| Metadatos verificables por JS | Mismo archivo `smartfin-database-location.json`; `resolveForJs` devuelve la generación registrada |

Estas garantías ya están ejercitadas en dispositivo: matrices nativas de `phasec3a-native` (113/113 en API 24 y también en
API 35 en r7), entre ellas `withDatabase-adopts-existing-and-opens`, `withDatabase-restore-pending-does-not-open`,
`receiver-with-journal-does-not-open-or-enqueue` y `worker-restore-pending-retries`.

**Conclusión:** no hay defecto de producción. La aserción de r7 (`before.metadata === null`) presuponía un orden de
inicialización que Android no garantiza.

### Observación sin explicar (riesgo para la ejecución r8)

En la etapa B fallida de API 35 el hash de la base pasó de `893dcf81…` (igual al de la etapa A, leído al cargar el módulo)
a `3e21244b…` al emitir el informe, **sin ninguna apertura desde JS**. El camino de producción recorrido solo lee, y la
instrumentación sintética también. No he podido explicarlo estáticamente (el HONOR informa SQLite 3.44.5, distinto del de
AOSP). No hay evidencia de cambio de datos financieros, pero tampoco de lo contrario: el arnés r7 no llegó a volcar.
r8 lo mide (ver §4 y §9).

## 3. Recuperación pendiente

- Diario de restauración: bloquea a todos los abridores, también a JS (`RESTORE_PENDING`, reintentable). El Worker reintenta;
  el receptor no abre ni encola.
- Borrado financiero pendiente: `recover` con recibo pendiente sí escribe (`app_settings`) y cancela recursos, pero después
  de resolver; con la base heredada de la campaña no hay recibo y devuelve `none`.
- Instalación `initializing`: un abridor `NO_RECOVERY` recibe `NOT_INITIALIZED`; solo JS puede confirmarla.

## 4. Corrección del arnés

Archivos: `scripts/c3a/phaseC3AHarness.js` (modificado, sha `43adb260…`) y `scripts/c3a/phaseC3AAdoptionR8.js` (nuevo,
sha `0286432c…`, reglas puras sin importaciones ni E/S, usadas por el arnés, el verificador del host y Jest).
Diff completo: [harness-r7-to-r8.diff](validacion-resolvedor-c3a-r8/diff/harness-r7-to-r8.diff) (82 líneas añadidas, 26 quitadas).
Los otros 12 manejadores de campaña, el despachador, los auxiliares y la cabecera son idénticos byte a byte a r7 (hashes fijados en la prueba).

La aserción no se elimina: se sustituye por `classifyAdoption`, que decide **antes de que JS resuelva nada** entre dos
escenarios y rechaza todo lo demás.

**Común a ambos:** evidencia de la etapa A completa y terminada sin metadatos, sin vínculo JS y sin diario; proceso nuevo
(nonce, instante de creación, arranque); marcador de datos no borrados; sin diario; sin vínculo JS; misma identidad física;
ninguna recuperación nativa a medias.

**Escenario `js`:** sin metadatos; mismos bytes que la etapa A (o WAL pendiente presente); JS llama a `adoptOnly` una vez;
la adopción no cambia un byte ni crea archivos; ninguna recuperación nativa se solapa con la ventana de adopción (si se
solapa, falla con «cannot be attributed» en vez de atribuirla mal).

**Escenario `native-early`:** los metadatos ya existen y deben ser una adopción heredada activa, formato 1, del mismo
archivo y con la identidad de la etapa A; `recordedAt` posterior al nacimiento del proceso B (no pudieron aparecer antes ni
entre etapas); una ejecución trazada del receptor (con acción registrada en el manifiesto) o del Worker que **contenga**
ese instante entre su inicio y su fin (proximidad no basta); permiso de participante y conexión registrados antes de
cualquier dueño JS; en base cerrada sin WAL, mismos bytes que la etapa A. JS **no** llama a `adoptOnly`.

**Integridad, en los dos** (contra la copia del host de la etapa A): JS abre la misma generación; los metadatos no cambian
tras abrir; volcado de las 43 tablas idéntico, con mensaje por tabla (`transactions`, `installment_purchases`,
`installment_allocations`, `installment_plan_revisions`, `schema_migrations`, `financial_data_revision`); `command_id`;
recuentos; filas del WAL presentes; identidad tras cerrar. Con WAL en `native-early` no se exige igualdad de bytes (el
abridor nativo consolida el WAL) y sí el estado lógico.

El host recalcula todo con el mismo módulo (`verify-twostage-r8.cjs` = veredicto r4 + reglas r8) y añade la huella
financiera canónica SHA-256 de ambas etapas. La puerta de cobertura exige que el veredicto diga qué escenario ocurrió.

Si la etapa B se rechaza, el registro sigue fallando y el mensaje lleva un diagnóstico de solo lectura (metadatos, hashes,
tamaños, log de observación, eventos y, si ya hay generación, si el volcado lógico sigue igual al de la etapa A).

La etapa A espera (máximo 5 s) a que termine la recuperación nativa arrancada con el proceso antes de crear el archivo
heredado, y vuelve a comprobar al final que no hay metadatos, vínculo ni diario.

**Instrumentación:** ninguna nueva en Kotlin. Se usa el log de observación sintético existente (`Phase5E3Observe`, leído
con `Phase5B2Control.observeLog`) y los eventos de `Phase5B2Probe`.

## 5. Pruebas

| Suite | Pruebas | Qué cubre |
|---|---|---|
| `__tests__/phaseC3AAdoptionR8.test.ts` | 31 | Los dos escenarios (con y sin WAL), Worker como ruta trazada, las 14 variantes incorrectas pedidas, log de observación, veredicto del host, comprobaciones defensivas |
| `__tests__/phaseC3AHarnessR8.test.ts` | 38 | La aserción se sustituye y no se elimina; orden de pasos; `adoptOnly` solo en `js`; resto de campañas idéntico a r7; runners, preparación y puerta de cobertura |

La evidencia de estas pruebas está **fabricada en Node** para ejercitar las reglas; no es evidencia del dispositivo ni
simula Android 15.

Variantes incorrectas (todas rechazadas con su mensaje): 3 metadatos antes de terminar A o entre etapas; 4 otro archivo;
5 identidad incorrecta; 6 metadatos corruptos; 7 dos adopciones incompatibles; 8 migración o escritura inesperada;
9 restauración pendiente; 10 abridor sin permiso del coordinador; 11 mismo proceso; 12 evidencia incompleta; 13 huella
financiera distinta; 14 sin trazabilidad.

Mutaciones ([mutations-r8.json](validacion-resolvedor-c3a-r8/node/mutations-r8.json)): se anula cada una de las 66
comprobaciones del módulo de reglas, de una en una; **66/66 detectadas**.

## 6. Auditoría de las otras 28 campañas

| Campañas | ¿Presupone un orden? | Resultado |
|---|---|---|
| `adopt-verify`, `adopt-wal-verify` | Sí (sin metadatos; WAL presente) | Corregidas en r8 |
| `adopt-stage`, `adopt-wal-stage` | Terminan sin metadatos | Correcto y ahora reforzado; una adopción nativa durante la etapa A la hace fallar a propósito |
| `js-fresh`, `refused-*` (13), `driver-open-*`, `stale`, `capture`, `init-interrupted`, `restart-stage`, `same-process` | Parten de `reset` o de un estado que un abridor `NO_RECOVERY` no puede adoptar ni inicializar | Sin cambio |
| `init-resume` | Generación `initializing` | Un abridor nativo recibe `NOT_INITIALIZED`; sin cambio |
| `restart-verify` | Metadatos y volcado iguales | Un abridor nativo no los cambia; sin cambio |
| `same-process-restart` | **Mismos bytes** de la base tras el reinicio | Sin cambio, pero **en riesgo en API 35** si se confirma la observación de §2 (un abridor nativo que altera bytes antes de JS) |
| `native` | Matrices dentro de un solo proceso | Sin cambio |

No apareció ningún bloqueo arquitectónico. No se tocó ninguna campaña no afectada.

## 7. Verificaciones Node

Ejecutadas en el árbol LF `C:/sf-c3a-r8-src` (el worktree tiene referencias históricas con CRLF que rompen hashes fijados:
esa ejecución, con 7 suites fallidas por ese motivo, queda en `jest-full-worktree-crlf.txt` y no se usa como resultado).

- Jest completo, sin Gradle en paralelo ([jest-full.txt](validacion-resolvedor-c3a-r8/node/jest-full.txt)): 110 suites
  aprobadas, **1 fallida**, 7 omitidas; 1.835 pruebas aprobadas, 1 fallida, 14 omitidas. **La ejecución completa no aprobó.**
- Suite fallida: `transactionsScreen` (timeout de 5.000 ms), la intermitente conocida. Aislada aprobó 3 de 3
  ([jest-intermittent-reruns.txt](validacion-resolvedor-c3a-r8/node/jest-intermittent-reruns.txt)).
- `subscriptionAtomicityPhase4` (la otra intermitente) aprobó en esta ejecución completa y en las 3 aisladas.
- C1, C2 y C3A (17 suites, incluidas D-1, D-2, D-4, D-5, las de r4–r7 y las dos de r8) y las regresiones 1a.4B (6 suites): aprobadas dentro de la
  ejecución completa.
- Reproducciones: 6 suites, 29 pruebas, aprobadas. TypeScript: sin errores. ESLint: 0 errores, 5 avisos previos.
  `git diff --check`: sin problemas.

## 8. Inventario e integridad

- [inputs.sha256.json](validacion-resolvedor-c3a-r8/authorization/inputs.sha256.json): frente al inventario r7 cambia
  `scripts/c3a/phaseC3AHarness.js` y se añaden el módulo de reglas, las 2 pruebas y las 8 herramientas r8. Producción,
  guards, oráculos, migraciones y evidencias anteriores: sin cambios.
- Preparación ([prepare-r8.txt](validacion-resolvedor-c3a-r8/authorization/prepare-r8.txt)): parte del workspace r7
  verificado (atestación, APK y 396 archivos); las 391 fuentes atestadas del checkout son idénticas a r7; el árbol del
  workspace r8 difiere de r7 solo en `phaseC3AHarness.js` y `phaseC3AAdoptionR8.js`. La atestación r7 no se copia.
- Herramientas r8 derivadas de las de r7 por sustitución exacta y contada
  ([derive-tools-r8.cjs](validacion-resolvedor-c3a-r8/authorization/derive-tools-r8.cjs)): mismas 61 campañas, orden,
  comandos adb y política de detención; solo cambia el veredicto conjunto de los pares de adopción y la puerta de cobertura.
- Las variantes `*-r7-attempt2.*` y la evidencia de los dos intentos r7 no se tocaron.

## 9. APK sintético r8 (compilado offline, no instalado)

| Dato | Valor |
|---|---|
| SHA-256 del APK | `7b9ea582549a53ad3bd1d0ac51bee23dd834caa7da6bcaec746c231015d979d8` |
| Tamaño | 33.952.868 bytes |
| Atestación (`source-fingerprints.json`) | `50331cf785b5b24e41d7d0b2b089cdd9b77f28d3be67d85d2943499a21f28c2d` (copia embebida idéntica) |
| Paquete | `com.smartfin.snapshot5b2.tests`, no depurable, minSdk 24, targetSdk 36 |
| Workspace / fuente | `C:/sf-c3a-r8-20261110` / `C:/sf-c3a-r8-src` (base `fc0c114`) |
| Hermes | cabecera `c61fbc03`; el bundle contiene las cadenas de r8 |

Compilación: `gradlew --offline --no-daemon assembleRelease`, `BUILD SUCCESSFUL`
([gradle-build.txt](validacion-resolvedor-c3a-r8/build/gradle-build.txt)). Identidad:
[apk-identity.json](validacion-resolvedor-c3a-r8/authorization/apk-identity.json) (rechaza el APK y la atestación r7).

Frente al APK r7 ([apk-r7-r8-entries.json](validacion-resolvedor-c3a-r8/authorization/apk-r7-r8-entries.json)) cambian 6
entradas: el bundle Hermes, la atestación embebida y cuatro librerías nativas del código generado que tienen el mismo
tamaño y difieren solo en los 20 bytes del identificador de compilación (igual que entre r6 y r7). **Todos los DEX son
idénticos a r7** (Kotlin de producción, sondas y driver sin cambios). Tras compilar, los 397 archivos atestados del
workspace, las 391 fuentes y las 5 fuentes del arnés siguen sin deriva.

## 10. Plan de la ronda Android (pendiente de autorización)

1. API 24 (`emulator-5554`): `run-all-c3a-r8.ps1 -Serial emulator-5554 -Api 24` desde `C:/sf-c3a-r8-src`: 29 campañas C3A,
   puerta de cobertura, 32 regresiones, comprobación final (568 casos, 356 puntos, 0 diferencias).
2. API 35 (`AXCC6R3919012932`), solo si API 24 aprueba las 61: mismas 61 campañas y criterios. Comprobación específica: los
   veredictos `adopt-twostage` y `adopt-wal-twostage` deben decir el escenario; si es `native-early`, con la traza
   (componente, acción recibida, instantes) y la huella financiera idéntica a la etapa A.
3. Preflight de ADB como en el intento 2 de r7 (texto y código de salida). Sin reinicio físico del HONOR.
4. `phasec3a-reboot-verify` sigue fuera del runner y pendiente de autorización específica.

## 11. Riesgos abiertos

- **Cambio de bytes sin explicar (§2).** Si en API 35 el abridor nativo vuelve a alterar los bytes de la base cerrada antes
  de JS, r8 se detendrá en `phasec3a-js-adopt-verify` con «The early native opener changed the database bytes» y un
  diagnóstico que dice si el volcado lógico sigue igual. Es deliberado: el criterio fijado es que en una adopción sin
  migraciones lo único que cambia son los metadatos externos. Si el contenido lógico resulta idéntico y se decide aceptar
  esa escritura de la plataforma, haría falta otra ronda; la misma causa haría fallar `same-process-restart`, que también
  exige bytes iguales.
- **Carrera residual.** Si la recuperación nativa arranca después de que el arnés lea el estado, el escenario `js` falla
  con «cannot be attributed» (no se atribuye mal); la etapa A falla si se adopta durante ella. Son fallos explícitos de
  orden, no silenciosos, pero pueden exigir repetir.
- **Disparador sin confirmar** hasta leer la traza en el dispositivo.
- Los de r7 siguen: creación del archivo de una generación nueva antes del rechazo, reutilización de inodos, sustitución
  de una base válida, D-3, identidad persistente, L-3, L-4, divergencia T1 del simulador, `enablePromise` directo en el
  constructor heredado.
- Suite intermitente `transactionsScreen`: la ejecución completa de Jest de esta ronda no aprobó por ella.

## 12. Veredicto

La adopción anticipada es una operación válida de producción y el fallo de r7 en API 35 es del arnés. El arnés está
corregido y probado en Node, y el APK r8 está compilado y atestado. **C3A sigue sin validar en API 35**: nada de esto se ha
ejecutado en Android, el disparador exacto no está confirmado y queda una observación de bytes sin explicar. El reinicio
manual sigue pendiente. No se avanza a C3B.

## 13. Ejecución Android r8 (13 de noviembre de 2026, 01:49–02:03Z)

Autorización: integridad estricta (la comparación byte a byte de una base cerrada se mantiene aunque el contenido lógico
coincida). Mismo APK `7b9ea582…`, atestación `50331cf7…`; preflight de integridad y de ADB aprobados en ambos dispositivos
(`android-run/preflight.json`, `adb-preflight-api24.json`, `adb-preflight-api35.json`). Huella previa de 18.145 archivos de
evidencia: 0 diferencias al terminar.

### 13.1 API 24 (`emulator-5554`): validación automática completada

61/61: 29/29 C3A (113/113 Kotlin, 3 veredictos del host), 32/32 regresiones, 568/568 casos, 356/356 puntos de fallo,
48.699 campos comparados con Node, 0 diferencias (`android/api24-coverage.json`). Pares de adopción: escenario `js` en los
dos (normal y WAL), sin recuperación nativa antes de JS, huella financiera canónica idéntica a la etapa A.
`com.smartfin` no instalado en el emulador; `unchanged: true` en las 61.

### 13.2 API 35 (`AXCC6R3919012932`): detenida en `phasec3a-js-adopt-verify`

Aprobadas `phasec3a-native` (113/113), `phasec3a-js-fresh` y `phasec3a-js-adopt-stage`. La etapa B falló con
`The early native opener changed the database bytes`. No se ejecutó nada más (25 campañas C3A y las 32 regresiones).
Sin reintento ni cambios.

**Traza de la adopción anticipada (evidencia del dispositivo):**

| Instante (epoch ms) | Hecho | Fuente |
|---|---|---|
| 1794535360789 | `Application.onCreate` del proceso B (PID 25300, ≠ 25125 de A) | `processIdentity` |
| 1794535360920 | `SmartFinSubscriptionRecoveryReceiver.onReceive` con acción `android.intent.action.BOOT_COMPLETED` | log de observación (`receiver.start`) |
| — | `SmartFinFinancialDeletion.recover` | evento `cleanup.acquired` |
| — | permiso del coordinador | evento `participant.independent` (antes de cualquier `owner.acquired`) |
| — | apertura nativa (`withDatabase`, SQLite 3.44.5, `journal=truncate`, `foreign_keys=1`) | evento `connection` |
| 1794535360964 | adopción: metadatos `legacyAdoption`, misma identidad `65050:242444` | `recordedAt` |
| 1794535360984 | fin del receptor (`recover` = `none`) | log de observación (`receiver.recover`) |
| después | primera lectura del arnés JS; JS no había abierto la base | `inspect` |

La adopción ocurre dentro de la ejecución del receptor (no por proximidad: `recordedAt` está entre su inicio y su fin). La
etapa A muestra lo mismo en su propio proceso (`BOOT_COMPLETED` a 1794535353119, `recover` = `none`) antes de crear la base.
**Queda demostrado** que en este HONOR cada proceso nuevo tras `force-stop` recibe `BOOT_COMPLETED` en el receptor de
recuperación, y que ese receptor es quien adopta antes de JS.

**Integridad de la base heredada:**

| | Etapa A (cerrada) | Proceso B al cargar el JS | Proceso B en la comprobación |
|---|---|---|---|
| SHA-256 | `155cc822…c5cb` | `155cc822…c5cb` (`databaseBeforeSha256`) | `4a8fa18a…db98` |
| Tamaño | 651.264 | — | 651.264 |
| Identidad | `65050:242444` | — | `65050:242444` (misma: escritura en sitio, no sustitución) |
| Archivos | `.db` + `-journal` (0 bytes) | — | `.db` + `-journal` (0 bytes); sin WAL ni SHM |
| 43 tablas | — | — | idénticas a la copia del host de la etapa A (`logicalDumpEqualsStageA: true`) |

Conclusión con los datos disponibles:

- **Confirmado:** diferencia física en sitio dentro de la ventana del receptor; ninguna apertura JS antes; la única conexión
  registrada es la de `SmartFinSubscriptionRemindersModule.withDatabase` (lectura-escritura, sin `NO_LOCALIZED_COLLATORS`).
- **No hay divergencia lógica demostrada** en las 43 tablas financieras. No se declara corrupción financiera.
- **No determinado:** qué bytes cambiaron. El volcado excluye `android_metadata`, `sqlite_*` y la cabecera del archivo, y el
  APK no es depurable (no se puede extraer el archivo). Lo que el código de producción ejecuta en esa conexión es solo
  lectura (`SELECT` de `app_settings`, `PRAGMA foreign_keys`); las sondas sintéticas también. Hipótesis abiertas: sentencias
  de configuración que el framework ejecuta al abrir en lectura-escritura (`android_metadata`/locale, modo de diario) o
  comportamiento del SQLite del fabricante (3.44.5). El logcat del HONOR está vacío.
- **Clasificación:** posible defecto de producción, no confirmado: un abridor nativo `NO_RECOVERY` modifica físicamente la
  base antes de que JS la verifique. No se corrige sin autorización.

### 13.3 Estado final

HONOR sin reinicio, sin proceso sintético vivo; `com.smartfin` con los mismos metadatos (`versionCode=1`, 2026-10-11) y
`unchanged: true` en las 4 campañas. Emulador apagado. HEAD `fc0c114`, stash `f49570ef`, `main` `f955392`, 22 cambios del
checkout principal sin variación. Sin commit. **C3A r8: validada en API 24; no validada en API 35.**
`phasec3a-reboot-verify` sigue sin ejecutar.
