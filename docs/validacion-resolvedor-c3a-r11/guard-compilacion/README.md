# Guard de compilación del driver SQLite: compilaciones reales (C3A r11)

El guard es `android/smartfin-sqlite-driver-guard.gradle`, versión 3. Las pruebas usan Gradle 9.3.1 en Windows, en clones
aislados. No intervinieron dispositivos ni datos personales.

- `run-guard-tests.ps1` es el orquestador versionado. En cada negativa instala una desviación en el `node_modules` del
  clon `C:\sf-guard-20261121`, o activa una opción de Gradle, y lanza una compilación real. Exige:
  - que falle con el mensaje del guard;
  - que no se ejecute ninguna tarea de `:app` ni del driver;
  - que no aparezca ningún APK o AAB nuevo;
  - que Gradle no altere los bytes desviados.

  Después restaura los archivos aprobados en un `finally` y lo comprueba por SHA-256. Las positivas exigen su artefacto
  concreto, escrito después de empezar la compilación. El caso g4 usa un segundo clon instalado con `npm ci --ignore-scripts`.
- `resultados.json` y `summary.json` recogen los 32 casos y todos aprueban:
  - 8 casos positivos sin compilar: la tarea del guard y 7 tareas en seco con el guard en el grafo;
  - 21 negativas bloqueadas, cada una con su motivo;
  - 3 compilaciones reales (`assembleDebug`, `assembleRelease`, `bundleRelease`) que producen `app-debug.apk`,
    `app-release.apk` y `app-release.aab`.
- `variantes-sha256.json` contiene los SHA-256 de las variantes del Java usadas.
  - Origen: `original.java` es el archivo del tarball npm 6.0.1, cuyo sha512 coincide con el `integrity` del lockfile.
  - Las demás variantes se derivaron de ese archivo o del aprobado.

Ejecuciones anteriores, cuyos registros completos están fuera del repositorio, en `C:\sf-cifix-validation-20261121\`:
- **Ronda 1**, guard sin `beforeProject`: compilaciones completas desde cero. En el caso `--ignore-scripts`, la compilación
  falló por el `jcenter()` del driver sin parchear y no por el guard. Por eso se añadió `beforeProject`.
- **Ronda 2**, guard v2.
- **Intento 1 de v3**: el orquestador no copió la variante del primer caso, detectó que la compilación no se bloqueaba y se
  detuvo. Era un defecto del orquestador, no del guard; se corrigió y se repitió.

Límites:
- No hay evidencia en Linux, porque la CI no compila Android.
- No se probaron la sincronización ni la ejecución desde Android Studio.
- Con la versión final, el punto `whenReady` queda cubierto por `beforeProject`; se ejercitó por separado en la ronda 1.

## Procedencia de las referencias fijas del guard

Todas salen del tarball `react-native-sqlite-storage-6.0.1.tgz` (en `package/platforms/android/`), cuyo sha512 es igual al
`integrity` de `package-lock.json`. El tarball se obtiene con `npm pack react-native-sqlite-storage@6.0.1 --prefer-offline`
y se comprueba en memoria.

| Archivo | Del tarball | Transformación | Referencia del guard |
|---|---|---|---|
| `SQLitePlugin.java` | `de5a19e0…` | parche de recuperación (`dba0b39c…`, pin r5 de `driverFidelity.json`) y después el parche de apertura sin creación | `196e56b6…` (= `driverFidelity.json` `patchedSQLitePluginJava`) |
| `CallbackContext.java` | `54e8c110…` | ninguna | igual (= pin r5 de `driverFidelity.json`) |
| `SQLitePluginConverter.java` | `e7cbf7a5…` | ninguna | igual |
| `SQLitePluginPackage.java` | `c05b5587…` | ninguna | igual |
| `AndroidManifest.xml` | `4fc6f66d…` | ninguna | igual |
| `build.gradle` | `6cd86719…` | sustituciones del `postinstall`: `jcenter()` → `mavenCentral()` y AGP `3.1.4` → `8.9.2` | `c7fe9290…` |

Dos personas lo reprodujeron por separado el 2026-11-21 y el 2026-11-22: el autor y `security-privacy-reviewer`.
`driverFidelity.json`, un oráculo existente, no se modificó. La prueba `__tests__/sqliteDriverBuildGuard.test.ts` contrasta
con sus pins `SQLitePlugin.java` y `CallbackContext.java`. Los otros cuatro valores se comprueban contra el driver instalado
y contra este procedimiento.
