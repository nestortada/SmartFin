# Comandos de validación visual

Escritos para PowerShell, con `agent-device` 0.21.31 y `adb`. **Ejecutados el 2026-12-23** en el emulador API 35 (etapa 4.1): `open`, `snapshot -i`, `screenshot`, `close` y todas las órdenes de `adb`. Sin ejecutar: `diff screenshot`, `perf frames` y `settings appearance`. Para navegar, sigue la skill `agent-device`.

## Preparar

```powershell
$env:AGENT_DEVICE_NO_UPDATE_NOTIFIER = '1'
adb devices -l
adb -s emulator-5554 shell getprop ro.build.version.sdk
adb -s emulator-5554 shell pm list packages com.smartfin
adb -s emulator-5554 shell settings get system font_scale
adb -s emulator-5554 shell wm density
adb -s emulator-5554 shell cmd uimode night
agent-device open com.smartfin.prueba --foreground --serial emulator-5554
```

Antes de cada tanda de capturas, comprueba qué app está delante y sigue solo si es `com.smartfin.prueba`:

```powershell
adb -s emulator-5554 shell dumpsys window | Select-String mCurrentFocus
```

Mantén el serial en **todas** las órdenes: sin él dependen de la sesión abierta y podrían actuar sobre un teléfono conectado. `android/app/build.gradle` declara `com.smartfin`: antes de instalar un APK de prueba, comprueba su `applicationId`.

Anota la escala de letra, la densidad y el modo nocturno: son los valores que se restauran al final. **SmartFin no sigue el tema del sistema:** arranca en oscuro y solo cambia en Ajustes → «Tema de la App». `settings appearance` y `cmd uimode` no cambian sus pantallas, solo el color de los iconos de la barra de estado.

## Capturas

Cambia antes el tema en Ajustes de la app.

```powershell
agent-device screenshot artifacts/design/<fecha>-inicio/inicio-claro-normal.png --serial emulator-5554
# cambia el tema a Oscuro en Ajustes de la app
agent-device screenshot artifacts/design/<fecha>-inicio/inicio-oscuro-normal.png --serial emulator-5554
agent-device diff screenshot --baseline <antes.png> <despues.png> --out <diff.png>
```

## Letra y pantalla al máximo

```powershell
adb -s emulator-5554 shell settings put system font_scale 2.0
adb -s emulator-5554 shell wm density <densidad mayor que la anotada>
```

En la 4.1 se usó densidad 540 sobre 420. Al cambiar la densidad, la actividad se recrea: vuelve a abrir la app antes de capturar.

En API 24 la escala máxima de los ajustes del sistema es 1,3; desde API 34 llega a 2,0. Anota la que usaste.

## Accesibilidad

```powershell
agent-device snapshot -i --serial emulator-5554
```

Lista los controles con rol y etiqueta; en `uiautomator`, un control pulsable de clase `ViewGroup` es un `Pressable` sin rol. **Con la sesión de `agent-device` abierta, `adb shell uiautomator dump` falla en silencio**: ejecuta antes `agent-device close`. Los elementos del menú «Más» salen con límites inválidos (alto negativo): tócalos por coordenadas de la captura. La orden `audit` no existe en la 0.21.31. TalkBack se activa y se recorre a mano.

## Frames

```powershell
adb -s emulator-5554 shell dumpsys gfxinfo com.smartfin.prueba reset
# recorrido de la línea base: 6 gestos hacia arriba y 6 hacia abajo, con 0,7 s entre ellos
adb -s emulator-5554 shell 'for i in 1 2 3 4 5 6; do input swipe 540 1700 540 500 250; sleep 0.7; done; for i in 1 2 3 4 5 6; do input swipe 540 500 540 1700 250; sleep 0.7; done'
adb -s emulator-5554 shell dumpsys gfxinfo com.smartfin.prueba
```

Anota `Total frames rendered`, `Janky frames` y `95th percentile`. Repite tres veces y usa la mediana. Comprueba que `Total frames rendered` no sea 0 y que la lista tenga los datos previstos: con la lista vacía salen cifras que parecen buenas. `agent-device perf frames --json --serial emulator-5554` da un resumen equivalente.

## Restaurar

```powershell
adb -s emulator-5554 shell settings put system font_scale <valor anotado>
adb -s emulator-5554 shell wm density reset
adb -s emulator-5554 shell cmd uimode night <valor anotado>
agent-device close --serial emulator-5554
```

Usa `wm density reset` solo si al empezar no había `Override density`; si la había, vuelve a poner ese valor.
