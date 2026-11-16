# C3A r10 — corrección del fixture sintético (android_metadata)

Estado: **C3A r10: VALIDACIÓN AUTOMÁTICA COMPLETADA EN API 24 Y API 35** (61/61 + 61/61; cierre formal en §11). La restauración real de respaldos **no** está validada y permanece deshabilitada. Preparación y ejecución: 2026-11-15. Sin commit, push ni merge. Pendientes: reinicio manual (`phasec3a-reboot-verify`), incidencia de Jest (`transactionsScreen`) y riesgos C3B.

## Estado inicial

- Worktree `claude/musing-nobel-e1fca2`, HEAD `2d3495c` al empezar (con un merge de `main` en curso que no inició esta sesión; durante el trabajo quedó confirmado por el usuario como `2c1e17d`, 12:54). Trabajo r9 sin commit. Stash `f49570ef` intacto.
- C3A r8: API 24 61/61; API 35 detenida en `phasec3a-js-adopt-verify` por cambio de bytes con las 43 tablas idénticas. C3A r9 (diagnóstico, API 35): causa física localizada (ver §1).

## 1. Causa

r9 (API 35) mostró que la primera escritura física ocurre dentro de `SQLiteDatabase.openDatabase` de la adopción nativa del receptor: `android_metadata` pasaba de 0 filas al locale del proceso (16 bytes, páginas 1 y 3). El vacío lo producía el fixture: `buildLegacyInstallation` → `runPhase1A4BIdempotency` → `seed` → `resetSyntheticData` (`scripts/phase6b/probes.ts:66-73`), que ejecuta `DELETE FROM` sobre todas las tablas no `sqlite_%` salvo cuatro, incluida `android_metadata`.

## 2. Consumidores de `resetSyntheticData`

`scripts/phase6b/probes.ts` (9 llamadas), `phase6b1/probes.ts` (11), `phase6b3/probes.ts`, `phase6b3/androidHarness.js` (vía copia), `phase1a2/probes.ts`, `phase1a3a/probes.ts`, `phase1a3b/probes.ts`, `phase1a4a/probes.ts`, `phase1a4a/phase1a3bProbes.ts`, `phase1a4b/probes.ts` (siembra usada por el constructor C3A), `phase1a4b/phase1a3bProbes.ts`, `phase1a4b/r2/editAmountDiagnostic.ts`, `__tests__/phase6b3HarnessRollbackOracle.test.ts`. `phase6b2` tiene su propia copia. El análisis 1a.4B r2 (`scripts/phase1a4b/r2/analyze-r2.cjs`) y las pruebas `phase1a4bSqliteErrorClassification*` cuentan las sentencias de esa limpieza en las trazas Android, incluido el `DELETE FROM "android_metadata"`.

## 3. Alcance

No se modifica `resetSyntheticData`: cambiaría las trazas comparadas por 1a.4B y a una docena de consumidores. La corrección se localiza en `scripts/c3a/phaseC3ALegacyR4.ts`: mientras el constructor ejecuta la historia, un trigger `TEMP` de la propia conexión (`BEFORE DELETE ON android_metadata … RAISE(IGNORE)`) anula los borrados de esa tabla; se elimina antes de cerrar y nunca se escribe en el archivo. No inserta filas, no fija locale, no crea la tabla (sin `android_metadata`, como en Node, el constructor se comporta igual que en r8). La etapa A lee las filas antes y después y falla (`android_metadata changed/dropped/appeared during the synthetic legacy build`) antes del marcador de etapa si difieren. Registro (dentro de `summary.androidMetadata`, ya guardado por el arnés r8): existencia, filas antes y después, locale, `preserved`, locale del proceso (`I18nManager`, `Intl`). Identidad física, sidecars, SHA de la base cerrada, conexión y huella financiera los sigue registrando el arnés r8 sin cambios.

Diff exacto: `docs/validacion-resolvedor-c3a-r10/diff/phaseC3ALegacyR4-r8-to-r10.diff` (55 inserciones, 1 línea cambiada: el `return`).

