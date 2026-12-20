# Validación Android del cierre de la etapa 3.4 (clave de Gemini en el Keystore)

Fase 3, decisión D-G3 = A. El propietario autorizó el cierre el 2026-12-20 y eligió una **campaña solo del Keystore**. No incluye las regresiones heredadas de 1a.4B (siguen pendientes para la Fase 5) ni referencia Node: el Keystore no existe en Node. El oráculo son los valores esperados del arnés.

## Qué ejecuta el APK

APK sintético `com.smartfin.snapshot5b2.tests`, compilado en release desde el checkout limpio. Usa el `SmartFinSecretsModule` real (AES-GCM, Android Keystore) a través del puente real `src/native/geminiApiKey.ts`, y además el módulo nativo directamente para lo que el puente oculta (la validación nativa y las respuestas `null`). Las claves son sintéticas.

| Campaña | Casos |
|---|---|
| `keystore-main` (paquete limpio, `pm clear`) | módulo registrado; estado vacío; rechazos del puente (vacía, solo espacios, espacio interior, salto de línea, 257 caracteres); rechazos nativos `INVALID_KEY` (vacía, espacio, tabulador, salto de línea, NBSP, 257) sin repetir el valor; guardar con espacios alrededor y leer recortada; sobrescribir; 256 caracteres; quitar dos veces; guardar después de quitar; dejar una clave para el reinicio |
| `keystore-restart` (`PreserveData`, después de force-stop) | la clave se lee en un proceso nuevo; quitarla deja el estado vacío |

Cada comprobación de estado mira tres cosas: `hasGeminiApiKey`, la lectura por el puente y la lectura nativa cruda.

## Scripts

`scripts/phase3_4/`:
- `prepare-android.cjs`: workspace `C:/sf-3-4-20261220-a2` con solo los archivos versionados (nunca `.env`, builds ni bases). Cada adaptación tiene un ancla que aparece una sola vez: `applicationId` sintético, deep link `smartfin34://campaign/<nombre>`, `index.js` con el arnés en lugar de la app, y `watchFolders` de Metro para el `node_modules` enlazado. La atestación se embebe en el APK.
- `apk-identity.cjs`: fija el hash del APK y de la atestación y comprueba que el APK embebe esa atestación. Comprueba que no hay clave compilada: los nombres de campo de `BuildConfig`, que no aparezcan `GEMINI_API_KEY` ni `RNCConfig` en el dex y los recursos descomprimidos, que no aparezca `react-native-config` en el bundle y que ninguna entrada tenga un valor con forma de clave real (`AIza…`).
- `run-android.ps1`: solo los dos destinos autorizados. Comprueba el AVD o el modelo y el pin del APK y de la atestación. La evidencia va a una ruta exacta y nueva. Usa un mutex por dispositivo y exige que los metadatos de `com.smartfin` no cambien. El resultado llega en una línea `SMARTFIN34_RESULT` del logcat, sin claves. El logcat completo del dispositivo se analiza en el host buscando las claves sintéticas y la forma `AIza…`, y **no se guarda** (el teléfono es personal y el repositorio es público); solo se conservan las líneas del proceso de prueba.
- `check-results.cjs`: lee solo la evidencia. Exige los casos exactos, todos aprobados, `com.smartfin` sin cambios, el mismo APK, el análisis del logcat a cero y un logcat guardado de un único proceso.

## Ejecución

| Paso | Resultado |
|---|---|
| Intento 1 (`C:/sf-3-4-20261220`) | Falló en `createBundleReleaseJsAndAssets` porque Metro no resolvía el `node_modules` enlazado. No se generó APK. El workspace se conserva y no se reutiliza. |
| Intento 2: compilación | `BUILD SUCCESSFUL`. APK `08be701d4d329a76abe913a4c9d377fdf063539108ef6873645faafcb999224c`, commit `09dcf71b` |
| `BuildConfig` | `DEBUG, APPLICATION_ID, BUILD_TYPE, VERSION_CODE, VERSION_NAME, IS_EDGE_TO_EDGE_ENABLED, IS_HERMES_ENABLED, IS_NEW_ARCHITECTURE_ENABLED`: ningún `GEMINI*`; sin marcas de clave compilada |
| API 24 (`emulator-5554`, `SmartFin_Guard_Synthetic_API24`) | `keystore-main` 10/10 y `keystore-restart` 2/2; ninguna clave en el logcat completo (223 líneas analizadas en `keystore-main`); `com.smartfin` sin cambios |
| API 35 (`AXCC6R3919012932`) | Pendiente: el teléfono no estaba conectado |

```powershell
node scripts/phase3_4/prepare-android.cjs
cd C:/sf-3-4-20261220-a2/android; ./gradlew.bat --offline --no-daemon --max-workers=2 assembleRelease '-PreactNativeArchitectures=arm64-v8a,x86_64'
node scripts/phase3_4/apk-identity.cjs
./scripts/phase3_4/run-android.ps1 -Serial emulator-5554 -Campaign keystore-main -Output docs/validacion-fase3-4/android/api24/keystore-main
./scripts/phase3_4/run-android.ps1 -Serial emulator-5554 -Campaign keystore-restart -Output docs/validacion-fase3-4/android/api24/keystore-restart -PreserveData
node scripts/phase3_4/check-results.cjs 24
```

## Lo que esta campaña no demuestra

- Que el valor esté cifrado en reposo, ni que «guardar después de quitar» regenere el alias. Sin `run-as` (APK de release) ni ganchos de prueba en el código de producción no se puede observar. Lo cubre la revisión de código de `SmartFinSecretsModule.kt`.
- La recuperación de una entrada corrupta (se borra y se trata como «sin clave»): por decisión del propietario no se inyecta.
- La interfaz (campo de Ajustes, teclados y autocompletado, TalkBack, que se vuelva a pedir el consentimiento tras actualizar): el APK sintético no tiene pantallas. Queda para la prueba manual de la 3.6.
- Las regresiones heredadas de 1a.4B.
