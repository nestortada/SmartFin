# Corrección de pruebas Jest y compatibilidad con CI (2026-11-16)

Alcance: `__tests__/subscriptionInterface.test.tsx` y el test 17 de `__tests__/phaseC3AFixtureR10.test.ts`. Sin cambios de producción, configuración de Jest, timeouts, harness C3A, `scripts/phase6b/probes.ts`, hashes de evidencias ni atestaciones. Sin commit.

## subscriptionInterface

**Causa medida.** `make-probe.cjs` genera una copia temporal instrumentada (ya borrada) que cronometra cada getter diferido de `react-native` en su primer acceso. En dos ejecuciones con caché fría, el primer caso tardó 4.363 y 4.232 ms, de los cuales 3.979 y 3.893 ms fueron getters (`P-probe-cold-*`):

- ScrollView: unos 1,45 s
- Modal: unos 1,13 s
- KeyboardAvoidingView: unos 0,58 s
- Pressable: 0,24 s
- Text: 0,15 s
- Switch, StatusBar, TextInput y ActivityIndicator: entre 65 y 96 ms cada uno
- RefreshControl, BackHandler y AppState: menos de 25 ms cada uno

**Corrección.** Un `beforeAll(..., 30_000)` lee los getters que cuestan 50 ms o más. Con la corrección, solo quedan 51 ms de getters dentro del primer caso (`P-probe-fixed-cold`).

**Tiempos del primer caso.**

| Condición | Antes | Después |
|---|---|---|
| Aislado, caché fría | 4.420 y 4.360 ms | 374 y 343 ms (worktree); 377 ms (árbol LF) |
| Orden aleatorio, caché fría (semillas 7 y 99) | — | 6/6, ningún caso por encima de 375 ms |
| Solo el segundo caso, caché fría | — | 220 ms |
| Completa en paralelo, caché fría | 5.264 ms (timeout) | 823 y 753 ms |

## Test 17 de C3A

**Problema.** El test fijaba `3e48d28c…`, que es el hash de `scripts/phase6b/probes.ts` con finales CRLF, la huella de las atestaciones r9/r10. En un checkout LF ni los bytes ni la forma normalizada coincidían con ese valor.

**Referencia verificada.**

- El archivo en el árbol fuente de r10 (`C:/sf-c3a-r10-src`) tiene 453 CRLF, ningún LF suelto y ningún CR suelto.
- Su forma CRLF→LF da `1d1144b0…`, que es idéntica al blob de git en 5656f36 (2026-10-26, último cambio del archivo, anterior a r10) y en HEAD.
- Ese mismo contenido canónico, escrito con CRLF, vuelve a dar `3e48d28c…`.
- El contrato original ya aceptaba la forma normalizada, así que protege contenido y no bytes.

**Corrección.** El test compara `sha256(CRLF→LF)` con `1d1144b0…` y además comprueba que la forma canónica escrita con CRLF reproduce `3e48d28c…`. `phase1a4b/probes.ts` pasa por la misma función: su referencia `0a37…` es LF y en el worktree el archivo está en CRLF.

**Negativos en memoria.**

- Aprueban: el contenido LF y el mismo contenido con CRLF.
- Fallan: una instrucción cambiada (`DELETE FROM`), una línea borrada, una constante cambiada (2026→2027), contenido extra, un CR aislado, un único LF cambiado por CR y un archivo inexistente.

Resultado: 26/26 en el worktree CRLF y 26/26 en el árbol LF (`Q2-*`).

## Árbol LF limpio (`C:/sf-jestfix2-20261116`)

El árbol es un `git archive` de HEAD sin `autocrlf`, con el diff del worktree y los tests y scripts sin seguimiento normalizados a LF.

| Ejecución | Suites (aprobadas / omitidas / fallidas) | Pruebas (aprobadas / omitidas / fallidas) |
|---|---|---|
| Serie, caché fría (`V`) | 116 / 7 / 0 | 1.929 / 14 / 0 |
| Paralelo, caché fría 1 (`W`) | 116 / 7 / 0 | 1.929 / 14 / 0 |
| Paralelo, caché fría 2 (`X`) | 116 / 7 / 0 | 1.929 / 14 / 0 |
| Serie, caché caliente (`Y`) | 115 / 7 / 1 | 1.928 / 14 / 1 |
| Serie, caché caliente (`Y2`) | 115 / 7 / 1 | 1.928 / 14 / 1 |
| Serie, caché caliente (`Y3`) | 116 / 7 / 0 | 1.929 / 14 / 0 |

**Bloqueo nuevo y preexistente.** En dos de las tres ejecuciones en caliente falló `subscriptionAtomicityPhase4` («maintenance requests share one run…») con `RangeError: Maximum call stack size exceeded`.

- **Causa.** `__tests__/helpers/realSQLite.ts`, en `transaction`, ejecuta cada sentencia y llama a su callback de forma síncrona, y `advance`, en `src/database/atomicSQLite.ts`, encadena la siguiente sentencia desde ese callback. La pila crece con cada sentencia del lote.
- **Medición aislada.** Con `node --stack-size` aprueba con 984 y 900 KB y falla siempre con 800, 700 y 600 KB (`Z-atomicity4-stack-*`). El test usa casi toda la pila por defecto, y las ejecuciones largas en un solo proceso lo rebasan a veces.
- **Relación con este cambio.** Ninguna: estos archivos no cambian desde a73a6ad y la suite no comparte registro de módulos con los archivos modificados.
- **Solución.** Requiere una autorización aparte.

## Checkout CRLF (worktree, `core.autocrlf=true`)

Fallan 17 controles en 7 suites que fijan hashes de evidencias históricas por bytes. Fallan porque el worktree tiene los archivos en CRLF. No se modificaron.

No hay `.gitattributes`. Las evidencias cuya identidad depende de sus bytes exactos (JSON, TXT y logs de r9/r10) necesitan una política explícita, por ejemplo `-text` o `eol=lf` por ruta, antes de hacer commit. Con `autocrlf=true`, `git add` los normaliza a LF y sus hashes pueden dejar de coincidir. Esto requiere una decisión aparte.