## 4. Pruebas (`__tests__/phaseC3AFixtureR10.test.ts`, Node + SQLite real; framework Android simulado en la prueba)

25/25. Cubren los 18 puntos pedidos: conservación con locale (es_CO, en_US, de_DE, pt_BR, ar_EG, zh_CN), ausencia legítima, fixture que pierde la fila (falla la etapa A), limpieza financiera e historia idénticas con y sin la tabla, esquema/`sqlite_sequence`/`user_version` iguales y sin trigger en el archivo, adopción JS y nativa con bytes reales, el estado artificial de r9 rechazado (`The early native opener changed the database bytes`), cambio real de locale entre etapas (rechazado y distinguible), diferencia financiera, identidad distinta, WAL pendiente, base corrupta, mismo proceso, evidencias faltantes, contrato global de `resetSyntheticData` intacto y fuentes de `phase6b/probes.ts` y `phase1a4b/probes.ts` iguales a r8, y el verificador del host r10.

## 5. Resultados de verificación (solo Node; árbol LF `C:/sf-c3a-r10-src`, sin Gradle en paralelo)

Validado en Node. **Nada validado en Android** en r10: el APK está compilado y atestado, no instalado.

- TypeScript: sin errores. ESLint (`npm run lint`): 0 errores, 5 avisos preexistentes.
- Reproducciones: 29/29.
- Jest completo: **no aprobado** — 1 fallo: `transactionsScreen` (timeout de 5 s ya conocido); 111 suites aprobadas, 7 omitidas; 1860 pruebas aprobadas. Aislada: 3/3 aprobada (`node/jest-intermittent-reruns.txt`). Todas las suites C3A, D-1…D-5, C1/C2, adopción/WAL y 1a.4B aprobadas en la ejecución completa.
- `git diff --check`: limpio.

## 6. Integridad

- Árbol `C:/sf-c3a-r10-src` = copia de `C:/sf-c3a-r8-src` (`fc0c114`); `diff -r` contra r8: solo `phaseC3ALegacyR4.ts` y la prueba r10 (más las herramientas r10 copiadas después).
- 391 fuentes de producción idénticas a r8; árbol de producción `f751e1d9…` igual; arnés `43adb260…`, sonda `550b8698…` (sin instrumentación r9), reglas de adopción y runtime del driver idénticos a r8.
- Driver: tabla de fidelidad, `SQLitePlugin.java` parcheado y registro `driverFidelity` iguales. Publicación de respaldos desactivada; minificación desactivada.
- Inventario r10: cambios solo en el constructor; producción, guards, oráculos, migraciones y evidencias sin cambios.

## 7. Artefacto

| | |
|---|---|
| Workspace | `C:/sf-c3a-r10-20261115` (difiere de r8 solo en `phaseC3ALegacyR4.ts`) |
| Atestación | `1ac8aa5fee754f2b85f7cea990b9fad1cb3bf454a35ebf45a71a7fdec4c365fe` (embebida idéntica) |
| APK | `0fb1b925e9605b4a530769ffaf3e31b4a66046551975dca2e31f3b9f9f0ab32a`, 33.956.804 bytes, `com.smartfin.snapshot5b2.tests`, release, no depurable, minSdk 24 |
| Entradas distintas de r8 | bundle, atestación, `resources.arsc`, `libappmodules.so` y `libreact_codegen_safeareacontext.so` (arm64, x86_64). `classes.dex` idéntico a r8 |
| Deriva post-compilación | ninguna |

## 8. Runners preparados (no ejecutados)

Desde `C:\sf-c3a-r10-src`: `run-all-c3a-r10.ps1 -Serial emulator-5554 -Api 24` (29 C3A + puerta de cobertura + 32 regresiones; 568 casos, 356 puntos de fallo, comparación Node–Android) y, solo tras aprobar API 24, `-Serial AXCC6R3919012932 -Api 35`. Los pares de adopción se juzgan con `verify-twostage-r10.cjs` (veredicto r8 sin cambios + registro `android_metadata` de la etapa A). `phasec3a-reboot-verify` sigue manual y pendiente.

