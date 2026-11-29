# Plan de integración de C3A r9 y r10 (2026-11-17; NO confirmado)

Rama de integración: `claude/integracion-estabilidad-jest-20261117`, en `C:/sf-integ-20261117`. Ya contiene, sobre `9ba7268`:

1. `1e8d677`: `.gitattributes`;
2. `2c025f9`: cola de `realSQLite`;
3. `485f335`: precarga en Jest.

C3A r9 y r10 **no se han integrado**. El motivo es el conflicto de procedencia descrito abajo, que debe decidir el propietario.

## Inventario

| Ronda | Fuentes y herramientas | Pruebas | Evidencias y documentos |
|---|---|---|---|
| r9 | `scripts/c3a/PhaseC3AProbe.kt` (M, +170 líneas de instrumentación), `adaptR9.cjs`, `apk-identity-c3a-r9.cjs`, `inventory-c3a-r9.cjs`, `phaseC3ADiagnosticR9.js`, `phaseC3APhysicalR9.cjs`, `prepare-android-c3a-r9.cjs`, `run-android-c3a-r9.ps1`, `run-c3a-diagnostic-r9.ps1` | `phaseC3ADiagnosticR9.test.ts`, `phaseC3APhysicalR9.test.ts` | `docs/validacion-resolvedor-c3a-r9/` (66 archivos, 34 `.db`), `docs/validacion-resolvedor-smartfin-c3a-r9.md`, fila r9 de `docs/INDICE.md` |
| r10 | `scripts/c3a/phaseC3ALegacyR4.ts` (M); `apk-identity`, `inventory`, `check-coverage`, `prepare-android`, `run-all`, `run-android` y `run-c3a-twostage` de r10; `verify-twostage-r10.cjs`; herramientas de reinicio posteriores: `run-*-reboot*`, `verify-reboot-*`, `reevaluate-reboot-r10-api35.cjs`, `write-boot-observation-r10.ps1` | `phaseC3AFixtureR10.test.ts` (con el test 17 canónico LF), `phaseC3ARebootR10Api35.test.ts` | `docs/validacion-resolvedor-c3a-r10/` (943 archivos), `docs/validacion-resolvedor-smartfin-c3a-r10.md`, fila r10 de `docs/INDICE.md` |

## Procedencia verificada

Comparación del contenido normalizado del worktree con los árboles fuente atestados `C:/sf-c3a-r9-src` y `C:/sf-c3a-r10-src`:

- **Scripts y pruebas de r9:** idénticos al árbol r9.
- **Scripts de r10 y `phaseC3ALegacyR4.ts`:** idénticos al árbol r10. La huella de la atestación r10 (`c0e5dc16…`) coincide con la forma LF.
- **Herramientas de reinicio:** posteriores al árbol r10. Coinciden con los hashes fijados en sus autorizaciones (`579d400a`, `75e572c3`, `97f66d41`, `7336d35f`, `72a140a7`, `8af78e8b`).
- **`phaseC3AFixtureR10.test.ts`:** es la versión aprobada después de r10 (test 17 canónico LF), distinta de la del árbol r10 (`baa418ed`).
- **APK r10 y atestación intactos:** `0fb1b925…` (33.956.804 bytes) y `source-fingerprints.json` `1ac8aa5f…`.

## Conflicto que bloquea la integración

- `PhaseC3AProbe.kt` del worktree es la versión **r9**, con instrumentación (`f6243284`).
- La atestación de **r10** fija la versión **sin** instrumentación, que es la de HEAD (`550b8698`). `prepare-android-c3a-r10.cjs` la exige y aborta si encuentra la instrumentación en su workspace.
- El árbol r10 **no contiene** los scripts ni las pruebas r9.
- `phaseC3ADiagnosticR9.test.ts` lee `PhaseC3AProbe.kt` y exige `PhaseC3APhysical`, así que falla sin la instrumentación.

Ningún estado único satisface a la vez «todas las pruebas en verde» y «fuente igual a lo atestado por r10».

## Opciones

1. **Dos commits fieles a lo atestado (recomendada).**
   - Commit r9: el estado del árbol r9 (Kotlin instrumentado, scripts, pruebas, evidencias, documento y fila de índice).
   - Commit r10: el estado atestado de r10 (Kotlin vuelve a HEAD, `phaseC3ALegacyR4.ts`, scripts, pruebas, evidencias, documento y fila de índice). Además retira los scripts y las dos pruebas de diagnóstico r9, como hace el árbol r10. Las evidencias r9 y su documento se conservan.
   - **Requiere autorizar expresamente** la eliminación de dos pruebas y ocho scripts r9 en el commit r10; los ocho faltan en el árbol r10 (comprobado). El historial conserva la versión r9 completa.
2. **Estado combinado del worktree.** Kotlin instrumentado más todo r9 y r10. Todas las pruebas quedan en verde, pero la rama deja de contener la fuente que r10 atestó: `prepare-android-c3a-r10.cjs` funciona porque lee de `C:/sf-c3a-r10-src`, pero no se podría reconstruir ese árbol desde la rama. Habría que documentarlo como desviación.
3. **Solo r10 en la rama.** r9 queda como rama o commit aparte para conservar la procedencia del APK de diagnóstico, y sus evidencias se integran solo como documentación.

## Procedimiento de commit (para cuando se decida)

- Copiar desde el worktree antiguo **ruta por ruta**: las evidencias sin seguimiento tal cual se produjeron; las fuentes con seguimiento modificadas, normalizadas a LF, que es la forma que fija la atestación r10.
- Verificar los SHA-256 antes y después de copiar.
- `git add -- <ruta>` con la lista explícita; nunca `-A` ni `docs/`.
- Para cada archivo preparado: el id de blob de los bytes en bruto (`git hash-object --no-filters`) debe ser igual al blob del índice (`git ls-files -s`). Si hay una sola diferencia, detenerse.
- Comprobar las 18 huellas de `reevaluation-attempt1.json`, ejecutar las pruebas C3A y Jest completo (124 suites, 117 aprobadas, 7 omitidas, 1.943 aprobadas y 14 omitidas en la opción 2; recalcular en la 1) y repetir la verificación de bytes en clones LF y CRLF.
- `docs/INDICE.md` contiene las dos filas: en la opción 1, el commit r9 añade solo la suya y el r10 la otra.
