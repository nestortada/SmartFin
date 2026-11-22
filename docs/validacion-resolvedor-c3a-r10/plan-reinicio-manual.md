# C3A r10 — plan de la prueba manual de reinicio (`phasec3a-reboot-verify`)

Estado: **plan, no ejecutado**. Requiere una autorización separada. Ningún dispositivo se reinició al redactarlo.

## Qué comprueba

Que una instalación C3A ya resuelta (generación activa y metadatos del resolvedor) sobrevive a un reinicio real del sistema operativo: tras el arranque, el receptor de recuperación (acciones registradas en el manifiesto, entre ellas `BOOT_COMPLETED`) y la primera apertura JS reconocen la misma generación, la misma identidad física y los mismos datos, sin adopción nueva, restauración ni migración.

## Secuencia

1. `phasec3a-restart-stage` (paquete sintético limpio, generación registrada, proceso mantenido) con su evidencia y SHA de la base cerrada.
2. Reinicio real del dispositivo (`adb -s <serial> reboot`) y espera a `sys.boot_completed=1`.
3. `phasec3a-reboot-verify` con `-PreserveData` (sin `pm clear`): misma generación, identidad, metadatos, 43 tablas y huella financiera; trazas del receptor tras el arranque.

## Condiciones de seguridad

- Solo el paquete `com.smartfin.snapshot5b2.tests`; el APK y la atestación r10 congelados (`0fb1b925…`, `1ac8aa5f…`), verificados antes de instalar.
- Orden: primero el AVD `emulator-5554` (API 24); el HONOR (`AXCC6R3919012932`) **solo** con autorización expresa para su reinicio físico, informando antes de que el reinicio afecta a todo el teléfono (sesiones, alarmas y apps del usuario, incluida `com.smartfin`, cuyo estado se comprueba solo pasivamente antes y después).
- Sin root, sin `run-as` sobre apps ajenas, sin cambios de configuración regional ni ajustes globales.
- Un único intento por dispositivo; ante el primer fallo, detenerse sin reintentar ni modificar nada.

## Evidencias

- Las carpetas `android/api24/phasec3a-restart-stage` y `android/api35/phasec3a-restart-stage` ya existen (campaña automática de r10) y el runner r10 se niega a sobrescribir. La prueba manual necesita carpetas propias (por ejemplo `android/api24-reboot/…`): eso exige derivar un runner de reinicio (cambio de herramienta, sin tocar APK, producción ni aserciones) y una autorización para prepararlo.
- Registrar: uptime antes y después (prueba del reinicio), `boot_count`, PID y nonce de ambas etapas, metadatos del paquete personal antes y después, SHA, identidad y tamaños de la base.
- No mezclar con las evidencias automáticas r10 ni con r1–r9.
