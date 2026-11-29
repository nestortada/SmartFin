# C3A r10 — procedimiento de reinicio real en el HONOR (API 35)

Estado: **preparado, no ejecutado**. El reinicio físico del HONOR requiere una autorización expresa adicional. Referencia aprobada: reinicio real en el emulador API 24 (`android/reboot-api24-attempt1`, §12 del informe r10).

## Herramientas (derivadas por sustitución exacta de las de API 24; `reboot-api35-authorization/`)

| API 35 | Origen (fijado) | Cambios |
|---|---|---|
| `run-android-c3a-r10-reboot-api35.ps1` (`579d400a…`) | `run-android-c3a-r10-reboot.ps1` (`97f66d41…`) | serial fijo `AXCC6R3919012932`; evidencia `reboot-api35-attempt1` (4 líneas) |
| `run-c3a-reboot-r10-api35.ps1` (`75e572c3…`) | `run-c3a-reboot-r10.ps1` (`7336d35f…`) | identidad HONOR (API 35, `CRT-NX3`); interruptores `-OwnerReady` y `-RebootAuthorized` obligatorios; identidad del APK congelado; espera del desbloqueo manual; observación del arranque filtrada por el uid sintético; veredicto API 35 |
| `verify-reboot-r10-api35.cjs` (`8af78e8b…`) | `verify-reboot-r10.cjs` (`72a140a7…`) | identidad HONOR y desbloqueo; observación del receptor y del coordinador |

Arnés, aserciones, APK (`0fb1b925…`), atestación (`1ac8aa5f…`), producción y driver sin cambios. Los diffs completos están en `reboot-api35-authorization/*.diff`.

## Ejecución futura (solo con autorización escrita)

Desde `C:\sf-c3a-r10-src`:

```
run-c3a-reboot-r10-api35.ps1 -Serial AXCC6R3919012932 -Api 35 -OwnerReady -RebootAuthorized
```

**Preflight operativo (propietario):** confirmar que puede reiniciar el teléfono ahora (sin llamadas, navegación, pagos, descargas, copias de seguridad ni tareas críticas en curso), que el teléfono tiene batería suficiente o está conectado, y que estará presente para desbloquearlo a mano tras el arranque. `-OwnerReady` solo se pasa tras esa confirmación.

### Puerta A — antes del reinicio
Comprobaciones del runner r10 (hashes del APK y de la atestación, atestación embebida, 391 fuentes, arnés, aislamiento del paquete y del uid, metadatos del paquete personal), modelo `CRT-NX3` y API 35. Etapa `phasec3a-restart-stage` en un paquete sintético limpio: generación registrada, base cerrada por el arnés antes de guardar la instantánea; el proceso se mantiene vivo (`-KeepRunning`) para que lo termine el reinicio. Se registran en el host: SHA de la evidencia de la etapa A, `boot_id`, `boot_count`, uptime, estado de usuario y PID. Cualquier fallo detiene el runner antes del reinicio.

### Puerta B — reinicio
Un único `adb -s AXCC6R3919012932 reboot`; espera de `sys.boot_completed=1`; **el propietario desbloquea el teléfono a mano** (el runner espera hasta 15 min el estado `RUNNING_UNLOCKED`; nunca introduce credenciales). Reinicio real exigido: `boot_id` distinto, `boot_count` mayor y uptime menor.

### Puerta C — verificación
1. Observación del arranque (hasta 120 s, sin provocar nada): líneas `SmartFin5E3` del uid sintético (`receiver.start:android.intent.action.BOOT_COMPLETED`, `receiver.recover:<estado>`) y líneas de `ActivityManager` que nombran el paquete sintético (inicio del proceso para la difusión). Su ausencia se registra.
2. `phasec3a-reboot-verify` con `-PreserveData -NoForceStop` (no mata el proceso que el receptor pueda haber iniciado): metadatos del resolvedor idénticos, misma generación, misma identidad física, volcado de las 43 tablas idéntico a la instantánea de la etapa A, sin bases nuevas ni migraciones.
3. Veredicto del host (`verify-reboot-r10-api35.cjs`): proceso nuevo (nonce) de un arranque posterior (`boot_count`), misma generación e identidad, evidencia de la etapa A intacta, paquete personal sin cambios, HONOR y desbloqueo; y, si en los eventos del proceso de la etapa B hay una conexión nativa antes del primer propietario JS, debe ir precedida de un permiso del coordinador (`participant.*`).

Orden observable del receptor: recepción de `BOOT_COMPLETED` (ActivityManager), inicio del receptor (`receiver.start:`), `SmartFinFinancialDeletion.recover` y su resultado (`receiver.recover:`), permiso del coordinador (`participant.independent`), apertura `withDatabase` (`connection:`), primera operación JS (`owner.acquired`). La resolución de la generación se comprueba por los metadatos sin cambios; **el cierre de la conexión nativa no tiene evento propio** (limitación).

## Política de detención

Primer error inesperado: detener, conservar toda la evidencia, no reintentar, no reiniciar otra vez, no recompilar, no tocar arnés ni aserciones, no continuar en otro dispositivo, no acceder a `com.smartfin`.

## Limitaciones

- La comparación de las filas financieras la hace el arnés en el dispositivo contra su instantánea privada; el host verifica generación, identidad, procesos, arranque y eventos del coordinador.
- WAL/journal no observables desde el host (paquete no depurable); la etapa A cierra la base.
- Si el receptor corre en un proceso distinto del de la etapa B, sus eventos del coordinador no aparecen en `result.json`; solo quedan sus líneas `SmartFin5E3`.
- Reiniciar el HONOR afecta a todo el teléfono (sesiones, alarmas, apps del propietario).
