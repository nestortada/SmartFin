# Integridad antes de las migraciones r1: diagnóstico de phaseint-lock (intento 4, Android API 24)

## Identidad

| Elemento | Valor |
|---|---|
| APK | `4fc2b69e90115d25ea6a717b6b91c75cece40dd20d2c822c7e0c3f6b2f8cc341` (34.082.912 bytes) |
| Atestación | `c37d8939eed7fa887806fba1f3b4b864e0d908b3d1187989e784756d18bd9da3` |
| Workspace | `C:/sf-integrity-r1d-20261122` |
| AVD | `SmartFin_Guard_Synthetic_API24` (`emulator-5554`, API 24) |

Producción no cambió: `src/database/sqliteDatabase.ts` es idéntico al validado en Node. Kotlin, el driver y el probe son
idénticos a los del intento 3. Solo cambian el arnés y el runner. Los diffs están en
`C:\sf-cifix-validation-20261121\integrity-android\harness-attempt3-to-4-final.diff` y `runner-attempt3-to-4-final.diff`.

**Resultado original del intento 3:** `Not a lock failure: Error: SQLite state verification receipt timed out`, sin
traza.

**Resultado del intento 4:** se reproduce el mismo resultado, ahora con evidencia completa. El caso sigue **no aprobado**:
no se cambió su condición de aprobación.

## Cronología

Los tiempos son milisegundos desde `open-start` (`result.json` → `captureError.events`; también en logcat como
`PHASEINT_EVENT`).

| ms | Evento |
|---|---|
| 0,0 | `open-start` |
| 0,1 – 0,9 | permiso del coordinador (`acquire`); `checkOwner` hasta 1,8 |
| 1,8 – 4,6 | resolución nativa (`resolveDatabase`) |
| 4,7 – 7,3 | apertura del driver (`openExisting: true`) |
| 7,4 – 10,2 | verificación de generación e identidad (`verifyOpenedDatabase`) |
| 10,4 – 12,3 | consulta de estructura: enviada al puente nativo y respondida |
| 12,5 | `lock-acquire-start` |
| 15,0 | `lock-acquire-confirmed` (2,5 ms); `PRAGMA integrity_check;` enviada al driver y al puente (`backgroundExecuteSqlBatch`) |
| 10.027,6 | vence el recibo `state verification`: `quarantine` |
| 10.028,5 | `close` de la conexión rechazado por el driver: «database cannot be closed while a transaction is in progress» |
| 10.029,5 – 10.030,2 | segunda `quarantine` y liberación del permiso (`release`) |
| 10.030,3 | `open-settled`: rechazo `SQLite state verification receipt timed out` |
| 10.030,4 – 10.031,5 | el arnés libera el bloqueo exclusivo |
| 10.082,9 | llega tarde el callback de la comprobación: termina bien (10.067,8 ms en el puente) |
| 11.575,9 | segunda apertura: rechazada en 2,5 ms con «Database lifecycle quarantined; restart process» |

## Evidencia nativa (`dbinfo-snapshots.txt`, `dumpsys dbinfo`)

- **Conexión del probe:** `execute ... succeeded, sql="BEGIN EXCLUSIVE;"` a las 00:23:07.070. El bloqueo exclusivo es
  real.
- **Conexión del driver**, sobre la misma ruta `phase5b2_synthetic.db`: `executeForCursorWindow started N ms ago - running,
  sql="PRAGMA integrity_check;"` desde las 00:23:07.072, con N = 115, 2.439, 4.754, 7.087 y 9.401 ms en instantáneas
  sucesivas, y sin «Connection waiters».

  Instantánea final: `executeForCursorWindow took 10065ms - succeeded`. **La sentencia sí llegó a SQLite** y quedó
  esperando el bloqueo durante más de 2,5 s sin devolver BUSY. Terminó bien en cuanto se liberó.
- **logcat por etiquetas:** ningún «database is locked», «busy» ni reintento de `SQLiteConnection` o del driver.

## Clasificación (A–D de la autorización)

- **A, BUSY o LOCKED:** no ocurre. Android no devolvió BUSY en al menos 10,07 s.
- **B, espera en el coordinador o el driver:** no. El permiso, la resolución, la apertura y la verificación respondieron
  en milisegundos. La espera está **dentro de SQLite**, en la conexión del driver, mientras se ejecuta `PRAGMA
  integrity_check`.
- **C, rechazo controlado por plazo vencido:** sí. Es lo observado:
  - SmartFin vence su recibo de 10 s;
  - pone en cuarentena el ciclo de vida nativo;
  - libera el permiso del coordinador;
  - rechaza con un error observable;
  - la segunda apertura responde en 2,5 ms con la cuarentena, sin quedarse colgada.
- **D, solo vence el plazo del arnés:** no. El runner terminó con normalidad, en unos 12 s.

## Estado financiero y escrituras

| Aspecto | Resultado |
|---|---|
| Sentencias SQL de SmartFin | solo la consulta de estructura y una `PRAGMA integrity_check`; 0 escrituras; `applySchema` y migraciones no empezaron |
| Volcado lógico nativo (42 tablas) | igual antes y después |
| Esquema y tablas financieras | idénticos |
| Versiones de migración | `[1,2,3,5]` antes y después (la migración 4 sigue pendiente) |
| Identidad física | `64512:115400` antes y después |
| Metadatos y generación | idénticos |
| Journal | modo rollback (cabecera 1/1), `-journal` de 86.696 bytes antes y después |

## Liberación de recursos

- **Liberado:** el permiso del coordinador.
- **No liberado dentro del proceso:**
  - la conexión del driver no pudo cerrarse mientras la sentencia seguía en curso, y queda como `failedInitialization`;
  - el binding JS nativo sigue registrado (`jsBinding = 3521c4ae…`, `pendingOpenAttempts = 1`).

Es el comportamiento diseñado para un recibo vencido: cuarentena y reinicio obligatorio. No se ha probado si el acceso se
recupera al reiniciar el proceso sin el bloqueo, porque esta autorización cubre una sola campaña.

## Causa

- **Confirmada:** SQLite en Android API 24 **espera** el bloqueo exclusivo de otra conexión del mismo proceso, en vez de
  devolver BUSY a los 2,5 s, durante al menos 10,07 s. Por eso el recibo de 10 s vence primero.
- **Hipótesis pendiente** (`android-native-reviewer`): `executeForCursorWindow` reintenta hasta unas 50 veces el busy timeout
  de 2,5 s (unos 128 s).
- **No hay regresión de la corrección:** sin ella, la primera lectura bajo el bloqueo (la consulta de estructura o
  `applySchema`) habría quedado igual de bloqueada dentro del mismo tipo de recibo.
- **El defecto está en el oráculo del arnés:** la aserción `/lock|busy/` no puede cumplirse con un recibo de 10 s mientras
  Android espera más tiempo.
