# Fase 4.0A — Investigación de diseño y tooling

> 2026-12-23, base `deecb13f`. Solo lectura: nada instalado ni ejecutado de terceros, sin dispositivos.
> **[V]** verificado en la fuente · **[D]** lo declara el autor, sin probar · **[H]** hipótesis. Versiones y fechas: npm y GitHub, ese día.

## 1. Matriz

Proyecto [V]: RN 0.85.3, New Architecture, `minSdk` 24, `compileSdk` 36, Kotlin 2.1.20. Ninguna librería compiló aquí: su compatibilidad es [D] hasta 4.3. Los paquetes npm de glass no tienen scripts `pre/post/install`, y los manifiestos de las tres librerías con `minSdk` 24 indicado no piden permisos [V]; el de `@uginy` no se leyó. No se auditó si su código usa red.

| Glass | Hechos | Decisión |
|---|---|---|
| Superficie translúcida propia (A) | Sin dependencia; la barra actual ya usa `rgba` | **Usar**: base y fallback |
| Nativo propio (B) | [`RenderEffect`](https://developer.android.com/reference/android/graphics/RenderEffect) desde API 31, [`RuntimeShader`](https://developer.android.com/reference/android/graphics/RuntimeShader) desde 33 [V]. Hay que capturar el fondo y mantener el Kotlin | **Medir en 4.3** |
| [`@sbaiahmed1/react-native-blur`](https://github.com/sbaiahmed1/react-native-blur) 7.0.0 (10-dic-2026) | MIT, 392★, activo. RN ≥ 0.80, `minSdk` 24; trae `com.qmdeve.blurview:core:1.3.0`. **El plan dice «solo blur», pero ya incluye glass AGSL en API 33+** [V]. Usa reflexión; la v7 es muy reciente | **Medir en 4.3**, C principal |
| [`react-native-liquid-glassmorphism`](https://github.com/himanshu-lal4/react-native-liquid-glassmorphism) 1.2.1 (20-ago-2026) | MIT, 43★, un autor. RN ≥ 0.83, `minSdk` 24, solo AndroidX. Issue #98 abierto: velo gris al navegar | **Medir en 4.3**, C alternativa |
| [`react-native-android-liquid-glass`](https://github.com/sssajjad007/react-native-liquid-glass-android) 0.2.1 (31-jul-2026) | MIT, 9★, un autor. RN ≥ 0.85, `minSdk` 24. Añade JitPack y un AAR con JNI [V] | Descartar: cadena de suministro |
| [`@uginy/react-native-liquid-glass`](https://github.com/uginy/react-native-liquid-glass) 1.2.6 (18-feb-2026) | MIT, 19★, un autor. Exige `expo-modules-core` [V] | Descartar: no usamos Expo |
| `@callstack/liquid-glass` 0.8.2 · `expo-blur` 58.0.7 · `@react-native-community/blur` 4.4.1 | Solo iOS · peer `expo` · sin versión desde ago-2024 | Descartar |

| Material y skills | Hechos | Decisión |
|---|---|---|
| [Docs de `material-components-android`](https://github.com/material-components/material-components-android/tree/master/docs/theming) 1.14.0 | Oficial, con los valores de los tokens | **Usar** como fuente, no como dependencia |
| [`mfskys/M3E-Skills`](https://github.com/mfskys/M3E-Skills) 1.10.0 · [`dinoy-raj/material-3-expressive-skill`](https://github.com/dinoy-raj/material-3-expressive-skill) | Apache-2.0, 48★, Compose · MIT, 21★, React web | Solo referencia; no copiar |
| [`android/skills`](https://github.com/android/skills) 1.0.28 (17-dic-2026) | Apache-2.0, oficial. Útiles: `edge-to-edge` y `android-profiler` | Consultar en 4.3 y 4.5 |
| `react-native-nitro-ui` 0.9.2 · `react-native-reanimated` 4.9.0 | RN ≥ 0.88 · RN 0.87–0.89 [V] | Descartar; empezar con `Animated` |

| Control de dispositivo | Hechos | Decisión |
|---|---|---|
| `agent-device` (skill del repo; CLI 0.21.31, última 0.22.10) | MIT. Ya contiene `text-size`, `perf frames` y `diff screenshot` [V]. Sin PostHog; consulta npm salvo `AGENT_DEVICE_NO_UPDATE_NOTIFIER=1`. `audit` (orden estimado de TalkBack) **no está en la 0.21.31** | **Usar** |
| Maestro MCP (CLI 2.12.0, última 2.14.0) | Apache-2.0. **Ya conectado en tu configuración de usuario** [V]. PostHog activo por defecto; se apaga con [`MAESTRO_CLI_NO_ANALYTICS`](https://docs.maestro.dev/maestro-cli/environment-variables). `run_on_cloud` sube flujos a su nube | **Adaptar**: flujos repetibles, solo local |
| [`mobile-mcp`](https://github.com/mobile-next/mobile-mcp) 1.0.23 (17-dic-2026) | Apache-2.0, 11.537★. PostHog y Scarf por defecto, desactivables [V]. Puede desinstalar y borrar datos | Descartar: no cubre nada que falte |
| Rama `feature/maestro-visual-isolated-20261101` (PR 1 cerrado) | Solo `scripts/`. `prepare.cjs` crea un workspace sintético; nunca se ejecutó en Android. `compare.cjs` **no compara imágenes**, solo estados declarados. El flujo 04 pulsa «+» por texto: se romperá al cambiar iconos | **Adaptar** `prepare.cjs`, fixture y flujos; descartar `compare.cjs` |

## 2. Reglas para `smartfin-design-system`

1. Una acción primaria por pantalla: la más grande y con más énfasis. En el [estudio de Google](https://design.google/library/expressive-material-design-google-research), los elementos clave se vieron hasta 4 veces antes; quitar etiquetas o romper patrones **empeoró** la usabilidad.
2. Icono **con** etiqueta en navegación y acciones. Lo relacionado, en un mismo contenedor.
3. Color solo por rol y en su pareja (`primary`/`onPrimary`). Tonos claro/oscuro: primario 40/80, `surfaceContainer` 94/12.
4. Tokens oficiales [V]. **Forma** (dp): 0, 4, 8, 12, 16, 20, 28, 32, 48, completa. **Tipo** (sp): Display 57/45/36, Headline 32/28/24, Title 22/16/14, Body 16/14/12, Label 14/12/11. **Muelles** (amortiguación/rigidez): espacial 0,9/1400, 0,9/700, 0,9/300; efectos 1/3800, 1/1600, 1/800 (rápido, normal, lento). **Barra**: 64 dp, indicador 56 × 32 dp.
5. Manrope está en 400, 600, 700 y 800: «Medium» pasa a 600. Sus cifras tabulares están sin comprobar [H].
6. Glass solo en controles y navegación, con moderación y variante «regular» ([HIG, Materials](https://developer.apple.com/design/human-interface-guidelines/materials.md)).
7. **Opacidad mínima del tinte** para 4,5:1 sobre el peor fondo, calculada con los colores activos de hoy: **85 % en claro** (`#2848ee` sobre blanco) y **73 % en oscuro** (`#bbc3ff` sobre `#12121a`). El blur no permite bajarla.
8. Superficie opaca con «Reducir transparencia» o contraste alto. En Android, RN siempre devuelve `false` en `isReduceTransparencyEnabled`: hace falta el interruptor propio. Sí informa de reducir movimiento y de contraste alto [V].
9. Contraste 4,5:1 (3:1 en texto grande) y objetivos de [48 × 48 dp](https://developer.android.com/guide/topics/ui/accessibility/apps). Texto ampliable al 200 % y nunca solo color ([HIG, Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility.md)).
10. Movimiento breve, cancelable y opcional; ninguno en acciones frecuentes ([HIG, Motion](https://developer.apple.com/design/human-interface-guidelines/motion.md)).

## 3. Diseño de 4.0B

| Archivo | Cambio |
|---|---|
| `.claude/skills/smartfin-design-{system,validation}/` | `SKILL.md` breve y `references/`; copia en `.agents/` con `npm run skills:sync` |
| `.claude/agents/design-reviewer.md` | `Read, Grep, Glob`; `disallowedTools` de `code-quality-reviewer`; sin memoria |
| `.claude/hooks/reviewer-reminder.cjs` y `.claude/workflows/smartfin-development.js` | La misma entrada en `REVIEWERS` y `REVIEWER_RULES`; subir `WORKFLOW_REVISION` |
| `.claude/workflows/smartfin-design.js` | Nuevo, `audit` por defecto |
| `.claude/hooks/dangerous-command-guard.cjs` | Solo los hashes de las dos suites modificadas en `HOOK_SUITES` |
| `.claude/rules/react-native-ui.md` y `CLAUDE.md` | D-U2 (línea 22); skills, agente y delegación |
| `__tests__/designTokens.test.ts` | Guardia de colores |

**Pruebas e invariantes**
- `reviewer-reminder.test.cjs`: «UI, docs and tests alone need no reviewer» y la línea 270 esperan cero revisores en `ui/`. Dejan de ser ciertas por decisión del plan y hay que reescribirlas.
- `agent-config-policy.test.cjs`: de siete agentes a ocho; la lista de memorias no cambia. Añadir una prueba de que `smartfin-design audit` no escribe.
- `HOOK_SUITES`: recalcular al final. `ci.yml` y `/verificar` no cambian, porque no hay suite nueva.
- `REVIEWER_RULES` también asigna dueño a los hallazgos por ruta. `design-reviewer` no ve el diff: el workflow debe pasarle la lista A/M/D, como a `code-quality-reviewer`.

**Ajustes que propongo al plan**
1. Hook limitado a `ui/`, `src/shared/(components|theme)/`, `src/navigation/` y `src/app/`: todo `src/shared/` incluiría las utilidades monetarias.
2. La prueba de contraste no tiene tokens hasta 4.4. En 4.0B entran la función, con casos sembrados, y la lista decreciente: hoy, 308 literales hex (65 distintos, 29 archivos) y 152 `rgb/rgba`.
3. `smartfin-design` solo con `audit`, y con capturas hechas antes por la sesión. `implement` duplicaría la maquinaria de `smartfin-development`.
4. Ejecutar `design-validation` sobre Inicio exige APK sintético y emulador: autorizarlo aparte o pasarlo a 4.1.

**Ramas.** `docs/agent-config-refresh` ya está en `main`. **Choca `chore/claude-output-styles-statusline`** (solo local): toca el guard, el recordatorio, el workflow, las dos suites y `CLAUDE.md`, y ya tiene conflicto con `main` en el guard. Propuesta: 4.0B primero y rebasarla después.

**Aprobaciones:** ajustes 1–4; confirmación del guard por archivo; reescribir las dos pruebas; commit, push y PR; merge y actualizar tu checkout principal, sin lo cual la app no carga nada. Revisan antes `security-privacy-reviewer` y `code-quality-reviewer`.

## 4. Recomendación para D-U8

**No añadir ningún MCP ni crear `.mcp.json`**: `agent-device` cubre capturas, accesibilidad, modo oscuro, tamaño de letra y frames.
1. Definir `MAESTRO_CLI_NO_ANALYTICS=true` en tu usuario y no usar `run_on_cloud` con SmartFin.
2. Fijar siempre `emulator-5554`. El guard solo intercepta shell y edición: **no ve las herramientas MCP**, que podrían actuar sobre el teléfono conectado.
3. Decidir aparte si se sube `agent-device` a 0.22.x por `audit`. TalkBack real seguirá siendo manual.

**Sin verificar:** compilación, rendimiento y tamaño de cualquier glass · si el modo `mcp` de Maestro envía analítica como la CLI · m3.material.io (exige JavaScript; se usaron otras fuentes de Google) · hallazgos 3 a 6 de `PLAN.md` §1 (se reconfirman en 4.1).