## 9. Riesgos y decisiones pendientes

Al preparar r10 quedaba pendiente autorizar la validación Android; se autorizó y ejecutó el mismo día (§10). Decisiones pendientes ahora: autorización separada para el reinicio manual del HONOR (`phasec3a-reboot-verify`), la incidencia de Jest y el paso a C3B; no se avanza a C3B.

Un cambio real del locale del dispositivo entre etapas seguiría reescribiendo `android_metadata` (también en instalaciones reales); la prueba lo rechaza y lo reporta como circunstancia distinta. La corrección solo se ha demostrado en Node con el framework simulado; falta la evidencia Android. Riesgos C3B abiertos: identidad persistente, reutilización de inodos, sustitución en sitio, D-3, L-3, L-4, T1.

## 10. Validación Android (ejecución autorizada única, 2026-11-15)

Evidencia: `docs/validacion-resolvedor-c3a-r10/android/api24` y `api35`, coberturas `api24[-c3a]-coverage.json` y `api35[-c3a]-coverage.json`, consolas en `android-run/`, preflight en `authorization/preflight-android.txt`. Mismo APK `0fb1b925…` y atestación `1ac8aa5f…` en ambos destinos; 793 fuentes atestadas sin diferencias antes de instalar. El AVD se arrancó en frío (`-no-boot-anim -no-snapshot`); el HONOR no se reinició (uptime continuo).

| | API 24 (`emulator-5554`) | API 35 (`AXCC6R3919012932`) |
|---|---|---|
| Campañas C3A | 29/29 | 29/29 |
| Casos Kotlin (puerta de cobertura) | 113 esperados, aprobados | 113 esperados, aprobados |
| Veredictos entre procesos | adopt, adopt-wal, same-process aprobados | adopt, adopt-wal, same-process aprobados |
| Escenario de adopción | `js` / `js` | `native-early` / `native-early` (receptor, `BOOT_COMPLETED`) |
| Regresiones financieras | 32/32 | 32/32 |
| Casos / puntos de fallo | 568/568 · 356/356 | 568/568 · 356/356 |
| Campos comparados Node–Android | 48.699, 0 diferencias | 48.699, 0 diferencias |
| `android_metadata` etapa A (antes = después) | `en_US` (proceso `en_US`) | `es_CO` (proceso `es_CO`) |

API 35, `phasec3a-js-adopt-verify`: etapa A PID 5415 / nonce `e80c640b`; etapa B PID 5714 / nonce `efa1cef6`. Adopción por el receptor `BOOT_COMPLETED` (inicio 870015, registro 870068, fin 870106 ms), generación `bddf9c72…`, identidad `65050:254011` igual. SHA de la base: etapa A, comprobación JS y tras el cierre JS **idénticos** (`b963f800…`): la apertura nativa ya no reescribe `android_metadata`. 43 tablas; huella financiera canónica `a5044061…` igual en ambas etapas. Par WAL: los bytes cambian por la consolidación del WAL (contrato del escenario), filas WAL presentes, huella `41fb0e5a…` igual.

Paquete personal `com.smartfin`: metadatos idénticos antes y después en cada campaña (`production-package-unchanged.json`); no se accedió a sus datos. Evidencias r1–r9 sin cambios.

## 11. Cierre formal de la validación automática (2026-11-15)

**C3A r10: VALIDACIÓN AUTOMÁTICA COMPLETADA EN API 24 Y API 35.**

Verificación del cierre, recalculada desde los `result.json` de cada campaña y los veredictos del host (no solo desde el manifiesto), con `check-coverage-c3a-r10.cjs` reejecutado sobre la evidencia sin escribir nada:

