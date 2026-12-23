# Comandos de validación visual

Escritos para PowerShell, con `agent-device` 0.21.31 (formas tomadas de su ayuda local el 2026-12-23) y `adb`. **No se han ejecutado en un emulador**: confírmalos en la primera ronda y corrige aquí lo que falle. Para navegar, sigue la skill `agent-device`.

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

Anota la escala de letra, la densidad y el modo nocturno: son los valores que se restauran al final. SmartFin guarda su propio tema en Ajustes; cambia también ese ajuste si la app no sigue al sistema.

## Capturas

```powershell
agent-device settings appearance light --serial emulator-5554
agent-device screenshot artifacts/design/<fecha>-inicio/inicio-claro-normal.png --serial emulator-5554
agent-device settings appearance dark --serial emulator-5554
agent-device screenshot artifacts/design/<fecha>-inicio/inicio-oscuro-normal.png --serial emulator-5554
agent-device diff screenshot --baseline <antes.png> <despues.png> --out <diff.png>
```

## Letra y pantalla al máximo

```powershell
adb -s emulator-5554 shell settings put system font_scale 2.0
adb -s emulator-5554 shell wm density <densidad mayor que la anotada>
```

En API 24 la escala máxima de los ajustes del sistema es 1,3; desde API 34 llega a 2,0. Anota la que usaste.

## Accesibilidad

```powershell
agent-device snapshot -i --serial emulator-5554
```

Lista los controles con rol y etiqueta. La orden `audit` no existe en la 0.21.31. TalkBack se activa y se recorre a mano.

## Frames

```powershell
adb -s emulator-5554 shell dumpsys gfxinfo com.smartfin.prueba reset
# recorrido de scroll fijo, el mismo que en la línea base
adb -s emulator-5554 shell dumpsys gfxinfo com.smartfin.prueba
```

Anota `Total frames rendered`, `Janky frames` y `95th percentile`. Repite tres veces y usa la mediana. `agent-device perf frames --json --serial emulator-5554` da un resumen equivalente.

## Restaurar

```powershell
adb -s emulator-5554 shell settings put system font_scale <valor anotado>
adb -s emulator-5554 shell wm density reset
adb -s emulator-5554 shell cmd uimode night <valor anotado>
agent-device close --serial emulator-5554
```

Usa `wm density reset` solo si al empezar no había `Override density`; si la había, vuelve a poner ese valor.
