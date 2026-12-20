# Validación Android del cierre de la etapa 3.4 (clave de Gemini en el Keystore)

Fase 3, decisión D-G3 = A. El propietario autorizó el cierre el 2026-12-20 y eligió una **campaña solo del Keystore**. Ese mismo día añadió dos cosas: un emulador sintético de API 35 en lugar del teléfono, y dos comprobaciones de almacenamiento con `run-as` (cifrado en reposo y entrada corrupta) en API 24 y en API 35. No incluye las regresiones heredadas de 1a.4B (siguen pendientes para la Fase 5) ni referencia Node: el Keystore no existe en Node. El oráculo son los valores esperados del arnés.

## Qué ejecuta el APK

APK sintético `com.smartfin.snapshot5b2.tests`, compilado en release desde el checkout limpio. Usa el `SmartFinSecretsModule` real (AES-GCM, Android Keystore) a través del puente real `src/native/geminiApiKey.ts`, y además el módulo nativo directamente para lo que el puente oculta (la validación nativa y las respuestas `null`). Las claves son sintéticas.

| Campaña | Casos |
|---|---|
| `keystore-main` (paquete limpio, `pm clear`) | módulo registrado; estado vacío; rechazos del puente (vacía, solo espacios, espacio interior, salto de línea, 257 caracteres); rechazos nativos `INVALID_KEY` (vacía, espacio, tabulador, salto de línea, NBSP, 257) sin repetir el valor; guardar con espacios alrededor y leer recortada; sobrescribir; 256 caracteres; quitar dos veces; guardar después de quitar; dejar una clave para el reinicio |
| `keystore-restart` (`PreserveData`, después de force-stop) | la clave se lee en un proceso nuevo; quitarla deja el estado vacío |

Cada comprobación de estado mira tres cosas: `hasGeminiApiKey`, la lectura por el puente y la lectura nativa cruda.

### Comprobaciones de almacenamiento (APK depurable)

`run-as` solo funciona con un APK depurable. Se compiló un segundo APK sintético con el mismo código: el `buildType` de release más `debuggable true`, y `StorageHarness.jsx` como arnés. Es más parecido a producción que la variante de depuración, porque usa el mismo bundle Hermes y la misma configuración de release. El runner solo admite este APK en las dos campañas de almacenamiento, y solo admite el APK de release en las otras dos.

| Campaña | Qué hace el arnés | Qué comprueba el host con `run-as` en `shared_prefs/smartfin_secrets.xml` |
|---|---|---|
| `keystore-at-rest` (paquete limpio) | guarda `synthetic34AtRestKey33333` y la vuelve a leer | la clave no aparece en claro ni en Base64 (estándar y URL, en las tres alineaciones de byte) y la entrada tiene la forma `iv:cifrado` con IV de 12 bytes y 25 + 16 bytes de cifrado (texto más etiqueta GCM) |
| `keystore-corrupt` (`PreserveData`) | en un proceso nuevo, después de la corrupción: `hasGeminiApiKey()` primero, que debe dar `false`; luego el puente da `undefined` y el módulo nativo `null` | antes de lanzar, con el proceso detenido, sustituye el valor por basura bien formada (`AAAAAAAAAAAAAAAA:` + 32 bytes `0x5A`), que pasa el formato y falla en la etiqueta GCM; después comprueba que la entrada ya no está en el archivo |

`storage-check.json` y `corruption.json` guardan solo booleanos, tamaños y hashes del archivo; nunca guardan su contenido. Control negativo, ejecutado en el host: la misma búsqueda detecta la clave en claro y en Base64 con prefijos de 0 a 3 bytes, y no la encuentra en el valor corrupto.

## Scripts

`scripts/phase3_4/`:
- `prepare-android.cjs`: workspace `C:/sf-3-4-20261220-a2` con solo los archivos versionados (nunca `.env`, builds ni bases). Cada adaptación tiene un ancla que aparece una sola vez: `applicationId` sintético, deep link `smartfin34://campaign/<nombre>`, `index.js` con el arnés en lugar de la app, y `watchFolders` de Metro para el `node_modules` enlazado. La atestación se embebe en el APK.
- `apk-identity.cjs`: fija el hash del APK y de la atestación y comprueba que el APK embebe esa atestación. Comprueba que no hay clave compilada: los nombres de campo de `BuildConfig`, que no aparezcan `GEMINI_API_KEY` ni `RNCConfig` en el dex y los recursos descomprimidos, que no aparezca `react-native-config` en el bundle y que ninguna entrada tenga un valor con forma de clave real (`AIza…`).
- `run-android.ps1`: solo los destinos autorizados: `emulator-5554` con el AVD `SmartFin_Guard_Synthetic_API24` o `SmartFin_Integrity_Synthetic_API35` según `-Api`, y el teléfono. Comprueba el AVD o el modelo y el pin del APK y de la atestación. La evidencia va a una ruta exacta y nueva. Usa un mutex por dispositivo y exige que los metadatos de `com.smartfin` no cambien. El resultado llega en una línea `SMARTFIN34_RESULT` del logcat, sin claves. El logcat completo del dispositivo se analiza en el host buscando las claves sintéticas y la forma `AIza…`, y **no se guarda** (el teléfono es personal y el repositorio es público); solo se conservan las líneas del proceso de prueba.
- `check-results.cjs`: lee solo la evidencia. Exige los casos exactos, todos aprobados, `com.smartfin` sin cambios, el mismo APK, el análisis del logcat a cero y un logcat guardado de un único proceso.