| Por dispositivo | API 24 | API 35 |
|---|---|---|
| Campañas C3A con todos sus registros aprobados | 29/29 | 29/29 |
| Casos Kotlin (7 matrices: 65+4+6+14+9+2+13, contados en la evidencia) | 113/113 | 113/113 |
| Veredictos entre procesos del host | 3/3 | 3/3 |
| Adopción | `js` (ambos pares) | `native-early` (receptor `BOOT_COMPLETED`, ambos pares) |
| Regresiones financieras | 32/32 | 32/32 |
| Casos financieros / puntos de fallo | 568/568 · 356/356 | 568/568 · 356/356 |
| Campos comparados Node–Android / diferencias | 48.699 / 0 | 48.699 / 0 |

`phasec3a-driver-open-existing` y `phasec3a-driver-open-corrupt` aprobadas en ambos dispositivos (D-5); D-1, D-2 y D-4 forman parte de las 29 campañas C3A aprobadas.

Referencia congelada (verificada sin modificar): APK `0fb1b925e9605b4a530769ffaf3e31b4a66046551975dca2e31f3b9f9f0ab32a` (33.956.804 bytes), atestación `1ac8aa5fee754f2b85f7cea990b9fad1cb3bf454a35ebf45a71a7fdec4c365fe`, paquete `com.smartfin.snapshot5b2.tests`; deriva 0 en workspace, fuentes de producción, fuentes del arnés y herramientas; inventario 2094/2094. Evidencias r1–r9 sin cambios.

### Garantías verificadas automáticamente (API 24 y API 35)

Resolución, confirmación y verificación de la base registrada; rechazos de instalaciones inválidas, ajenas, vacías, corruptas, perdidas o con journal pendiente; clasificación de fallos de apertura del driver (D-5); aperturas de generaciones obsoletas rechazadas; abridores nativos (receptor, WorkManager) bajo el permiso del coordinador; captura; interrupción y reanudación de la inicialización; reinicio de proceso; adopción de una instalación heredada en dos procesos reales, normal y con WAL, por JS (API 24) y por el abridor nativo anticipado (API 35) con igualdad física estricta en la base cerrada; `android_metadata` conservada por el fixture; 43 tablas y huella financiera canónica idénticas; equivalencia Node–Android de las 32 regresiones financieras.

### Pendiente de prueba manual

`phasec3a-reboot-verify` (reinicio real del sistema operativo): no ejecutada. Plan separado: `docs/validacion-resolvedor-c3a-r10/plan-reinicio-manual.md`.

### Problemas conocidos del entorno de pruebas

Jest completo no aprobado: `transactionsScreen` falla de forma intermitente por el timeout de 5 s (r10: 1 fallo, 111 suites aprobadas, 1860 pruebas aprobadas; aislada 3/3). No se modificó el timeout ni se omitió la suite. Recomendación: diagnóstico independiente, fuera de C3A.

### Riesgos arquitectónicos pendientes de C3B

Identidad persistente del dataset; reutilización de inodos; sustitución de una base válida en sitio; D-3; L-3 y L-4; divergencia T1. La restauración real de respaldos no está validada y permanece deshabilitada (`BACKUP_PUBLICATION_UI_ENABLED = false`).

La validación automática C3A está cerrada. La restauración real permanece deshabilitada y C3B requiere autorización independiente.

## 12. Prueba manual de reinicio real — API 24 (emulador), intento único (2026-11-15)

Evidencia: `docs/validacion-resolvedor-c3a-r10/android/reboot-api24-attempt1/` (etapas, `reboot/before.json`, `reboot/after.json`, `reboot/boot-logcat-synthetic.txt`, `verdict.json`); runner, diff, hashes y preflight en `docs/validacion-resolvedor-c3a-r10/reboot-authorization/`. Plan: `docs/validacion-resolvedor-c3a-r10/plan-reinicio-manual.md`.

