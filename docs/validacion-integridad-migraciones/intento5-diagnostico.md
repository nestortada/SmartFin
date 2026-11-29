# Integridad antes de las migraciones r1: diagnóstico del intento 5 (Android API 24)

## Identidad

| Elemento | Valor |
|---|---|
| APK | `a5cbf6ad1ca64e8e607fc490b8848576b5702ad4e7db6c3e376c239e48fe1f23` (34.106.300 bytes) |
| Atestación | `35424236aa9bb5b0fe5ac3d3a901436962cdadddd425ee21f3cb150101e18c60` |
| Workspace | `C:/sf-integrity-r1f-20261122` |
| AVD | `SmartFin_Guard_Synthetic_API24` (`emulator-5554`), arranque en frío |
| Producción | `src/database/sqliteDatabase.ts` `312d60a4…`, idéntico en las atestaciones de los intentos 1, 2, 3, 4 y 5 |

## Resultado

**Se detuvo la ejecución dirigida** con el par de recuperación a medias. Siguiendo la política de parada, no hubo
reintento, recompilación ni cambio del arnés.

| Campaña | Resultado |
|---|---|
| `phaseint-lock` | **Aprobada** (3 casos): rama `receipt-timeout` y oráculo con las condiciones 1 a 13 cumplidas |
| `phaseint-quarantine-stage` (etapa A) | **Fallida por un defecto del arnés.** El oráculo aprobó las 13 condiciones y las comprobaciones financieras anteriores también pasaron. Falló después, al guardar la evidencia para el reinicio: `ReferenceError: Property 'stateAfter' doesn't exist` |
| `phaseint-quarantine-recovery` (etapa B) | No ejecutada |
| Veredicto conjunto (`verify-lock-attempt5.cjs`) | No ejecutado; no se escribió `phaseint-lock-verdict.json` |

Como la condición 14 no está demostrada, **`phaseint-lock` no puede declararse aprobado**.

## Causa

- **Defecto del arnés del intento 5**, introducido en este intento, en `phaseIntegrityHarness.js` (bloque `if (lock &&
  stage)` de `runFault`).
- `stateAfter` y `journalAfter` se declaran con `const` dentro del bloque anterior `if (lock) { ... }`. El guardado de la
  etapa A los usa fuera de ese bloque, donde no existen.
- `phaseint-lock` no pasa por ese guardado, porque `stage` es falso; por eso aprobó.
- El análisis estático (ESLint `no-undef`) del arnés del intento 5 encuentra exactamente esas 3 referencias, todas en la
  línea 854, y ninguna más. El arnés del intento 4 no tiene ninguna.
- No lo detectaron ni el autotest offline (solo extrae `lockOracle`) ni las dos revisiones.

## Evidencia de lo que sí se demostró en API 24

**`phaseint-lock` (pid 3958):**

- **Bloqueo:** confirmado en 4,8 ms. La comprobación se entregó al puente nativo a los 27,5 ms.
- **Vencimiento:** cuarentena a los 10.049,9 ms, a 10.027,8 ms de la respuesta de la consulta de estructura. Después, el
  cierre fue rechazado («transaction in progress»), hubo una segunda cuarentena, se liberó el permiso a los 10.054,6 ms y
  la apertura se resolvió a los 10.055,1 ms con `SQLite state verification receipt timed out`.
- **Callback tardío:** correcto, a los 10.127,4 ms, después de liberar el bloqueo (10.058,4 ms).
- **Segunda apertura y sonda `withDatabaseMaintenance`:** ambas rechazadas por cuarentena, en 3,4 ms y 2,4 ms. La operación
  no llegó a ejecutarse.
- **Sin escrituras:** solo la consulta de estructura y una `PRAGMA integrity_check`.
- **Estado:** 42 tablas exactas antes y después, versiones `[1,2,3,5]`. Volcado lógico, esquema, datos financieros,
  identidad (`64512:115279`) y generación idénticos.
- **Prueba nativa** (parser del veredicto, solo lectura, sin escribir el veredicto):
  - en 7 de 13 instantáneas `PRAGMA integrity_check` aparece `running` en SQLite mientras la conexión de la sonda conserva
    `BEGIN EXCLUSIVE`, confirmado en la instantánea siguiente;
  - lo más largo observado fueron 7.773 ms; la sentencia terminó con `took 10096ms`;
  - logcat sin «busy» ni «locked».

**`phaseint-quarantine-stage` (pid 4262):** la misma secuencia. Cuarentena a 10.020,1 ms de la respuesta de la consulta de
estructura, segunda apertura y sonda rechazadas en 3,2 ms y 2,2 ms, oráculo aprobado. Prueba nativa: 7 de 13 instantáneas,
7.699 ms observados como máximo.

**`com.smartfin`:** sin cambios en las dos campañas (`production-package-unchanged.json`).

## Estado tras la parada

- **Proceso de la etapa A (pid 4262):** sigue vivo y en cuarentena, porque el runner de dos etapas se detuvo antes del
  `force-stop`. No se tocó.
- **Evidencia:** queda en `android/attempt5/api24/phaseint-lock/`, `android/attempt5/api24/phaseint-quarantine-stage/` y
  `android/attempt5/api24/quarantine-recovery-twostage/` (vacía; el manifiesto no llegó a escribirse).
- **Intentos 1 a 4, APK r10, r11 e intento 4:** intactos.

## Corrección propuesta (requiere autorización)

**Cambio mínimo del arnés:**

- Declarar `let stateAfter, journalAfter;` antes del bloque `if (lock)` y asignarlas dentro, en lugar de `const`.
- No cambia ninguna condición ni comprobación.
- Además, añadir al procedimiento previo a compilar el análisis `no-undef` del arnés, que habría detectado el defecto.

**Ejecución propuesta:**

- Un APK nuevo, con identidad y atestación propias.
- Repetir la parte `lock` completa en API 24 con ese APK: `phaseint-lock`, el par de recuperación y el veredicto conjunto.
  Así, el veredicto de `phaseint-lock` y la recuperación salen del mismo binario.
- Si aprueba, continuar con el alcance ya autorizado.
