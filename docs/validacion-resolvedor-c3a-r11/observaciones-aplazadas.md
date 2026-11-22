# C3A r11: observaciones aplazadas (2026-11-21)

Todas son de severidad baja. No se implementaron, por decisión del propietario: no deben aplicarse durante la validación API 28+. Si alguna se reproduce con severidad mayor, se detiene la integración.

| # | Observación | Origen | Ubicación | Prueba que la cubriría |
|---|---|---|---|---|
| 1 | Un fallo de permisos durante la recuperación de Android podría salir como `DATABASE_IO_ERROR` (no reintentable) aunque el journal siga caliente. Android puede lanzar `SQLiteCantOpenDatabaseException` en lugar de solo lectura. | code-quality-reviewer | `SmartFinDatabaseLocation.kt`, `catch` de `recoverHotJournal` | Sonda Android: archivo de solo lectura con journal caliente; se espera `DATABASE_RECOVERY_PENDING` |
| 2 | `ErrnoException` (`Os.stat`) e `IllegalStateException` (`check`) pueden escapar de `recoverHotJournal` sin tipificar: rechazo de la promesa en vez de `status=refused`. Mismo patrón que ya existía en `resolve`. | code-quality-reviewer | `recoverHotJournal`, `identity()` | Prueba del modelo, archivo borrado durante la recuperación |
| 3 | Adopción de un `smartfin.db` heredado sin metadatos: el rollback, la única escritura y hecha por SQLite, ocurre antes de comprobar que el esquema es de SmartFin. D-1 decía «kept untouched». | security-privacy-reviewer (O1) | `resolve`, rama legado → `requireContent` | Node: legado sin las tablas requeridas con journal caliente válido; SHA-256 sin cambios y rechazo |
| 4 | Sin `PRAGMA quick_check` tras el rollback: un journal coherente pero dañado podría dejar una corrupción que solo se detecta más tarde. | security-privacy-reviewer (O2), android-native-reviewer (hallazgo 4 previo) | `recoverHotJournal` | Node: journal sintético que deja un índice incoherente; rechazo tras la recuperación |
| 5 | Sin la app abierta, el trabajo en segundo plano (Worker, receptor, borrado financiero) queda pendiente con backoff, porque solo el dueño JS recupera. Es una degradación conocida y coherente con el diseño. | android-native-reviewer | `SmartFinSubscriptionWorker.kt`, `withDatabase` | Documentar; sonda con solo el Worker activo |
| 6 | Los códigos nuevos `DATABASE_RECOVERY_PENDING` y `DATABASE_BUSY` no están documentados en `docs/ARQUITECTURA.md` ni en `docs/BASE_DE_DATOS.md`. | android-native-reviewer | documentación vigente | No aplica |

Otras notas de los revisores, sin acción por ahora:
- Un `DatabaseResolutionError` reintentable que llegara desde `verifyOpened` dejaría un latch hasta reiniciar. Bajo el dueño exclusivo hoy es inalcanzable.
- `SQLiteTableLockedException` cae en `DATABASE_OPEN_FAILED`.
- La recuperación retiene el monitor del resolvedor mientras dura el rollback.