- Runner derivado `run-android-c3a-r10-reboot.ps1` (5 líneas distintas de `run-android-c3a-r10.ps1`, que sigue en `d564454a…`): serial fijo `emulator-5554`, solo `phasec3a-restart-stage` y `phasec3a-reboot-verify`, evidencia en `reboot-api24-attempt1`. Orquestador `run-c3a-reboot-r10.ps1` y veredicto del host `verify-reboot-r10.cjs` nuevos; arnés, aserciones, APK (`0fb1b925…`) y atestación (`1ac8aa5f…`) sin cambios.
- Etapa A (`phasec3a-restart-stage`, paquete limpio, mantenido vivo): aprobada; PID 15162, nonce `8e4625b9…`, boot_count 16; generación `624db927…`, identidad `64512:115436`; base cerrada por el arnés antes de guardar la instantánea.
- Reinicio real (un único `adb -s emulator-5554 reboot`, sin wipe ni instantánea, sin reiniciar el servidor ADB): boot_id `c0740d48…` → `e77c4de1…`, boot_count 16 → 17, uptime 3177 s → 16,5 s; paquete sintético presente tras el arranque.
- Etapa B (`phasec3a-reboot-verify`, `-PreserveData -NoForceStop`): aprobada (3/3 registros); PID 2724, nonce `e7d47f20…`, boot_count 17. El arnés comprobó en el dispositivo metadatos del resolvedor idénticos, misma generación, misma identidad física y volcado financiero de las 43 tablas idéntico a la instantánea de la etapa A. Veredicto del host: aprobado (nuevo proceso, arranque posterior, misma generación e identidad, evidencia de la etapa A sin cambios, paquete personal sin cambios).
- Receptores y WorkManager: no se observó ninguna apertura nativa tras el arranque antes de la etapa B (sin proceso sintético al completar el arranque; los eventos del proceso de la etapa B empiezan con el propietario JS, sin permiso de participante nativo). No se afirma que el receptor se ejecutara.
- Limitaciones: la comparación de las filas financieras la hace el arnés en el dispositivo contra su instantánea privada (las campañas de reinicio no exportan el volcado al host); el estado de WAL/journal no es observable desde el host (paquete no depurable) y la etapa A cierra la base antes del reinicio. Evidencias previas de r10 (870 archivos) y r1–r9 sin cambios. El HONOR no se reinició.

**Prueba de reinicio real validada en el emulador API 24.** No se extrapola al HONOR (API 35), que requiere autorización separada.

## 13. Reinicio real en el HONOR (API 35) — preparación (2026-11-15)

**Preparado, no ejecutado.** Procedimiento: `docs/validacion-resolvedor-c3a-r10/procedimiento-reinicio-api35.md`; herramientas, diffs completos, hashes y derivador en `docs/validacion-resolvedor-c3a-r10/reboot-api35-authorization/`. Tres herramientas derivadas por sustitución exacta de las de API 24 (serial fijo `AXCC6R3919012932`, API 35 y `CRT-NX3`, carpeta `android/reboot-api35-attempt1` libre, interruptores `-OwnerReady` y `-RebootAuthorized` obligatorios antes de cualquier llamada a ADB, espera del desbloqueo manual porque el receptor no es `directBootAware`, observación del arranque limitada al uid sintético y al paquete sintético, veredicto del host con observación del receptor y del coordinador). Comprobaciones estáticas: análisis sintáctico de PowerShell y Node sin errores; el veredicto API 35 aprobó o rechazó correctamente 7 escenarios fabricados (receptor ausente, receptor en el mismo proceso con permiso, receptor en otro proceso, conexión sin permiso, otro dispositivo, sin desbloqueo, sin reinicio real). Comprobaciones pasivas del HONOR: API 35, `CRT-NX3`, `boot_id` legible, `boot_count` 19, estado `RUNNING_UNLOCKED` observable, `logcat -v uid` soportado. No se instaló ni ejecutó nada y el HONOR no se reinició.

## 14. Reinicio real del HONOR (API 35) — intento único: **NO APROBADO** (2026-11-15)

Evidencia: `docs/validacion-resolvedor-c3a-r10/android/reboot-api35-attempt1/` (etapas, `reboot/before.json`, `reboot/after.json`, `reboot/observation.json`, `verdict.json`); confirmación presencial y consola en `reboot-api35-authorization/` (`owner-confirmation.txt`, `run-console.txt`).

