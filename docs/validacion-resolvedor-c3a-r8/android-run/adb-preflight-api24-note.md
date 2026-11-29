`stable: false` en `adb-preflight-api24.json` solo por el filtro `maestro`: coincide con dos servidores `maestro mcp` en reposo
(PIDs 32000/12712/32480 y 27840/31460/3576). No son validaciones Android; no hay runners, Gradle ni Jest activos; el mutex
de campaña está libre; ADB 40/40 `getprop` (texto 24, salida 0), 20/20 `echo` con nonce, `exit 7` -> 7. No se tocaron.
