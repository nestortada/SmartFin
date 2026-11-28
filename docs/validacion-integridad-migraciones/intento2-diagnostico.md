# Integridad antes de las migraciones r1: diagnóstico del intento 2 (Android API 24)

## Resultado

El intento 2 ejecutó estas campañas con el APK `2f9dc39bbbd21abc9608108565aa402dab7d0922cbcdca1c2989f76a47f308b9` y la
atestación `de27dda775da847f2bf3ada3378ab7a82e777e535b6b7ede55abf68225e31778`:

- **Aprobadas:** `phaseint-healthy`, las cuatro `phaseint-damaged-*` y el par `integrity-hotjournal`.
- **No aprobada:** `phaseint-wal-healthy`, con el error `Journal mode changed`.

Antes de esta ejecución, el emulador se había cerrado desde fuera de la sesión (apagado normal, sin campañas
ejecutadas) y se volvió a arrancar en frío. Evidencia: `android/attempt2/api24/`.

En `phaseint-wal-healthy` pasaron todas las comprobaciones de la corrección:
- la comprobación previa se ejecuta antes de cualquier escritura;
- la migración 4 se aplica una sola vez;
- las tablas financieras son idénticas.

Falló la última aserción, propia del arnés, que exigía que la base siguiera en WAL tras la apertura de producción.

## Diagnóstico

El modo WAL de la base sintética lo fija el arnés: ejecuta `PRAGMA journal_mode=WAL` a través de la conexión de
producción en la misma apertura que siembra los datos (`freshSeeded`). Después cierra la base y lee el estado inicial con
la vista nativa de solo lectura, que confirmó `journal_mode = wal`.

El driver parcheado abre la base con `SQLiteDatabase.openDatabase(path, null, OPEN_READWRITE[|CREATE_IF_NECESSARY],
handler)`, sin `ENABLE_WRITE_AHEAD_LOGGING` (`SQLitePlugin.java`, líneas 389-421 del workspace).

En las fuentes del framework disponibles en el SDK (API 37), `SQLiteConnection.setJournalFromConfiguration` ejecuta
`PRAGMA journal_mode=<modo por defecto de la plataforma>` en toda apertura de lectura y escritura sin WAL explícito. Esto
ocurre dentro de la propia apertura, antes de devolver la conexión (`SQLiteDatabaseConfiguration.resolveJournalMode`).

**Hipótesis:** la propia apertura de Android convierte la base WAL al modo de rollback antes de la primera sentencia de
SmartFin. **No está confirmada en el dispositivo.** El caso falló antes de registrar los modos y el logcat no los muestra.

## Cambio autorizado (intento 3)

La única aserción modificada es `check(journal_mode === 'wal', 'Journal mode changed')` de `runWalHealthy`. La sustituye
una observación del archivo que no abre SQLite: `PhaseC3AControl.fileState`, nuevo, que solo lee la cabecera (bytes
18-19), los archivos `-wal`, `-shm` y `-journal`, la identidad y la generación. Se observa en seis puntos:
1. estado inicial;
2. tras el volcado nativo de solo lectura;
3. tras la apertura de Android, antes de entregar la conexión a SmartFin, con cero sentencias enviadas;
4. tras la comprobación previa;
5. tras la transacción de migraciones;
6. tras cerrar.

Un cambio de modo solo se acepta si cumple todo lo siguiente:
- ocurre entre el estado inicial y el punto «tras la apertura de Android», antes de cualquier sentencia de SmartFin;
- SmartFin no vuelve a cambiar el modo ni envía ningún `journal_mode`;
- los archivos auxiliares son coherentes con el modo;
- la identidad y la generación no cambian;
- los datos financieros, la migración única y el orden de escritura se mantienen.

En cualquier otro caso la campaña falla. Todas las demás aserciones siguen intactas.

Los archivos del intento 2 se conservan sin modificar. El intento 3 tiene workspace (`C:/sf-integrity-r1c-20261122`), APK,
atestación y evidencias (`android/attempt3/`) nuevos.
