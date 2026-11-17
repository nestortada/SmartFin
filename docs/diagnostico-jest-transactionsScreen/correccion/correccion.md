# Corrección del timeout intermitente de `transactionsScreen` (2026-11-15)

Alcance: solo `__tests__/transactionsScreen.test.tsx`. Sin cambios de producción, configuración de Jest, timeouts, aserciones ni casos. Sin commit.

## Estrategia

Precarga de módulos, no render de calentamiento. Un `beforeAll(..., 30_000)` lee los getters diferidos de `react-native` que usan TransactionsScreen, sus modales y BottomNavigation: `Animated`, `KeyboardAvoidingView`, `Modal`, `Pressable`, `ScrollView`, `SectionList`, `Switch`, `TextInput` y `VirtualizedList`, que es la base de SectionList. El hook no renderiza, no abre SQLite y no toca mocks, timers ni estado. Si algún getter devolviera null, el hook lanza un error. La precarga bastó, así que no se usó el render de calentamiento.

## Mediciones del primer caso

Cada ejecución en frío usó un `--cacheDirectory` nuevo.

| Ejecución | Sin corrección | Con corrección |
|---|---|---|
| Aislada, caché fría | 4.242 ms; 5.359 ms (timeout, exit 1) (`B-*`) | v1: 534 y 399 ms (`A-*`); final: 400 y 395 ms (`J-v2-iso-cold-*`) |
| Aislada, caché caliente | 971–1.205 ms (diagnóstico) | v1: 499 ms; final: 442 ms |
| Orden aleatorio, caché fría (semillas 11 y 4242) | — | 14/14, todos los casos por debajo de 0,5 s (`C-*`) |
| Solo el segundo caso, caché fría | 3.996 ms (diagnóstico) | 244 ms (`D-*`) |
| Completa en serie, caché fría | 4.971 ms (diagnóstico) | worktree: 329 ms; árbol LF final: 345 ms |
| Completa en paralelo, caché fría | — | worktree: 945 ms; árbol LF final: 1.256 ms |
| Completa en serie, caché caliente | 457 ms (diagnóstico) | worktree: 278 ms; árbol LF final: 281 ms |

En el árbol LF (`K-*`, `L-*`, `M-*`), la suite completa de `transactionsScreen` tardó 6,8 s (serie fría), 27,8 s (paralelo frío) y 1,3 s (serie caliente). Aprobó 14/14 en todas las ejecuciones.

## Fallos ajenos observados

Ninguno de estos fallos procede de este archivo.

- **Worktree (`F-*`, `G-*`, `H-*`).** 17 fallos en 7 suites con fijaciones de hash de evidencias históricas. Se deben a `core.autocrlf=true`: la copia de trabajo es CRLF. Son idénticos en frío y en caliente.
- **Árbol LF (`C:/sf-jestfix-20261115`, `git archive` de HEAD con los cambios del worktree).** El test 17 de `phaseC3AFixtureR10.test.ts`, de C3A y sin commit, fija el hash CRLF de `scripts/phase6b/probes.ts` (`3e48…`), mientras que el del índice es `1d11…`. Falla en cualquier checkout LF. No se modificó porque C3A está fuera de alcance.
- **Árbol LF, paralelo frío (`L-*`).** `subscriptionInterface.test.tsx` superó los 5 s en su primer caso (5.264 ms). Aislado y en frío tarda 4.420 y 4.360 ms frente a unos 100 ms del resto de sus casos (`N-*`). Es la misma causa en otra suite y es preexistente: el registro de módulos es por archivo, así que no es un desplazamiento provocado por esta corrección.