- Confirmación presencial del propietario obtenida inmediatamente antes (las seis condiciones, y que cubría el reinicio automático tras la etapa A).
- Etapa A aprobada (3/3): PID 29102, nonce `94a38b0f…`, boot_count 19; generación `1abc1a27…`, identidad `65050:171545`.
- Reinicio real demostrado: boot_id `b9b3f7b9…` → `ed66ba74…`, boot_count 19 → 20, uptime 62.802 s → 149,6 s. Desbloqueo manual confirmado (`RUNNING_UNLOCKED`).
- Etapa B (`phasec3a-reboot-verify`) aprobada en el dispositivo (3/3): PID 13571, nonce `89327ec8…`, boot_count 20; misma generación e identidad; metadatos del resolvedor y volcado de las 43 tablas idénticos a la instantánea de la etapa A. Paquete personal sin cambios en ambas etapas.
- **Veredicto del host: no aprobado**, único fallo `Boot observation missing`. Causa (orquestación preparada en esta sesión, no producción): (1) en el HONOR `adb logcat` no entrega líneas de la app sintética — todas las capturas `logcat.txt` de API 35, incluidas las 61 campañas aprobadas, tienen 1 línea (API 24: unas 160) —, por lo que la observación basada en `SmartFin5E3` no podía funcionar; la preparación comprobó `logcat -v uid` pero no la visibilidad de los logs de la app; (2) con la lista vacía el runner no escribió `boot-receiver-observe.txt` (ni `boot-activitymanager-synthetic.txt`), y la ausencia no quedó registrada como exigía el procedimiento. Todas las demás reglas del veredicto se cumplieron.
- Receptor: ninguna línea observada y ningún proceso sintético durante la ventana de 120 s tras el desbloqueo. Los eventos del proceso de la etapa B (iniciado por el runner a los 275,7 s) muestran, antes del primer propietario JS, `cleanup.acquired` → `participant.independent` → `connection:` en el mismo hilo: una apertura nativa de recuperación **con** permiso del coordinador. Sin logs no puede atribuirse su origen (receptor con `BOOT_COMPLETED` diferido u otra ruta de recuperación); evidencia insuficiente para la conclusión B. No hubo aperturas sin permiso.
- Conclusión A (persistencia y recuperación tras el reinicio real): los criterios de recuperación se cumplieron en el dispositivo y en las demás reglas del host, pero **no se declara aprobada** porque el veredicto del host no aprobó. Conclusión B (receptor tras `BOOT_COMPLETED`): no demostrada.
- Política aplicada: sin reintento, sin segundo reinicio, sin cambios de herramientas. Evidencias r10 previas (870 archivos) y del reinicio API 24 (18) sin cambios. HONOR arrancado y operativo; paquete sintético sin proceso.

## 15. Corrección del verificador de reinicio API 35 y reevaluación suplementaria (2026-11-15)

Detalle: `docs/validacion-resolvedor-c3a-r10/reboot-api35-correction/diagnostico.md`. La §14 y el veredicto original del intento 1 se conservan sin cambios. Causa del fallo del host: `adb logcat` no entrega líneas de la app sintética en este HONOR (fuente no disponible) y la orquestación no escribía los archivos de observación con una lista vacía. Herramientas corregidas (solo host): verificador v2 con conclusiones A y B separadas y estado de observación recalculado, auxiliar que escribe siempre la observación, reevaluación suplementaria y runner del intento 2 con puerta de observabilidad **antes** del reinicio (no ejecutado). Pruebas Node 21/21 y validación offline del auxiliar. Reevaluación suplementaria del intento 1 con las reglas v2: **conclusión A (recuperación tras reinicio real) aprobada; conclusión B (receptor tras `BOOT_COMPLETED`) no demostrada**. La observación del receptor no es posible con el APK actual en el flujo de reinicio; demostrar B requiere cambiar el arnés y un APK nuevo.
