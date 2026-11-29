# Reanudación 1 de API 35: diagnóstico de la parada en `phase1a3b-flows`

## Resultado

| # | Campaña | Resultado |
|---|---|---|
| 1 | `phase1a3b-migration-atomicity` | Aprobada (33 casos) |
| 2 | `phase1a3b-integrity` | Aprobada (13 casos) |
| 3 | `phase1a3b-flows` | **Fallida**: `v4-v5-flows` |
| 4–14 | `phase1a3a-identity` … `phase6a-precision` (11 campañas) | No ejecutadas (política de parada) |

Con el mismo APK (`6fe5f904…`) y la misma atestación (`7409e354…`), verificados por el runner en cada campaña.
`com.smartfin` no está instalado en este AVD.

## Fallo

Paso «version 4 incompatible» de `runPhase1A3BFlows` (`scripts/phase1a4b/phase1a3bProbes.ts`, copiado en el workspace como
`phase1a3bProbes.ts`).

- **Qué hace el paso:** sobre una base rebajada a la versión 4, sin las tablas de cuotas, editar una compra debe fallar en la
  primera comprobación protegida, sin cambiar nada.
- **Qué exige el oráculo:** que la clase del error sea exactamente `other: no such table: installment_allocations`.
- **Mensaje observado** (logcat `PHASE1A3B_V4_GUARDED_STEP_ERROR`):

```
no such table: installment_allocations (code 1 SQLITE_ERROR): , while compiling: SELECT 1 AS found FROM installment_allocations a
        JOIN installment_purchases p ON p.id = a.installment_purchase_id
        WHERE p.transaction_id = ? AND a.status = 'active' LIMIT 1;
```

## Causa

- **Es un tercer formato del mensaje de Android que el clasificador del oráculo no reconoce.**
- `missingTableName` (1a.4B r5) solo acepta, de forma deliberadamente estricta, los dos formatos observados hasta ahora:

| Plataforma | Texto entre el nombre de la tabla y la sentencia | Sufijo |
|---|---|---|
| API 24 (emulador) | ` (code 1): , while compiling: ` | ninguno |
| API 35 (HONOR, r4) | ` (Sqlite code 1 SQLITE_ERROR): , while compiling: ` | `, (OS error - 2:No such file or directory)` |
| **API 35 (emulador AOSP, este AVD)** | ` (code 1 SQLITE_ERROR): , while compiling: ` | ninguno |

- **El dato estable coincide:** la tabla (`installment_allocations`) y la sentencia compilada son idénticas byte a byte a la
  que produce la comprobación protegida de producción. Lo comprobé sobre el texto del logcat. Solo cambia la redacción del
  código SQLite.
- **Por qué no apareció antes:** es la primera vez que las regresiones 1a.4B se ejecutan en una imagen AOSP de API 35. Las
  anteriores en API 35 fueron en el HONOR, y en este AVD dedicado solo se habían ejecutado las campañas de integridad y C3A.
- **No es un defecto de SmartFin ni de la corrección de integridad:** el error lo produce la consulta protegida sobre una base
  de la versión 4, como se espera.
- **Límite:** la comprobación siguiente del mismo paso («The failed version 4 step left changes») no llegó a ejecutarse,
  porque el oráculo lanzó antes. Por tanto, **en API 35 no está demostrado** que ese paso no deje cambios.

## Estado tras la parada

- Sin reintento, sin recompilar y sin pasar a la siguiente campaña.
- El proceso sintético ya no está vivo: el runner hizo `force-stop` al terminar la campaña fallida. La evidencia completa está
  en `phase1a3b-flows/` (`result.json`, `logcat.txt`, `environment.json`, atestación).

## Corrección propuesta (requiere autorización)

**Cambio:** reconocer la tercera variante en `ANDROID_MISSING_TABLE_SPELLINGS`: `{code: ' (code 1 SQLITE_ERROR): , while
compiling: ', suffix: ''}`.

- La misma tabla y la misma sentencia exacta siguen siendo obligatorias.
- Cualquier otra variante sigue sin reconocerse.

**Cumplimiento:**

- Es un cambio de un oráculo existente de la campaña 1a.4B, compilado en el APK. Exige revisión de `test-reviewer`, ampliar
  las pruebas Node de clasificación (`__tests__/phase1a4bSqliteErrorClassificationR5.test.ts`), un APK nuevo (intento 7) y
  volver a ejecutar en API 35.
- Para no mezclar binarios en la consolidación, las 32 regresiones 1a.4B se ejecutarían en API 35 con el APK nuevo.
