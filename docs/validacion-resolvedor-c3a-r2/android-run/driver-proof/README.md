# Prueba del parche del driver compilado (C3A r2)

- Archivo modificado: `vendor/sqlite/platforms/android/src/main/java/org/pgsqlite/SQLitePlugin.java` del workspace
  (`settings.gradle`: `:react-native-sqlite-storage` -> `../vendor/sqlite/platforms/android`). Fuente parcheada
  SHA-256 `196e56b60e731347f39f2f53c978c3bf279842475a6c202e29fcb6d1365d4359` (= atestación); driver instalado sin parche
  `dba0b39cd8cbfe78e400ab138c5e7f473368ffa3b56895da3b9fe5d5a69b59b6` (node_modules no modificado).
- Gradle ejecutó `:react-native-sqlite-storage:compileReleaseJavaWithJavac` (no UP-TO-DATE) en el build del APK.
  Fuente 20:47:51, clase 20:50:35, APK 20:52:03 (2026-11-07, -05:00).
- `SQLitePlugin.javap.txt` / `SQLitePlugin-DBRunner.javap.txt`: clases javac. `dex-*.txt`: dexdump del APK
  `e1f7345802264a6ccf9a1a165b6235dcfdcde2ea7f4b40a43c1b3cc87e88d357`.
- DBRunner (dex 0x002d-0x0040): `getBoolean(options,"smartfinOpenExisting")` y sin asset -> openFlags = 0 (OPEN_READWRITE);
  si no, 0x10000000 (OPEN_READWRITE|CREATE_IF_NECESSARY).
- openDatabase (dex 0x0153-0x0171): con flags existentes, `File.isFile()` falso -> `throw Exception("SmartFin: registered
  database missing; not created")`; flags = 0x10000000 solo sin la opción.
- openDatabase (dex 0x01c9-0x01cf): `SQLiteDatabase.openDatabase(path, null, flags, new SQLitePlugin$1())`
  (manejador de corrupción vacío; nunca el que borra).
