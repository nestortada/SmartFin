# C3A r10 — corrección del verificador de reinicio del HONOR (API 35)

Fecha: 2026-11-15. Alcance: solo herramientas de orquestación y verificación del host. Sin ADB, sin instalación, sin reinicio, sin cambios de producción, driver, arnés ni APK (`0fb1b925…`, atestación `1ac8aa5f…`). La evidencia del intento 1 (`android/reboot-api35-attempt1/`, 18 archivos) y su veredicto original no se modificaron.

## Causa del fallo del host (intento 1)

1. **Fuente de observación no disponible.** El runner observaba el receptor con `adb logcat` (etiqueta `SmartFin5E3`, que `Phase5E3Observe` escribe con `Log.i`). En este HONOR `adb logcat` no entrega ninguna línea de la app sintética: todas las capturas `logcat.txt` de API 35 (las 61 campañas r10 aprobadas y las dos etapas del intento 1) tienen una sola línea de cabecera, frente a unas 160 en API 24. La preparación comprobó que `logcat -v uid` existía, no que los logs de la app fueran visibles. No es un defecto del receptor.
2. **Archivos no generados.** `$observed | Set-Content …` con un array vacío no escribe nada en PowerShell (reproducido sin dispositivo: `pipe.txt` no se crea; `-Value` y `WriteAllText` sí). Por eso faltaron `boot-receiver-observe.txt` y `boot-activitymanager-synthetic.txt`, y el veredicto v1 falló con `Boot observation missing` en lugar de registrar la ausencia.

## Observación desde la propia aplicación (sin cambiar el APK)

No disponible para el flujo de reinicio. `Phase5E3Observe` también escribe `phase5e3-observe.log` en el almacenamiento privado (inaccesible desde el host: paquete release no depurable). Solo lo leen `settleNativeRecovery`/`runAdoptVerify` de `phaseC3AHarness.js` (etapas de adopción) y `phase5e3-auto-inspect`, que exige una instantánea 5E3 (`saved.kind`, `saved.financial`) incompatible con la de C3A; `phasec3a-restart-stage` y `phasec3a-reboot-verify` no lo leen. Exponerlo exigiría cambiar el arnés y recompilar (fuera de esta autorización). Lo que sí registra el APK es `result.json.events` (eventos nativos del coordinador del proceso de la etapa B). Pero una apertura nativa anterior a JS **no** es atribuible al receptor: además del receptor, la llama `SmartFinDatabaseLifecycleModule.recoverFinancialDeletion` (invocable desde JS de producción, `financialDeletionLifecycle.ts`); el Worker queda excluido por la barrera sintética (`phase5d-suppress-recovery` devuelve `retry` antes de `recover`).

## Reevaluación offline del intento 1 (suplementaria; `reevaluation-attempt1.json`)

Con las reglas v2 (`verify-reboot-r10-api35-v2.cjs`), leyendo solo la evidencia conservada:

- **Conclusión A — recuperación tras un reinicio real: aprobada.** Reinicio real (boot_id `b9b3f7b9…`→`ed66ba74…`, boot_count 19→20, uptime 62.802 s→149,6 s); desbloqueo (`RUNNING_UNLOCKED`); procesos distintos (PID 29102/nonce `94a38b0f…` → PID 13571/nonce `89327ec8…`, boot_count 19→20); etapas A y B aprobadas 3/3; misma generación `1abc1a27…` e identidad `65050:171545`; registro del dispositivo con metadatos y volcado de las 43 tablas idénticos a la instantánea; evidencia de la etapa A intacta; paquete personal sin cambios; ninguna conexión sin permiso del coordinador.
- **Conclusión B — receptor tras `BOOT_COMPLETED`: `not_demonstrated`** (observación `incomplete`: archivos ausentes; fuente `logcat` sin líneas de la app). La apertura nativa con permiso (`cleanup.acquired` → `participant.independent` → `connection:`) antes del primer propietario JS es real y segura, pero de origen no atribuible.
- El veredicto original (v1, no aprobado) se conserva tal cual; esta reevaluación no lo sustituye.

## Herramientas corregidas (no ejecutadas en el dispositivo)

| Herramienta | Origen | Cambio |
|---|---|---|
| `write-boot-observation-r10.ps1` | nueva | escribe siempre los dos `.txt` (aun vacíos) y `observation.json` v2 con `confirmed`/`not_observed`/`unavailable`/`incomplete`; descarta líneas anteriores al arranque; no sobrescribe |
| `verify-reboot-r10-api35-v2.cjs` | v1 | conclusiones A y B separadas; estado de observación recalculado desde los archivos (lo declarado no se acepta sin coincidir); B nunca se aprueba por una apertura nativa sin componente identificado |
| `reevaluate-reboot-r10-api35.cjs` | nueva | reevaluación suplementaria con hashes de origen, fecha y limitaciones; se niega a escribir dentro de un intento |
| `run-c3a-reboot-r10-api35-attempt2.ps1` | runner del intento 1 (32+/20−) | carpeta `attempt2`; **puerta de observabilidad antes del reinicio** (si `logcat --pid` no devuelve líneas del proceso vivo de la etapa A, se detiene sin reiniciar salvo `-ConclusionAOnly`); captura `-v epoch` correlacionada con el arranque; auxiliar de observación; veredicto v2 |
| `run-android-c3a-r10-reboot-api35-attempt2.ps1` | runner de campaña del intento 1 (3+/3−) | carpeta `attempt2` |

Diffs: `*.diff`; hashes: `tools.sha256.txt`; derivador: `derive-reboot-api35-attempt2-r10.cjs`.

## Pruebas (sin dispositivo)

- `__tests__/phaseC3ARebootR10Api35.test.ts`: 21/21 (los 20 escenarios pedidos más una variante de dispositivo/proceso/evidencia alterada). Variantes incorrectas rechazadas.
- Auxiliar PowerShell (`static-observation-helper.txt`): archivos creados aun vacíos (0 bytes), los cuatro estados, líneas antiguas ignoradas, sobrescritura rechazada; el estado del auxiliar coincide con el recalculado por el verificador en los 5 casos.
- TypeScript y ESLint sin errores; PowerShell y Node analizados sin errores.

## ¿Hace falta repetir el reinicio?

- Para la **conclusión A**, no: la evidencia conservada del intento 1 la sustenta con las reglas v2.
- Para la **conclusión B**, repetir con el APK actual no aportaría evidencia: el HONOR no expone los logs de la app y el arnés no exporta el log de observación en el flujo de reinicio. El runner del intento 2 lo detectaría **antes** de reiniciar y se detendría. Demostrar B requiere un cambio del arnés (exportar `observeLog` en `phasec3a-reboot-verify`) y un APK nuevo, con su propia autorización.
