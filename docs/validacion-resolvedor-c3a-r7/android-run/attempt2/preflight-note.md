`preflight.json` (intento 2) difiere del preflight del intento 1 solo en tres campos, y por eso `allOk` es `false`:

1. `evidence.r7AndroidExists: true` — esperado: existe la evidencia del intento 1 (`android/api24`), que se conserva.
2. `git.main: f955392` (antes `c179e6e`) — cambio externo: reflog del checkout principal, `pull --ff-only: Fast-forward`
   a las 22:36:41 -05:00 del 9 de noviembre de 2026 (PR #3, `.claude/workflows/smartfin-development.js`, 1 archivo nuevo).
   No lo hizo esta sesión. No toca ninguna fuente atestada: árbol fuente `C:/sf-c3a-r7-src` en `fc0c114` con 391 fuentes sin
   deriva, workspace 396 sin deriva, worktree en `fc0c114`. El checkout principal conserva sus 22 cambios sin commit.
3. `allOk` — consecuencia de 1 y 2.

Todo lo demás es idéntico al preflight del intento 1: APK `a388eba6…`, atestación `4080b75c…`, copia embebida, driver, DEX,
Hermes, guards, inventario (2074 entradas, 0 cambios), runners originales fijados y manifiesto de 61 campañas.
