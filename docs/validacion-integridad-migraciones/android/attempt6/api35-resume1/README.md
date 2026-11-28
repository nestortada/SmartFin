# Intento 6: reanudación 1 de Android API 35

## Motivo

La ejecución completa de API 35 del intento 6 (carpeta `../api35/`) se detuvo en la regresión 1a.4B número 19 de 32,
`phase1a3b-migration-atomicity`.

- **En el dispositivo, la campaña aprobó:** 33 de 33 casos.
- **Lo que falló fue el runner:** su paso final `adb logcat -d -v threadtime --pid 17318` devolvió un código de salida
  distinto de cero. El runner se detuvo antes de descargar el resultado y de completar sus comprobaciones.
- **Evidencia de la parada:** `../api35/phase1a3b-migration-atomicity/` (incompleta: sin `result.json` del runner) y
  `../api35/phase1a3b-migration-atomicity-post-stop/` (resultado del dispositivo con MD5 `18165456…`).
- **Esa ejecución no se cuenta como completa ni como aprobada.** Esta reanudación repite la campaña.

## Autorización (2026-11-28)

**Alcance:** solo las 14 campañas necesarias para terminar API 35, con el mismo binario.

1. `phase1a3b-migration-atomicity`, repetida.
2. Las 13 regresiones pendientes: `phase1a3b-integrity`, `phase1a3b-flows`, `phase1a3a-identity`, `phase1a3a-atomicity`,
   `phase1a3a-unknown`, `phase1a3a-unknown-restart`, `phase6b3-atomicity`, `phase1a2-atomicity-historical`,
   `phase1a2-statements`, `phase6b3-probes`, `phase6b3-unknown`, `phase6b3-unknown-restart` y `phase6a-precision`.

**Único cambio operativo:** esta carpeta de evidencias.

- El runner se copia en `run-android-integrity-r1-attempt6-resume1.ps1` con una sola sustitución: la ruta de salida exigida.
  Diff en `C:\sf-cifix-validation-20261121\integrity-android\runner-attempt6-to-resume1.diff`.
- El runner original, el arnés, los oráculos, producción, Kotlin, el driver, las migraciones y los timeouts no cambian.
- No se recompila.
- La secuencia está en `run-api35-resume1-attempt6.ps1`.

**Política:**

- Ante cualquier fallo, también un `adb logcat` con código distinto de cero, el runner se detiene.
- No hay reintento automático ni se pasa a la campaña siguiente.

## Identidad verificada antes de ejecutar

| Elemento | Valor |
|---|---|
| APK | `6fe5f9045cbdb2b1e560cf132d9beb5b90893416fa752148b7708758b8d9557f`, 34.110.172 bytes (igual a `../authorization/apk-identity.json`) |
| Atestación | `7409e3548660f0c6e843c2eec6323606c07d975ebabf31b031927a0c2778c87f` (también la incrustada en el APK) |
| Workspace | `C:/sf-integrity-r1g-20261122` |
| APK instalado | mismo MD5 que el compilado (`2f3be03e…`), paquete `com.smartfin.snapshot5b2.tests`, no depurable |
| Dispositivo | `emulator-5556`, API 35, AVD `SmartFin_Integrity_Synthetic_API35` |
| `com.smartfin` | no está instalado en este AVD; la comprobación del runner compara «ausente» antes y después |

## Aislamiento de la ejecución interrumpida

Evidencia en `pre-isolation-run1-process/`.

- **Observación pasiva del pid 17318:**
  - el proceso pertenecía solo al paquete sintético: UID 10209 = `appId` del paquete, `cmdline` del paquete;
  - `dumpsys dbinfo` y `dumpsys activity processes` registrados;
  - la copia del dispositivo de `result.json` conservaba el MD5 `18165456…`;
  - hashes de la evidencia posterior a la parada registrados.
- **Después:** `am force-stop` solo del paquete sintético, sin borrar datos y sin reiniciar Android (`bootCount` 1).
  `pidof` vacío y `ps -A` sin el paquete.

## Relación con la primera ejecución de API 35

Siguen siendo válidas, con el mismo APK y la misma atestación:

- en `../api35/`, el conjunto dirigido (incluido el veredicto conjunto de `phaseint-lock`), el rendimiento, el par
  hot-journal de C3A con las 29 campañas C3A y las primeras 18 regresiones 1a.4B;
- esta carpeta aporta las 14 restantes.

En la consolidación, `phase1a3b-migration-atomicity` cuenta una sola vez, con el resultado de esta reanudación.
