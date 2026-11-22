`adb-preflight-api24.json` marca `stable: false` solo porque su filtro de procesos (`maestro`) coincide con dos servidores
`maestro mcp` en reposo (PIDs 29832/9788/6476 y 33240/21696/16916, iniciados 03:14:41Z y 03:16:59Z, uno por sesión de Claude).
No son validaciones Android: no hay ningún `run-android-*`, `run-all-*`, `run-c3a-twostage*`, `gradlew` ni `jest` activo y el
mutex de campaña `SmartFinPhase5DTests-emulator-5554` está libre. Las comprobaciones de ADB son 40/40 (`getprop`, texto `24` y
salida 0), 20/20 (`echo` con nonce) y propagación de código de salida correcta (`exit 7` -> 7).
Nota: esos servidores ya existían durante el intento 1 (son clientes potenciales de ADB); no se detuvieron ni se modificaron.