## Ejecución

| Paso | Resultado |
|---|---|
| Intento 1 (`C:/sf-3-4-20261220`) | Falló en `createBundleReleaseJsAndAssets` porque Metro no resolvía el `node_modules` enlazado. No se generó APK. El workspace se conserva y no se reutiliza. |
| Intento 2: compilación | `BUILD SUCCESSFUL`. APK `08be701d4d329a76abe913a4c9d377fdf063539108ef6873645faafcb999224c`, commit `09dcf71b` |
| `BuildConfig` | `DEBUG, APPLICATION_ID, BUILD_TYPE, VERSION_CODE, VERSION_NAME, IS_EDGE_TO_EDGE_ENABLED, IS_HERMES_ENABLED, IS_NEW_ARCHITECTURE_ENABLED`: ningún `GEMINI*`; sin marcas de clave compilada |
| API 24 (`emulator-5554`, `SmartFin_Guard_Synthetic_API24`) | `keystore-main` 10/10 y `keystore-restart` 2/2; ninguna clave en el logcat completo (223 líneas analizadas en `keystore-main`); `com.smartfin` sin cambios |
| APK depurable | `3c105ecc49b79fbf24d43ebb6822b9444dc7aa869d29d47ebfc5aa792f50723a`, commit `eefd594a`; `BuildConfig` igual, sin marcas de clave compilada |
| API 24: almacenamiento | `keystore-at-rest` 1/1 (sin clave en claro ni en Base64; IV 12 bytes; cifrado 41 bytes); `keystore-corrupt` 1/1 (`has` = `false`; entrada borrada del archivo) |
| API 35 (`emulator-5554`, `SmartFin_Integrity_Synthetic_API35`, `google_apis` x86_64, sin Play Store) | `keystore-main` 10/10, `keystore-restart` 2/2, `keystore-at-rest` 1/1 y `keystore-corrupt` 1/1, con los mismos resultados de almacenamiento; ningún APK compilado de nuevo |
| Logcat (8 ejecuciones) | se analizaron entre 189 y 376 líneas del dispositivo por ejecución: 0 claves sintéticas y 0 valores con forma `AIza…`; solo se guardan las líneas del proceso de prueba |
| `check-results.cjs 24 35` | 8/8 ejecuciones aceptadas |
| Teléfono `AXCC6R3919012932` | No se usó (decisión del propietario) |

```powershell
node scripts/phase3_4/prepare-android.cjs
cd C:/sf-3-4-20261220-a2/android; ./gradlew.bat --offline --no-daemon --max-workers=2 assembleRelease '-PreactNativeArchitectures=arm64-v8a,x86_64'
node scripts/phase3_4/apk-identity.cjs
./scripts/phase3_4/run-android.ps1 -Serial emulator-5554 -Campaign keystore-main -Output docs/validacion-fase3-4/android/api24/keystore-main
./scripts/phase3_4/run-android.ps1 -Serial emulator-5554 -Campaign keystore-restart -Output docs/validacion-fase3-4/android/api24/keystore-restart -PreserveData
node scripts/phase3_4/prepare-android.cjs debuggable
cd C:/sf-3-4-20261220-dbg/android; ./gradlew.bat --offline --no-daemon --max-workers=2 assembleRelease '-PreactNativeArchitectures=arm64-v8a,x86_64'
node scripts/phase3_4/apk-identity.cjs debuggable
./scripts/phase3_4/run-android.ps1 -Serial emulator-5554 -Api 24 -Campaign keystore-at-rest -Output docs/validacion-fase3-4/android/api24/keystore-at-rest
./scripts/phase3_4/run-android.ps1 -Serial emulator-5554 -Api 24 -Campaign keystore-corrupt -Output docs/validacion-fase3-4/android/api24/keystore-corrupt -PreserveData
# Con el AVD SmartFin_Integrity_Synthetic_API35 en emulator-5554: las cuatro campañas con -Api 35 y salida api35/<campaña>
node scripts/phase3_4/check-results.cjs 24 35
```

## Lo que esta campaña no demuestra

- Que la clave AES esté en hardware (TEE/StrongBox): en los emuladores el Keystore es de software. El cifrado en reposo se demuestra sobre el archivo de preferencias, no sobre dónde vive la clave AES.
- Que «guardar después de quitar» regenere el alias: el alias del Keystore no se puede listar sin código de prueba. Se demuestra la ida y vuelta, no la regeneración.
- Qué excepción concreta borra la entrada corrupta: la basura está construida para llegar a la etiqueta GCM (`AEADBadTagException`), pero el módulo no registra el tipo, así que solo se observa el efecto (sin clave y entrada borrada).
- Los otros caminos que el módulo trata como irrecuperables (Base64 inválido o sin `:`, alias borrado, IV de longitud incorrecta) y el borrado condicionado frente a un guardado simultáneo: solo se probó el camino AEAD; el resto lo cubre la revisión de código.
- Otros archivos del sandbox de la app: solo se inspeccionó `smartfin_secrets.xml`; que la clave no se escriba en otro sitio lo respalda el código (solo el controlador la lee y no se guarda en estado ni en SQLite).
- El APK depurable lleva `debuggable true`; el código del módulo y del puente es el mismo (hashes fijados en las dos atestaciones).
- La interfaz (campo de Ajustes, teclados y autocompletado, TalkBack, que se vuelva a pedir el consentimiento tras actualizar): el APK sintético no tiene pantallas. Queda para la prueba manual de la 3.6.
- Las regresiones heredadas de 1a.4B.
