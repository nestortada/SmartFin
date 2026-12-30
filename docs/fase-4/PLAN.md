# Fase 4 — Diseño híbrido (Material 3 Expressive + Liquid Glass) e higiene de UX

> Ruta en el repositorio: `docs/fase-4/PLAN.md`. Es la fuente de verdad de esta fase.
> Claude Code lo lee al empezar cada sesión y actualiza el **tablero** (§9). Una etapa por sesión.
> Solo el propietario modifica las secciones 1 a 4.
> Base: `main` en `deecb13` (Fase 3 fusionada, PR #17). Estado: **aprobado por el propietario (2026-12-23)**; las decisiones marcadas «Pendiente» se deciden en su etapa.

## 1. Objetivo y alcance

Una app que se entienda sin explicación: registrar un gasto, ver cuánto hay y cuánto se debe, y pagar una tarjeta.
Visualmente, Material 3 Expressive como sistema base y un efecto tipo Liquid Glass en la capa flotante.

**Hallazgos de partida** (lectura estática de `main`; 4.1 los reconfirma):

| # | Hallazgo | Evidencia |
|---|---|---|
| 1 | No hay sistema de tokens: unos 300 literales hex (63 distintos) en 29 archivos; temas por módulo | `transactionsTheme.ts`, `subscriptionDesign.tsx` |
| 2 | Iconos como caracteres (`⌂ ▤ ▣ ↗ •••`, `CC`, `TD`) aunque ya existe `MaterialIcons` | `BottomNavigation.tsx` |
| 3 | En Inicio, las pestañas «Presupuestos» y «Patrimonio» no hacen nada; cada pantalla maneja las pestañas por su cuenta | `DashboardScreen.tsx:86` y 6 pantallas más |
| 4 | `BackHandler` solo en Suscripciones | `SubscriptionsScreen.tsx:128` |
| 5 | No se consulta `AccessibilityInfo` (reducir movimiento) | `src/` |
| 6 | Quedan literales con mojibake; algunos son lectura tolerante de datos ya guardados y **no se borran** | `TransactionCard.tsx:104`, `saveManualTransaction.ts:271` |
| 7 | La regla vigente dice no imponer «un sistema de diseño nuevo» | `.claude/rules/react-native-ui.md` |

**Dentro:** tooling de agentes para diseño (4.0), pendientes de UX de Fases 1b y 2, parte del backlog de la Fase 3,
tokens y componentes base (se adelantan desde la Fase 6), navegación y capa glass.

**Fuera:** presupuestos, patrimonio, UI de gastos compartidos (Fase 6), restauración y PIN (Fase 5), migraciones,
esquema, parches del driver, iOS, y migrar la UI a Jetpack Compose.

## 2. Decisiones del propietario

| Id | Propuesta | Estado |
|---|---|---|
| **D-U1** Reparto de estilos | Material 3 Expressive en color, tipografía, forma, movimiento y componentes de contenido. Glass **solo** en la capa de navegación y controles flotantes (§5) | Aprobada (2026-12-23) |
| **D-U2** Regla de diseño | Cambiar `react-native-ui.md` para permitir un sistema único en `src/shared` | Aprobada (2026-12-23) |
| **D-U3** Material | Tokens y componentes propios en React Native, sin UI kit ni dependencias nuevas. `react-native-nitro-ui` exige RN ≥ 0.88 y el proyecto usa 0.85.3 | Aprobada (2026-12-25) |
| **D-U4** Glass en Android | Decidir en 4.3 con un spike medido: (A) superficie translúcida sin blur; (B) componente nativo propio con `RenderEffect`/AGSL; (C) librería de terceros fijada. A es siempre el fallback. **Decisión: A**, sin blur en ninguna API (resultado en la etapa 4.3) | Aprobada (2026-12-25) |
| **D-U5** Navegación | Ocultar pestañas sin función. Barra: Inicio · Movimientos · **Agregar** (FAB) · Tarjetas · Más | Aprobada (2026-12-23) |
| **D-U6** Backlog IA | Entran, en este orden, 51, el residuo del 31 y 45 (alcance en §7). Los bajos se aplazan. El 6 (logcat de voz) queda como tarea aparte de privacidad: exige cambiar o parchear la librería | Aprobada (2026-12-23) |
| **D-U7** Cambios observables | Tasa E.A. por defecto de 39,29 %, centavos visibles en tarjetas y alcance de «Movimientos del periodo». Cada uno se aprueba con su antes y después (§2.1) | Aprobada (2026-12-23): centavos, tasa vacía y periodo por ciclo |
| **D-U8** MCP | Evaluar primero la skill `agent-device`, que ya existe. Añadir un MCP solo si cubre algo que ella no. **Decisión: no se añade ninguno** (`INVESTIGACION.md` §4) | Aprobada (2026-12-23) |
| **D-U9** Dirección visual | **A «Saldo claro»** ([LINEA_BASE.md](LINEA_BASE.md) §4), con dos ajustes: el botón de pago nombra la tarjeta («Pagar Visa») y, en Agregar movimiento, la rejilla de categorías de B aparece solo detrás de «Más». Inicio conserva «Patrimonio neto» y «Ahorro neto» como datos secundarios; solo se descarta el concepto «Te queda / si pagas todo hoy» | Aprobada (2026-12-23) |
| **D-U10** Cuenta propuesta | Al registrar un movimiento se propone la última cuenta usada, siempre visible en «Pagas con». Nunca se propone una eliminada. Es la del último movimiento registrado (`created_at`) de cada tipo: gasto, ingreso o transferencia; puede ser una tarjeta | Aprobada (2026-12-23; detalle, 2026-12-27) |
| **D-U11** Regla automática | Opción 2 de §2.2: desactivada por defecto y solo para próximos movimientos. Solo propone; nunca reemplaza una categoría elegida | Aprobada (2026-12-23) |
| **D-U12** Extractos de tarjeta (**cambio contable aprobado**) | Opción B: el extracto se deriva de los movimientos al leer, sin migración ni reescritura de filas. Los pagos cubren primero el extracto más antiguo; el sobrante reduce el ciclo abierto en que se hizo el pago y lo que lo exceda baja la deuda y las cuotas futuras desde el último mes, sin adelantar las próximas. La compra del día del corte entra en el ciclo que cierra, también en las compras antiguas. Inicio tendrá una línea «Vencido» con tarjeta y fecha. Deuda, saldos y patrimonio no cambian | Reglas y diseño aprobados (2026-12-26), con condiciones: [DISENO_EXTRACTOS.md](DISENO_EXTRACTOS.md) §8. B1 a B4 en `main` (`ef82bf08`, 2026-12-27) |
| **D-U13** Fecha de los pagos, C6 (**cambio contable aprobado**) | Los pagos de tarjeta nuevos guardan su fecha civil de `America/Bogota`; antes, desde las 19:00 contaban al día siguiente. Su hora queda al minuto, sin segundos. Los antiguos no se reescriben. El propietario autorizó adaptar las 11 suites históricas a esta diferencia, incluida la fila `editType` (pago convertido en gasto) de `phase1a4bAndroidEquivalence` y `phase1a4bCampaignIsolation` | Aprobada (2026-12-26) |
| **D-U14** Fechas futuras (**cambio contable aprobado**) | Un movimiento nuevo, o una fecha que se edita, no puede ser posterior a hoy en `America/Bogota`. Se valida en los casos de uso, antes de escribir. Los movimientos futuros ya guardados no se tocan y sus demás campos se pueden editar. Al registrar un pago de tarjeta se elige la fecha, hoy o anterior: hoy conserva la regla C6 (día y hora de Colombia); un día anterior se guarda sin hora. La misma regla vale para condonar, recuperar y revertir en gastos compartidos. **Pendiente:** avisar cuando un pago de tarjeta tenga fecha anterior a las compras; ese pago cuenta como saldo a favor y baja las últimas cuotas, no el extracto actual. **Pendiente antes de repetir la campaña Android de gastos compartidos:** `scripts/sharedCommands/SharedCommandsApp.jsx` fija el reloj en 2026-10-12 y registra hechos del 2026-11-03, que ahora se rechazan | Aprobada (2026-12-26) |
| **D-U15** Tiempo de los extractos | Se acepta la versión rápida de `deriveCardStatements` (opción A), con el mismo resultado; no se hace la opción B de rendimiento. Excepción al límite de 300 ms: 10.000 movimientos en una sola tarjeta con hasta 36 cuotas (mediana 234 ms, máximo 333 ms, 4 de 14 arranques por encima). **En B4, con SQLite incluido:** Inicio lee en bloques de texto y se acepta otra excepción con 10.000 movimientos, medida con el código final: 403 ms (373–450) en una tarjeta, 438 (397–450) en dos y 475 (451–528) con hasta 36 cuotas; con 3.000 son 172. Cifras: [DISENO_EXTRACTOS.md](DISENO_EXTRACTOS.md) §8.1 y §8.2 | Aprobada (2026-12-26; excepción de B4, 2026-12-27, ampliada ese día a los tiempos del código final) |
| **D-U16** Tarjeta de un gasto a crédito (**cambio contable aprobado**) | Un gasto a crédito sin tarjeta elegida solo va a la única tarjeta activa con el mismo nombre que el escrito, sin distinguir mayúsculas, tildes ni espacios sobrantes. El comercio, la nota, el banco y los dígitos no cuentan; antes bastaba con que contuvieran el nombre. Sin nombre, o con dos o más tarjetas iguales, queda en «Tarjeta por clasificar». Elegir una tarjeta de la lista sigue igual. Las compras guardadas no se mueven al actualizar la app, y editar una pendiente sin cambiar su nombre ni elegir tarjeta la deja donde está. El propietario autorizó adaptar la preparación de `financialIntegrity`, `financialAtomicityPhase2` y `financialCorrectionPhase6B1`, sin cambiar importes esperados. Lo que quedaba pendiente se resuelve en D-U17 | Aprobada (2026-12-27) |
| **D-U17** Compras pendientes al guardar una tarjeta (**cambio contable aprobado**) | Crear o editar una tarjeta solo se lleva las compras pendientes con su nombre exacto escrito (la comparación de D-U16), si ninguna otra activa lo tiene. Las parecidas (parte del nombre, banco, dígitos o nota) y las que llevan el nombre del comercio, porque no se escribió ninguno, se muestran sin marcar: solo pasan las que la persona confirma, todas o ninguna. El aviso de tarjeta pendiente pide confirmar en la tarjeta que ya existe en vez de crear otra, y se cierra cuando ninguna compra pendiente lleva su nombre. Si no se escribió tarjeta, el nombre guardado sigue al comercio cuando este se edita. Límites: una compra cuyo comercio se renombró antes de este cambio conserva el nombre antiguo como si se hubiera escrito; un nombre escrito igual al comercio se pierde al renombrar el comercio, sin sumar deuda; un aviso sin compras y sin tarjeta con su nombre sigue ofreciendo crearla, como antes (lo fija `accountFormsPhase1b3`); si la IA renombra el comercio no se crea el aviso con el nombre nuevo; y si al crear la tarjeta desde un aviso se le da un nombre que no se parece, el aviso se cierra aunque la compra siga pendiente, como antes (lo fija `financialAtomicityPhase3B`). Las compras ya asociadas no se tocan. Sin migración. Pruebas adaptadas con autorización, sin cambiar importes ni referencias: `financialAtomicityPhase3B`, `extraordinaryInstallmentPaymentPhase1a4B`, `creditCardPaymentScreen`, `phase1a4bAndroidEquivalence` y `phase1a4bCampaignIsolation`. **Pendiente:** el caso `reassignment` de `scripts/phase1a4b/probes.ts` asocia un nombre parecido sin confirmar y fallará en un APK con este código; su huella está fijada en `phaseC3AFixtureR10` | Aprobada (2026-12-27; límites y tres pruebas más, 2026-12-28) |
| **D-U18** Cuenta al pasar un gasto a Débito (**cambio contable aprobado**) | El cambio rápido de Crédito a Débito pregunta con qué cuenta se pagó si hay varias cuentas débito activas; con una sola, usa esa. Antes tomaba la primera por nombre, que podía no ser la que pagó. Un gasto que ya está en una cuenta débito se queda en ella. Cerrar la pregunta no cambia nada. La cuenta elegida se comprueba al guardar. Los gastos ya cambiados no se corrigen solos: su cuenta se cambia en «Editar». El propietario autorizó adaptar `transactionsScreen` (`quick expense change from Crédito`), sin cambiar importes esperados | Aprobada (2026-12-29) |

### 2.1 Cambios observables: antes y después

Cifras calculadas con el código actual y los datos sintéticos de 4.1 (hoy = 2026-12-23).

**Centavos (aprobado).** Dos decimales solo cuando el importe los tenga, en toda la app: `$ 154.321` y `$ 154.320,5` pasan a `$ 154.320,50`; `$ 14.421.650` no cambia. La simulación de pago mínimo sigue redondeada. Cambia solo el texto, no valores ni cálculos. Las expectativas de pruebas que cambien pasan por `test-reviewer`.

**Tasa por defecto (aprobado: vacía).** Caso: Mastercard Oro, creada sin tasa.

| | Antes | Después |
|---|---|---|
| Formulario, «Tasa E.A.» | 39,29 | Vacío |
| Simulación de pago mínimo | 12 meses y $ 66.584 de intereses | «Agrega la tasa de tu tarjeta para simular», sin cifras |
| Cambiar solo el nombre y guardar | Guarda 39,29 % como tasa de la tarjeta | No guarda ninguna tasa |

Saldos, deuda y extractos no usan la tasa: no cambian. Una tasa de 39,29 % ya guardada se conserva: no se distingue de una escrita a mano.

Requisitos para la 4.2A2 (sin migración):
- «Sin tasa» es no tener fila en `credit_card_profiles`. Borrar la tasa elimina la fila, en la misma transacción que guarda la tarjeta. El 0 sigue siendo una tasa válida.
- El formulario debe mostrar el 0 como «0». Hoy lo muestra vacío (`creditCardFormatters.ts:101`), y con la regla nueva guardar borraría esa tasa.
- Hoy `undefined` significa «no cambiar la tasa», y así lo usa el asistente (`executeAiCommandPlan.ts:213`). Borrarla necesita una señal distinta, para que el asistente no la borre por omisión.
- La comprobación de concurrencia (`creditCardManagementCommands.ts:38-40`) compara contra la tasa por defecto y se salta si no recibe una esperada. Debe distinguir «se esperaba sin tasa» de «no se comprueba».
- Pruebas: sin tasa, con tasa, 0 y borrado; y en cada caso, otra edición que cambia la tasa entre abrir y guardar. `financial-reviewer`.

**«Movimientos del periodo» (aprobado: por ciclo).** Solo falla cuando no hay extracto pendiente. Caso: Visa Clásica, corte el día 15, ciclo del 16 dic al 15 ene.

| | Antes | Después |
|---|---|---|
| Visa, sin extracto pendiente | 5 movimientos, de octubre a diciembre | 1: el pago de $ 350.000 del 23 dic |
| Mastercard, extracto del 29 nov al 28 dic | 1 movimiento | Igual |
| Título | «Movimientos del periodo» | Añade las fechas: «16 dic – 15 ene» |

Sin día de corte se usa el mes en curso, como ya hace el extracto. No cambia ningún dato guardado; las compras anteriores siguen en Movimientos.
Requisitos para la 4.2A2: el título muestra las fechas del ciclo y, si no hay movimientos, un estado vacío que también las nombra. Probar el día de corte, el día siguiente, corte 31 en meses cortos y tarjeta sin día de corte.

### 2.2 «Guardar regla automática» (aprobada: opción 2)

Hoy viene activada: cambia la categoría de todos los movimientos con el mismo comercio o descripción, sin avisar cuántos ni poder deshacer, y guarda una regla que nadie lee. Con los datos de 4.1, recategorizar un «Mercado La Esquina» cambia 3 de 32; un «Salario», 99 de 1.000. Los saldos no cambian.

| Opción | Movimientos ya guardados | Reglas ya guardadas | Coste |
|---|---|---|---|
| **1. Quitarla** | No se tocan: cambia solo el movimiento elegido | Quedan sin uso | Bajo |
| **2. Solo próximos (elegida)** | No se tocan | Empiezan a **proponer** categoría al registrar; vale la más reciente por comercio | Medio |
| **3. Próximos y, aparte, anteriores** | Cambian solo tras confirmar «Cambiar también los 3 anteriores»; su categoría previa se pierde salvo que se añada deshacer | Como en 2 | Medio-alto |
| **4. Igual, pero desactivada** | Cambian todos si se activa, sin aviso | Siguen sin uso | Mínimo; no corrige el defecto |

En 2 y 3 el interruptor viene desactivado y la categoría propuesta es visible y editable. Ninguna opción necesita migración ni recupera las categorías que ya se cambiaron: no quedó registro de ellas.

Requisitos para la 4.2A1: la regla solo rellena la categoría cuando la persona no ha elegido ninguna; si ya eligió, no la toca, aunque cambie después el comercio. Guardar una regla no modifica ningún movimiento, salvo el que se está categorizando.

## 3. Invariantes

- Ningún saldo, deuda, cuota, extracto ni regla contable cambia sin una decisión de D-U7.
- Importes, saldos y formularios van sobre **superficie opaca**. Nunca sobre glass.
- Contraste de texto ≥ 4,5:1 (≥ 3:1 en texto grande e iconos), medido en claro, oscuro y sobre el peor fondo posible del glass.
- Áreas táctiles ≥ 48 dp. Con letra y tamaño de pantalla al máximo no se corta ni se tapa ninguna acción.
- Excepciones aprobadas (2026-12-23):
  - A letra grande, la barra inferior muestra solo iconos, con su nombre para TalkBack.
  - Una categoría que está detrás de «Más» cuesta 4 toques; el objetivo de 3 rige para las visibles.
- Los importes pueden encoger hasta un mínimo, pero nunca se truncan. Mínimo (propietario, 2026-12-25): encogen hasta 16 sp; si no caben, bajan a su propia línea; y solo si aún no caben, encogen hasta 12 sp.
- `minSdk` 24 se mantiene. Glass sin blur ni shader en todas las API (D-U4 = A).
- Interruptor «Reducir transparencia» en Ajustes (usa `app_settings`, sin migración) y respeto a reducir movimiento.
- El color nunca es la única señal de ingreso, gasto o deuda.
- Ningún agente, MCP ni captura toca datos reales. Solo emulador o build `com.smartfin.prueba` con datos sintéticos.
- Ninguna prueba se debilita para que pase.

## 4. Proceso

| Tipo de cambio | Se exige | No se exige |
|---|---|---|
| Tooling de agentes (4.0) | Pruebas de hooks, diff revisado por el propietario, `security-privacy-reviewer` | Jest de producto |
| Bug de UI (4.2) | Reproducción que falla y luego pasa; `financial-reviewer` si toca casos de uso | Campaña Android |
| Tokens y componentes (4.4) | Prueba de contraste y de render | Campaña Android |
| Nativo o dependencia (4.3, 4.5) | Aprobación previa, `android-native-reviewer`, build release, API 24 y 35, rendimiento | Inyección de fallos |
| Pantallas (4.6) | Capturas antes/después, pruebas de render existentes intactas | Informe por pantalla |

Guía de ≤ 300 líneas de producción por etapa. Evidencia fuera de `docs/`. Un solo documento de cierre: `docs/cierre-fase4.md` (máximo 2 páginas).

## 5. Regla de combinación

| Elemento | Lenguaje | Material |
|---|---|---|
| Fondo, tarjetas de saldo, listas, gráficos | Material 3 Expressive | Opaco, `surface` / `surfaceContainer` |
| Cifras de dinero | Material: jerarquía grande, cifras tabulares | Opaco |
| Botones primarios, chips, segmentados | Material: forma y tamaño expresivos | Opaco, color con intención |
| Formularios y hojas de captura | Material | Opaco |
| Barra inferior, app bar al hacer scroll, menú «Más» | Apple: capa flotante | Glass variante «regular» |
| FAB | Apple: capa flotante | Opaco, `primary` (propietario, 2026-12-25) |
| Diálogos de confirmación | Material | Opaco, con scrim |

Máximo 2 superficies glass visibles a la vez, nunca glass sobre glass y nunca dentro de una lista.

Referencias:
- Apple HIG, Materials: <https://developer.apple.com/design/human-interface-guidelines/materials.md> (no usar Liquid Glass en la capa de contenido; usarlo con moderación).
- iOS 27 añadió un control de transparencia tras quejas de legibilidad: <https://www.macrumors.com/2026/06/10/how-liquid-glass-is-changing-in-ios-27/>
- Material 3 Expressive, investigación: <https://design.google/library/expressive-material-design-google-research>

## 6. Etapas

### 4.0 Investigación y tooling de agentes (primero; no toca producto)

**4.0A Investigación (solo lectura).** Entregable: `docs/fase-4/INVESTIGACION.md`, máximo 3 páginas.
1. Guías vigentes: M3 Expressive (color, type scale, shapes, motion) y HIG (Materials, Accessibility).
2. Candidatos externos, con licencia, mantenimiento, permisos, scripts que ejecutan y compatibilidad con RN 0.85.3 y New Architecture:
   - Skills: `android/skills` (oficial, centrada en Compose: utilidad limitada en RN), `mfskys/M3E-Skills` (Compose: solo referencia).
   - Glass: `react-native-liquid-glassmorphism`, `@uginy/react-native-liquid-glass`, `react-native-android-liquid-glass`, `@sbaiahmed1/react-native-blur` (en Android solo blur). `@callstack/liquid-glass` es solo iOS.
   - MCP: `mobile-mcp`, Maestro MCP, frente a `agent-device`. Revisar la rama `feature/maestro-visual-isolated-20261101`, que ya tiene flujos y comparación visual.
3. Matriz usar / adaptar / descartar. Nada se instala en 4.0A.

**4.0B Generación** (cada archivo de `.claude/**` pide confirmación del guard):

| Pieza | Contenido | Criterio de aceptación |
|---|---|---|
| Skill `smartfin-design-system` | §3 y §5, tokens, catálogo de componentes, estados, checklist. Referencias cargadas bajo demanda | `npm run skills:sync` y `skills:check` |
| Skill `smartfin-design-validation` | Protocolo: capturas claro/oscuro, letra máxima, TalkBack, contraste, `gfxinfo` | Ejecutada una vez sobre Inicio: es la línea base |
| Agente `design-reviewer` | Solo `Read`, `Grep`, `Glob`. Revisa jerarquía, accesibilidad, uso de glass y consistencia; hallazgos con `archivo:línea` | Detecta 3 defectos sembrados en un caso sintético y aprueba uno correcto |
| Hook | **Ampliar** `reviewer-reminder.cjs` para pedir `design-reviewer` en cambios de `ui/` y `src/shared/`. Sin hook nuevo, sin bloquear | Prueba del hook, hash en `HOOK_SUITES` y réplica en `REVIEWER_RULES` del workflow |
| Guardia determinista | Prueba Jest: sin colores literales nuevos (lista de excepciones que solo decrece) y contraste de los tokens | Falla con un caso sembrado |
| Workflow `smartfin-design` | `audit` por defecto: capturas → `design-reviewer` → `code-quality-reviewer` → informe. `implement` con un único escritor | `audit` no escribe nada |
| MCP (según D-U8) | `.mcp.json` con versión exacta, solo local, sin telemetría si es configurable | Ve el emulador; comprobado que no apunta al teléfono real |
| Agent Memory | **No se crea todavía.** Se habilita al cierre si hay al menos 3 aprendizajes verificados y reutilizables | Si se habilita: `disallowedTools`, `MEMORY.md`, README de memoria y `agent-config-policy.test.cjs` |

Puntos a respetar:
- La app de escritorio carga agentes, hooks y settings desde el checkout principal: **4.0B va en un PR propio y se fusiona a `main` antes de 4.1**.
- `agent-config-policy.test.cjs` fija la lista de agentes y de memorias: actualizarla en el mismo cambio y explicar por qué.
- Las skills de terceros no se instalan en bloque. Se copia solo lo necesario, revisado y fijado en `skills-lock.json`.
- Un MCP que manda capturas a un modelo expone lo que haya en pantalla: solo datos sintéticos.

**Ajustes aprobados por el propietario (2026-12-23)**; prevalecen sobre la tabla anterior. Motivos en `INVESTIGACION.md` §3.
1. El hook pide `design-reviewer` solo en `src/modules/*/ui/`, `src/shared/(components|theme)/`, `src/navigation/` y `src/app/`.
2. En 4.0B entran la guardia de colores literales y la función de contraste con casos sembrados; el contraste de los tokens se mide en 4.4.
3. `smartfin-design` tiene solo `audit`, con las capturas hechas antes por la sesión. Sin `implement`.
4. La ejecución de `smartfin-design-validation` sobre Inicio pasa a 4.1.

### 4.1 Línea base y diseño objetivo (solo lectura)
`/verificar`; reconfirmar §1 y §7; capturas de todas las pantallas; `gfxinfo` de scroll en Movimientos e Inicio;
auditoría con `design-reviewer`. Entregable: 2 o 3 propuestas visuales de Inicio, Movimientos y Agregar.
**Tú eliges una antes de escribir código.**

### 4.2 Correcciones funcionales
Dividida por el propietario (2026-12-23) en tres etapas, en este orden. En cada una, primero la reproducción y luego la corrección.

- **4.2A1 Altas:** §7.A completo: «Registrar pago», punto decimal, carrusel de débito y «Guardar regla automática» (D-U11).
- **4.2A2 Cambios observables:** centavos, tasa y «Movimientos del periodo» (§7.B, con los requisitos de §2.1), el contraste de acciones y controles en ambos temas, midiendo antes de corregir (§7.B), y el mojibake de §7.C.
- **4.2B IA:** riesgos 51, 31 (residuo) y 45, en ese orden (D-U6), y dos puntos de §7.C: el uso de `paymentMethod` y el rechazo de tasas negativas en el asistente.

El resto de §7.C se corrige al migrar cada pantalla en 4.6, con su reproducción y en un commit separado (propietario, 2026-12-23).

### 4.3 Spike de glass (rama desechable)
Barra inferior y FAB con A, B y C sobre una lista sintética de 1.000 movimientos, build release.
Medir en API 35: frames `p95`, % de janky frames, memoria y tamaño del APK; comprobar el fallback en API 24.
**Criterio:** frente a la línea base, `p95` ≤ +2 ms y janky frames ≤ +2 puntos. Si ninguno cumple, se queda A.
Entregable: tabla y recomendación para D-U4.

**Resultado (2026-12-25).** Honor CRT-NX3, API 35, 90 Hz, build release, tema oscuro, 1.000 movimientos en 183 días, 10 repeticiones por variante alternadas en rondas. Mediana [mínimo–máximo]:

| | Base | A | B: vista nativa propia | C: `@sbaiahmed1/react-native-blur` 7.0.0 |
|---|---|---|---|---|
| p95 (ms) | 23 [22–27] | 22,5 [22–27] | 35 [34–42] | 45 [36–53] |
| Janky (%) | 2,46 [1,41–3,29] | 2,48 [1,41–3,48] | 8,90 [8,18–37,85] | 23,34 [9,03–39,94] |

- **Formalmente no concluyente:** el p95 de la base varió 5 ms, más que el umbral de 2 ms. Ninguna variante queda aprobada por la medición; el propietario eligió A.
- B y C fueron peores que la base en las 10 rondas. No se pudo comprobar si C usó la GPU o la ruta por software en ese teléfono.
- **Decidido en 4.4A (2026-12-25): FAB opaco.** Con A, los importes se leían detrás del «+» del FAB y en tema claro se veía una mancha octogonal dentro de él.
- **Sin comprobar:** TalkBack, tema claro en el teléfono y letra máxima en oscuro.

### 4.4 Tokens y componentes base
`src/shared/theme/`: `color` (claro y oscuro por rol), `typography` (Manrope en toda la app), `shape`, `spacing`, `motion`.
`src/shared/components/`: `Button`, `Card`, `MoneyText`, `MoneyField`, `BottomSheet`, `GlassSurface`, `EmptyState`, `ErrorState`, `Icon`.
`MoneyText` reutiliza `formatCurrency`; no introduce cálculo nuevo.

**4.4A, tokens (2026-12-25).** Paleta de la dirección A, medida por parejas en `__tests__/designTokens.test.ts`. Ninguna pantalla los usa todavía.
- Verde `tertiary`: `#00693a` en claro (≥ 5,62 sobre las tres superficies) y `#5fdd97` en oscuro (≥ 8,21).
- Glass: blanco al 90 % en claro y `#1c1d25` al 86 % en oscuro. Peor fondo: 5,15 y 6,40 en la etiqueta activa (`primary`); 13,69 y 8,64 en la inactiva (`onSurface`). Con esta paleta, el mínimo para 4,5:1 es 85 % y 77 %.

**4.4B, componentes (2026-12-25).** En tres PRs apilados que se fusionan en orden; antes de fusionar el segundo y el tercero, su base se cambia a `main`.
- **Signo de `MoneyText`:** un importe positivo lleva «+» en ingreso, «-» en gasto y ninguno en deuda o neutro. Un negativo muestra siempre el signo de `formatCurrency`, uno solo, y nunca el verde de ingreso; en deuda es un saldo a favor. El cero no lleva signo. Un gasto negativo se lee igual que uno positivo («-$ 50»): los casos de uso solo guardan importes positivos, aunque el esquema no lo impone. Un agregado que pueda ser negativo (ahorro, patrimonio) usa `neutral`.
- **Encogido:** `adjustsFontSizeToFit` no sirve, porque Android ignora `minimumFontScale` y encoge hasta 4 dp. El ancho se mide en JS y solo se ajusta el importe que no cabe. Si a 12 sp aún no cabe, `MoneyText` lo parte en dos líneas.
- **Excepción aprobada (propietario, 2026-12-25):** `MoneyField` puede desplazarse en horizontal, solo después de llegar a 12 sp.
- **`BottomSheet`:** tocar fuera no la cierra, para no perder un borrador. **`GlassSurface`:** recibe `opaque`; el interruptor «Reducir transparencia» de Ajustes queda para otra etapa.
- **Por comprobar en dispositivo antes de usarlos en 4.6:** que TalkBack diga la etiqueta y también el importe de `MoneyField`; que un error repetido se vuelva a anunciar (la pantalla lo limpia, o muestra la carga, antes de reintentar); y el encogido con la fuente real y letra al 200 %; y, en `BottomSheet`, el botón Atrás y la acción visible con el teclado abierto en API 24 y 35.
- **Defecto previo, corregido en el PR #29 (`bad15e37`, 2026-12-25):** en los campos de importe, pegar «−1500» con el menos tipográfico (U+2212) o «(1.500)» daba 1.500 positivo.

**Requisito de origen (D-U4 = A), resuelto en 4.4A:** la superficie translúcida debe dar ≥ 4,5:1 en las etiquetas de la barra, activas e inactivas, sobre el peor fondo posible y en los dos temas. Se parte de la opacidad mínima del tinte de `.claude/skills/smartfin-design-system/references/tokens.md` (entonces 85 % en claro y 73 % en oscuro, calculada solo para los colores activos de la paleta anterior) y se recalcula con la paleta final. Los tintes del spike no bastan: se calcularon para iconos (≥ 3:1) y su peor caso daba 3,53 en claro y 3,35 en oscuro.

### 4.5 Navegación
Estado de ruta y barra en un solo lugar (`AppNavigator`), no por pantalla. Pila mínima: atrás cierra modal, vuelve a la
pantalla anterior y solo sale desde Inicio; con borradores sin guardar, pregunta. Aplica D-U5 y el glass elegido.
No se añade React Navigation salvo que 4.1 demuestre que la pila mínima no basta.

### 4.6 Migración de pantallas, una por sesión
4.6A Inicio · 4.6B Agregar movimiento · 4.6C Movimientos · 4.6D Tarjetas · 4.6E resto.
Objetivos: registrar un gasto en ≤ 3 toques además del importe y la descripción; una acción primaria por pantalla;
estados de carga, vacío y error. `TransactionsScreen` y `AddTransactionModal` se dividen cuando se toquen.
**Antes de migrar una lista larga a `MoneyText`** se miden sus frames con 1.000 movimientos en build release: cada importe mide su texto (propietario, 2026-12-25).

**4.6B, decisiones del propietario (2026-12-27).** Un gasto o ingreso nuevo exige categoría y no empieza con ninguna, salvo por regla del comercio o si solo hay una. Para el PR 3:
- «Pagas con» incluye «Otra tarjeta», que pide el nombre y conserva la ruta actual a «Tarjeta por clasificar» y la oferta de crear la tarjeta.
- Crédito o débito sale del tipo de cuenta en los movimientos nuevos; al editar sin cambiar la cuenta, se conserva el guardado.
- Las dos categorías visibles son las dos últimas usadas de ese tipo y no cambian mientras el formulario está abierto.

El defecto previo del reembolso queda resuelto en el PR 2: al editarlo, tocar el tipo ya marcado no cambia el tipo, la cuenta ni la categoría.

**PR 2, hoja e importe (2026-12-28).** El formulario usa `BottomSheet`, `MoneyField`, `SegmentedControl` y `Button`, con «Guardar» fuera del desplazamiento. No cambia ninguna regla contable. Pruebas adaptadas con autorización del propietario: `copAmountDecimalPoint`, `creditCardClosureB3`, `controlContrast`, `unclassifiedCardGuardsPhase2` (espera a que abra la hoja) y la lista de colores literales, que solo baja. Comprobado en el Honor (CRT-NX3, API 35) con datos sintéticos: teclado, Atrás, letra máxima, pegado de negativos (se rechazan) y cuenta propuesta al cerrar la última usada. En la hoja de compras parecidas (D-U17): casillas, asociar una compra, letra máxima y Atrás, que no asocia nada; el mensaje «Movimientos asociados» se ve atenuado detrás de la hoja y, con letra máxima, la hoja lo recorta. La lectura de la última cuenta, con 100.000 movimientos en 50 años, tarda una mediana de 516 ms [483–540] en 10 arranques en frío, build release, medida desde que se abre Movimientos; hasta entonces el formulario propone la cuenta de antes. El propietario comprobó con TalkBack el importe, el error repetido, el tipo y la hoja de compras parecidas. Con letra máxima, «Ingreso» y «Transferir» se partían en dos líneas: con tres opciones y letra mayor de 1,1, `SegmentedControl` las pone una debajo de otra. Débito y Tarjetas, con dos opciones, no cambian.

**PR 3, categoría y «Pagas con» (2026-12-28).** Desaparece el selector Débito/Crédito: la cuenta elegida lo decide. `saveManualTransaction` no cambia.
- **Cuotas:** solo aparecen con una tarjeta. Pasar a una cuenta débito, o a otro tipo de movimiento, las borra; entre tarjetas se conservan, también en «Otra tarjeta».
- **Al editar:** sin cambiar «Pagas con» se conservan cuenta, tipo de operación, cuotas y nombre escrito; tocar la cuenta ya marcada tampoco los cambia. La lista no ofrece cuentas cerradas ni «Tarjeta por clasificar».
- **Tarjeta cerrada:** se ve como cerrada y el formulario pide elegir una activa. Guardar sin cambiarla se sigue rechazando sin escribir nada (decisión del 2026-12-15). Ahí no se ofrece «Otra tarjeta», porque ese guardado también se rechaza.
- **«Otra tarjeta»:** con el nombre exacto de una tarjeta activa, la compra va a esa tarjeta (D-U16) y el formulario lo dice antes de guardar. Sin nombre se puede guardar, como antes: la compra queda por clasificar con el nombre del comercio.
- **Devoluciones (propietario, 2026-12-28):** solo un gasto ofrece tarjetas. Antes, al editar una devolución se podía elegir una: subía el saldo de la cuenta y no la deuda de la tarjeta. Una devolución antigua que ya esté en una tarjeta la conserva y la muestra.
- **Categorías:** a la vista, las dos últimas usadas del tipo; si faltan, las primeras del catálogo. La elegida, o la que propone una regla, se añade marcada. El resto y «Crear categoría» están en «Más».
- **Pruebas adaptadas con autorización del propietario:** `controlContrast`, `unclassifiedCardGuardsPhase2`, `addMovementDefaults` (solo cómo se pulsa) y la lista de colores literales, que baja. Nueva: `movementPaymentAccount`, con la pantalla real sobre SQLite real en Node.
- **Comprobado en el emulador** (API 35, 360 dp, datos sintéticos): letra 1,0 y 2,0 en claro y oscuro, teclado, edición con tarjeta cerrada y un gasto guardado con tarjeta a 3 cuotas. TalkBack: comprobado por el propietario (2026-12-28).

**PR 4, fecha, detalles, transferencia y edición (2026-12-28).** `saveManualTransaction` no cambia.
- **Fecha:** «Hoy», «Ayer» y «Otra fecha», que muestra el campo. Los días son los de Colombia. Una fecha futura se sigue rechazando al guardar. Al editar, volver a elegir el mismo día no reescribe la fecha.
- **«Más detalles»:** agrupa hora y nota, y empieza cerrado. Cerrado, dice la hora y la nota que ya hay. Cerrarlo con la hora sin escribir la quita: oculta, impediría guardar.
- **Transferencia:** origen y destino usan el selector de «Pagas con», solo con cuentas débito. El destino no ofrece la cuenta de origen; si se elige como origen la que era destino, el destino queda vacío. Mientras no hay destino, su lista aparece abierta, como antes.
- **4x1000:** el formulario dice cuánto se descontará. `previewTransferTax` repite la regla del guardado solo para mostrarla, y una prueba compara ambos con SQLite real. Al editar sin cambiar el importe, el formulario dice el que se guardó; hoy la app no abre la edición de una transferencia (previo: `handleCardPress` la omite).
- **Reembolso de tarjeta que pasa a «Gasto»:** empieza sin cuenta y con una cuota. Ninguna deuda cambia sin elegir una tarjeta (SQLite real en Node).
- **Limpieza:** desaparece «Adjuntar Recibo». «Venta», «Intereses» y «Regalo» solo aparecen en ingresos, debajo de la descripción.
- **Pruebas:** nueva, `movementDateTransferEdit`. Ninguna existente cambia; la lista de colores literales baja en tres.
- **Comprobado en el emulador** (API 35, 360 dp, datos sintéticos): letra 1,0 y 2,0 en claro y oscuro, en gasto, ingreso, transferencia y edición. Con letra 2,0 se cortan los textos de ejemplo de la descripción (ingreso) y de la nota; lo escrito y las etiquetas, no.
- **Comprobado en el Honor** (CRT-NX3, API 35, datos sintéticos, 2026-12-28): gasto, transferencia con 4x1000, compra con tarjeta y «Otra tarjeta» con el nombre de una existente, con saldos y deuda correctos en la base. «Ayer», hora, nota y 3 cuotas, guardados con un recorrido automático. La lectura de cuentas y categorías, con 10.000 movimientos de 2022 a 2026, tarda una mediana de 112 ms [95–144] en 10 arranques en frío, build release, medida desde que se abre Movimientos.
- **TalkBack:** el propietario lo comprobó en el PR 3 y en este (2026-12-28); funciona.
- **Sin comprobar:** la edición en el teléfono.

**Sonda `reassignment` (`scripts/phase1a4b/probes.ts`).** Se deja igual: su huella está fijada en `phaseC3AFixtureR10` y en las evidencias de campañas anteriores. Se adapta en la próxima campaña Android que incluya 1a.4B; hasta entonces ese caso falla en un APK con D-U17.

**4.6C, decisiones del propietario (2026-12-28).** El saldo se llamará «Disponible en tus cuentas» y se ocultará mientras haya búsqueda o filtros. No se añaden totales filtrados. Editar una transferencia conserva la categoría de su 4x1000. La fila usa `MoneyText` solo si la medición en release cumple el límite.

**4.6C, PR 1, defectos de Movimientos (2026-12-28).** Sin rediseño.
- **Transferencias:** las dos filas abren el mismo detalle, siempre sobre la salida, que es la que el guardado acepta. Se editan y eliminan con los casos de uso que ya existían; la confirmación dice que se borran las dos partes y el 4x1000. Sin su salida guardada, la app lo dice y no abre nada. Con una cuenta cerrada, el guardado se sigue rechazando y ahora explica por qué.
- **4x1000:** `saveManualTransaction` conserva su categoría y subcategoría al editar la transferencia. Ningún importe cambia.
- **Detalle:** usa el día civil, el mismo de la lista. Si falla guardar la categoría o eliminar, lo dice y sigue abierto.
- **Lista:** distingue cargando, error con «Reintentar», «No hay movimientos» y «Sin resultados» con «Quitar filtros».
- **Pruebas:** nueva, `movementsStage46c`, con la pantalla real sobre SQLite real en Node. En `transactionsScreen` cambian dos textos, con autorización del propietario. Sin comprobar en un dispositivo.

**4.6C, PR 1b, el 4x1000 sigue a su transferencia (propietario, 2026-12-28).** Cambia una regla financiera, con su autorización.
- **Por separado no cambia de cuenta, medio de pago ni tipo:** se rechaza sin escribir nada y el mensaje remite a la transferencia. Importe, descripción, categoría y fecha se siguen editando. Si su transferencia ya no existe, es un gasto normal.
- **Si ya estaba en una tarjeta:** editar o eliminar la transferencia recalcula la deuda y borra su plan de cuotas. Al editar, vuelve como débito a la cuenta de origen; también se puede devolver a mano.
- **Pruebas:** nueva, `transferTaxStage46c`, sobre SQLite real en Node. Ninguna existente cambia.

**4.6C, PR 2, cabecera y filtros (2026-12-28).** Ninguna regla, consulta ni importe cambia.
- **Cabecera:** se desplaza con la lista, para que con letra máxima no le quite el sitio. El margen superior queda fuera del desplazamiento y la barra de estado sigue el tema, como en Inicio.
- **Saldo:** «Disponible en tus cuentas», la misma suma de antes, con `MoneyText`. No aparece mientras se leen las cuentas, si la lectura falla, ni con búsqueda o filtros. El orden no cuenta como filtro.
- **Filtros:** mes, cuenta y categoría abren una hoja con la opción elegida marcada. Una cuenta cerrada lo dice. El botón muestra el valor elegido.
- **Error al cargar más:** aparece al final de la lista, con «Reintentar»; sin filas, en la cabecera.
- **La campana conserva su «🔔»:** `accountFormsPhase1b3` y `pendingPurchasesConfirmation` la buscan por ese texto y no están autorizadas. TalkBack lee «Notificaciones» y, después de abrirla o de guardar un movimiento que deja un aviso, cuántas hay sin resolver. **Previo, pendiente:** al entrar en Movimientos no se leen los avisos, así que la campana no los marca hasta entonces.
- **Pruebas:** casos nuevos en `movementsStage46c`; la lista de colores literales baja. Ninguna otra existente cambia. Sin comprobar en un dispositivo.

**4.6C, PR 3, fila (2026-12-28).** Ninguna regla, consulta ni importe cambia.
- **Fila:** icono, título, importe con signo, y debajo categoría, cuenta y hora. Nada se trunca: si el importe no cabe junto al título, baja de línea. Con letra 2,0 en el Honor, `-$ 14.356.789,50` baja entero a su línea y casi la llena: uno más largo podría partirse. El borde del icono es el color de la categoría. Una transferencia y un pago de tarjeta lo dicen en lugar de «Otros».
- **Medición de la fila (2026-12-28).** Honor CRT-NX3, API 35, build release, tema oscuro, letra 0,85, 1.000 movimientos en 6 meses, 10 repeticiones por variante alternadas en 5 rondas. Mediana [mínimo–máximo]:

  | | Texto normal | `MoneyText` |
  |---|---|---|
  | p95 (ms) | 18 [18–18] | 18 [18–18] |
  | Janky (%) | 0,09 [0,09–0,18] | 0,09 [0,09–0,18] |

  - `MoneyText` cumple el límite. `main` dio 21 ms y 1,73 %, pero no es comparable: su cabecera fija recibe el gesto de vuelta y la lista casi no se mueve.
  - Con letra 2,0, la disposición probada (título e importe a partes iguales) parte el título y la cifra. `MoneyText` necesitaría el importe en su propia línea.
- **Importe en texto normal (propietario, 2026-12-28):** rinde igual y se lee mejor con letra máxima.
- **«Débito/Crédito» y cuotas:** siguen en la fila, con 48 dp, hasta que el PR 4 los lleve al detalle; por eso la fila es más alta mientras tanto. Un pago de tarjeta ya no los muestra: ahí no hacían nada útil.
- **Fechas:** mes completo («30 DE SEPTIEMBRE DE 2026») y encabezado para TalkBack. «HOY» y «AYER» siguen en mayúsculas: `transactionDates` los fija y no está autorizada.
- **Error al cargar más:** si falla una página de movimientos, solo «Reintentar» vuelve a leer; si solo fallan cuentas, categorías o cuotas, se puede seguir bajando y el aviso continúa arriba. Antes, el cambio de altura que causaba el propio error podía repetir la lectura sin fin (visto en el código de `VirtualizedList`, sin reproducir en un dispositivo).
- **Pruebas:** casos nuevos en `movementsStage46c`; en `transactionsScreen` cambian dos textos autorizados. Sin comprobar en un dispositivo.

**4.6C, PR 4, detalle (2026-12-29).** Ninguna regla, consulta ni importe cambia.
- **Hoja de detalle:** dice qué es («Gasto», «Transferencia», «Pago de tarjeta»…), el título completo, el importe con `MoneyText`, la cuenta, la fecha y la hora. La acción principal es «Guardar categoría»; en una transferencia, que no tiene, es «Editar».
- **Tipo de pago y cuotas:** pasan de la fila al detalle y solo aparecen donde el cambio rápido funciona: el tipo de pago, en un gasto que no es un 4x1000; las cuotas, además, si está guardado como crédito y su tarjeta no está cerrada. Un 4x1000 cuya transferencia ya no existe se cambia desde su formulario. La fila queda con un solo botón.
- **Después de un cambio rápido** el detalle sigue abierto con el movimiento releído de la base: con el anterior, editarlo o eliminarlo daría un conflicto. Si no se puede releer, se cierra. «Tarjeta pendiente» es ahora una alerta: como mensaje breve, la hoja lo taparía.
- **Categoría:** el mismo selector del formulario, con las usadas hace poco a la vista y todas en «Más». La nueva conserva la elección de color; el anillo del elegido queda separado de la muestra.
- **Selectores:** «Tipo de pago» marca la opción actual. «Cuotas de la compra» se desplaza, con «Guardar cuotas» siempre a la vista, y muestra también un número guardado que no está entre las opciones.
- **Código retirado:** `OpTypePickerModal`, que ya no se abría desde ningún sitio, y los estilos sin uso de la pantalla. `scripts/phase6b3/androidHarness.js` todavía pasa a la fila las propiedades quitadas; solo sirve con su revisión.
- **Pruebas:** casos nuevos en `movementsStage46c`. Cambian las autorizadas para este PR: el punto de entrada pasa de la fila al detalle, con los mismos resultados en la base.
- **Comprobado en el Honor (2026-12-29).** CRT-NX3, build `prueba`, tema oscuro, datos sintéticos, letra 0,85 y letra 2,0 con densidad 540.
  - Los selectores se abren encima del detalle y «atrás» cierra solo el de arriba. «Tarjeta pendiente» se ve sobre la hoja.
  - Con teclado abierto y letra máxima se alcanzan la categoría nueva, los colores y todos los botones. «Guardar cuotas» sigue a la vista con 36 cuotas sin intereses.
  - Eliminar justo después de un cambio rápido no da conflicto, y los saldos cuadran.
  - TalkBack: el foco entra en cada hoja, vuelve al detalle al cerrar el selector y recorre los controles en orden. No se escuchó la voz. Tema claro sin comprobar en el dispositivo.
- **Pendiente, visto en el Honor:**
  - Con letra 2,0 y densidad 540, el importe de la fila se parte (`-$ 14.356.789,` / `50`) y el título «Movimientos» también. En el detalle el importe sale entero.
  - Un gasto que pasaba de Crédito a Débito quedaba en la primera cuenta débito activa. Resuelto en D-U18.

**4.6D, decisiones del propietario (2026-12-29).** Cinco PRs: defectos, pantalla de crédito, hoja de pago, formulario de crédito y débito.
1. Los últimos dígitos que la app inventaba no se muestran y se limpian al guardar la tarjeta.
2. Editar una tarjeta conserva la tasa guardada si no se toca su campo.
3. Los días de corte y de pago fuera de 1 a 31 se rechazan.
4. En Débito, «Ingresos» suma solo ingresos, «Recibido de tus cuentas» va aparte y «Movimientos» cuenta los del mes.
5. Si la deuda no baja con el mínimo, la simulación lo dice, sin meses ni intereses.
6. Crédito tiene un botón «Editar»; el segundo toque en la tarjeta sigue como atajo.
7. Cerrar avisa, sin bloquear, de las compras por clasificar parecidas y del saldo que deja de contar.

**4.6D, PR 1, defectos de Tarjetas (2026-12-29; PR #60, `d77eeed0`).** Sin rediseño. Ningún saldo, deuda ni extracto cambia; el único dato financiero que se guarda distinto es la tasa, que ya no se reescribe (decisión 2).
- **Los días** se validan también en el formulario que abre Movimientos y en el asistente de IA (propietario, 2026-12-29), que vuelve a preguntar y nunca guarda uno inválido. El asistente tampoco conserva los dígitos inventados.
- **Estados:** las dos pantallas distinguen cargando, error con «Reintentar» y base que no abre. Débito ya no muestra un saldo de $ 0 mientras carga.
- **Accesibilidad:** el carrusel de crédito dice nombre, banco, últimos dígitos, posición y si está elegida. «Agregar cuenta» de Inicio abre el formulario.
- **Límites:** unos dígitos reales que coincidan con los inventados también se ocultan. `getDebitCardsOverview` conserva `maskedNumber`, que ya no se muestra, porque la evidencia congelada de la fase 5E.5 compara esa forma.
- **Pruebas:** nueva, `cardsDefectsPhase46D`, con las pantallas reales sobre SQLite real en Node. En `creditCardRate`, `creditCardStatementCard`, `moneyCents` y `creditCardSettlementPhase6B3` cambian tildes y la tasa pasa a exigirse exacta, con autorización del propietario. Sin comprobar en un dispositivo.

**4.6D, PR 2, pantalla de crédito (2026-12-29).** Ninguna regla, consulta ni importe cambia.
- **Pantalla:** título «Tarjetas», margen superior fuera del desplazamiento y barra de estado según el tema, como en Inicio. El «!» de la cabecera, que no hacía nada, desaparece.
- **Carrusel:** la tarjeta elegida se distingue por el color y una marca. El nombre ya no se corta y la altura crece con la letra.
- **Cupo:** una sola barra, con «N% del cupo usado» en texto. Se retira el anillo, que solo se pintaba por cuartos.
- **Pago:** «Pagar {tarjeta}» es la acción principal, junto al saldo pendiente. Sin deuda queda bloqueada.
- **Listas:** las iniciales del comercio («HG», «TX») se retiran: se adivinaban por el nombre y fallaban («farmacia» salía como estudio).
- **Vacío:** ofrece «Agregar tarjeta de crédito».
- **«+» flotante retirado (adelantado del PR 5):** en el Honor tapaba parte de «Pagar». Queda el «+» al final del carrusel. Si falla la lectura y no hay tarjetas en pantalla, solo se ofrece «Reintentar»: no se agrega una tarjeta sin poder ver las que ya existen. «Editar» pasa a botón de texto para no pesar más que «Pagar».
- **El «!» de la simulación** sigue siendo un carácter: `creditCardStatementCard` lo fija y solo está autorizado cambiarle el tema.
- **Pruebas:** nueva, `creditCardsScreenStage46d`. Cambian las autorizadas: cómo se pasa el tema, el texto del botón, «Saldo pendiente» y las iniciales, cuyo contraste se mide ahora en los textos de la fila.
- **Comprobado en el Honor (API 35, build `prueba`, 2026-12-29):** claro y oscuro, letra 0,85 y letra 2,0 con densidad 540. Ningún importe se parte. El nombre de la tarjeta baja a `titleMedium` para no partir «Internacional». Sin comprobar: TalkBack, el estado de error y los frames.
- **Pendiente del sistema:** con letra 2,0 Android recorta los trazos bajos («g», «j», «p») de la última línea de los títulos `headlineMedium` y `titleLarge`. Viene de `typography.ts` y afecta a todas las pantallas; añadir `paddingBottom` no lo arregla.

**4.6D, PR 3, hoja de pago (2026-12-29).** Ningún importe, consulta ni regla cambia: la pantalla llama al mismo caso de uso con los mismos datos.

- **Hoja:** usa `BottomSheet`. «Registrar pago» queda fija abajo y la hoja no se cierra mientras guarda.
- **Importe:** `MoneyField`. Al guardar se bloquean el importe, la cuenta y la fecha. La corrección al teclear queda solo en el campo.
- **Opciones:** la deuda total y las cuentas se marcan con un círculo de la fuente de iconos. El contorno anterior de las no elegidas no llegaba a 3:1.
- **Fecha:** Hoy, Ayer u Otra fecha, como en Movimientos. `DateField` y `TextField` pasan a `src/shared/components/`; Movimientos los usa igual que antes.
- **Pruebas:** cuatro nuevas en `creditCardsScreenStage46d`: dos pulsan los controles, una cubre el bloqueo al guardar y otra la letra ampliada. Adaptadas, las cuatro autorizadas.
- **En el Honor** (CRT-NX3, build `prueba`, datos sintéticos): claro y oscuro, letra 0,85 y 2,0 con densidad 540, y teclado abierto. Un pago de $ 1.000 con fecha de ayer bajó la cuenta y la deuda en $ 1.000, sin cambiar gastos ni patrimonio. Con letra 2,0 el importe de la deuda total se partía en dos líneas; desde letra 1,3 el círculo va encima del texto. Sin comprobar: TalkBack y frames.

**4.6D, PR 4, formulario de crédito (2026-12-29).** Ninguna validación, importe ni escritura cambia: la pantalla recibe los mismos textos.

- **Formulario:** `BottomSheet` con un campo por línea, también cuando lo abre Movimientos. «Guardar tarjeta» queda fija abajo y al guardar se bloquean todos los campos.
- **Rótulos:** «Fecha de Corte» y «Fecha de Pago» pasan a «Día de corte» y «Día de pago», con «Un día del 1 al 31.».
- **Vista previa retirada:** repetía lo escrito con una marca inventada («SMARTFIN PLATINUM») y ocupaba sitio fijo sobre el teclado.
- **Avisos** de un cupo o una cuota guardados no válidos: salen en su propio campo.
- **Paletas:** desaparecen `creditCardsPalette.ts` y la copia que tenía Movimientos. `TextField` admite teclado, longitud máxima y bloqueo.
- **Pruebas:** nuevas en `creditCardsScreenStage46d`: guardado campo a campo, bloqueo al guardar, eliminar y avisos. Adaptada, `controlContrast`.
- **En el Honor (build `prueba`, datos sintéticos):** claro y oscuro, letra 2,0 con densidad 540, teclado abierto, día 32 rechazado, aviso de borrador, guardado de día y tasa, y apertura desde Movimientos. Sin comprobar: TalkBack y frames.
- **Límite de React Native:** si el texto de un campo no cabe, deslizar desde ese campo no mueve la hoja; desde el margen o desde otro campo, sí. Ocurre en cualquier `TextInput`, no se corrige aquí.

**4.6D, PR 5, Débito (2026-12-29).** Ningún saldo, consulta, validación ni escritura cambia: la pantalla y el formulario llaman a los mismos casos de uso con los mismos datos.

- **Se habla de «cuenta»:** «Agregar cuenta», «Guardar cuenta» y sus errores; el aviso de eliminar nombra la cuenta. Dos mensajes de `manageDebitCards.ts` cambian solo de texto.
- **«+» flotante retirado:** queda el «+» al final del carrusel y, sin cuentas, el botón del estado vacío. Sin cuentas o si falla la lectura no se muestra un total de $ 0.
- **Carrusel:** nombre, banco (si no repite el nombre) y saldo; la elegida lleva marca además de color. Se quitan el chip y el logotipo de adorno.
- **Tendencia semanal:** lo que entra sube desde la línea y lo que sale baja, para no depender del color.
- **Formulario:** `BottomSheet` con «Guardar cuenta» siempre a la vista; mientras guarda no se puede cambiar ni cerrar. El saldo inicial admite negativos, con un teclado que tiene el signo menos.
- **Compartido:** `ChoiceChip` pasa a `src/shared/components`; `MoneyField` gana `allowNegative` y `TextField`, `selectTextOnFocus`. Se borran `debitCardsPalette.ts` y `debitCardsStyles.ts`.
- **«Día del mes», previo, sin corregir:** borrarlo lo devuelve a 1, y más de 31 se guarda como 31 sin aviso. El campo selecciona su valor al tocarlo.
- **En el Honor (build `prueba`, datos sintéticos):** claro y oscuro, letra 2,0 con densidad 540, teclado, alta con saldo negativo, saldo bloqueado al editar, avisos de borrador y de eliminar. Saldos, deudas y movimientos previos, sin cambios. Sin comprobar: TalkBack y frames.

**4.6D, textos con letra grande (2026-12-29).** `main` trae el `Text` compartido (PR #62). Lo usan las pantallas de Tarjetas y también `BottomSheet`, `TextField`, `DateField` y `ChoiceChip`, así que cubre los títulos de todas las hojas. Con letra normal no cambia nada.

**4.6E, decisiones del propietario (2026-12-29).** Suscripciones, Categorías, Asistente, Ajustes, acceso a la app y restos de Movimientos. Doce PRs; estas reglas se aplican en el suyo, no en el PR 1:
1. **Cuenta de una suscripción (PR 5):** al cambiarla, también pasan a ella sus cobros vencidos y de hoy sin pagar. Los pagados y saltados, los importes y los saldos no cambian.
2. **«Registrar nuevo gasto» (PR 5):** al volver, la hoja propone el gasto recién guardado, con un botón para vincularlo. Nunca se vincula solo; si no es compatible, lo explica.
3. **Día de cobro (PR 5):** la fecha solo lo propone cuando está completa y es válida, y no cambia uno elegido a mano. Al editar, el guardado cuenta como elegido.
4. **Reglas automáticas (PR 8):** borrar una categoría borra las suyas en la misma transacción, y el aviso lo dice. Las que ya apuntan a «Otros» no se tocan.
5. **Borrar una categoría de ingreso (PR 8):** lo que la usa pasa a la base «Ingresos» (`category-income`), que tampoco se puede borrar y se recrea si falta. Las de gasto siguen yendo a «Otros». Lo ya movido no se toca.
6. **Tipo de una categoría (PR 8):** no se puede cambiar si está en uso, ni nunca en «Otros» e «Ingresos». El formulario explica por qué; nombre y color siguen editables.
7. **Color de una categoría (PR 8):** solo `#` y seis cifras hexadecimales. Los guardados no cambian hasta editarlos.
8. **«Cancelar borrador» del asistente (PR 11):** pide confirmación.
9. **PIN (PR 9):** uno nuevo o cambiado solo admite números, con teclado numérico. El actual sigue valiendo.
10. **Ajustes (PR 9):** el tema y las dos formas de acceso se guardan en una sola transacción. El PIN está en el almacén nativo y queda fuera; el consentimiento de IA no cambia.
11. **«Reducir transparencia» (PR 9):** se guarda en `app_settings`, sin migración y apagado por defecto. Hace opacos la barra inferior y el menú «Más».
12. **Aviso de un cobro (PR 5):** «se cobra en 1 día», en singular. Los recordatorios de un día pendientes solo cambian de título, sin reprogramarse (precisado el 2026-12-30); los entregados no cambian.

**4.6E, PR 1, defectos (2026-12-29).** Sin rediseño. Ninguna regla ni dato guardado cambia.
- **Suscripciones:** cada error sale una vez, donde ocurrió, y no pasa a la pantalla o la hoja siguiente. «Reintentar» solo aparece si falló la carga, que es lo que repite. Ya no se ven identificadores internos. Sin suscripciones no se dice que los recordatorios están desactivados. El detalle dice «1 día antes».
- **Categorías:** el error al guardar sale dentro del formulario, que antes lo tapaba. Un segundo toque inmediato ya no intenta guardar otra vez.
- **Asistente:** dos toques en el mismo instante envían una sola solicitud a Gemini, al pedir y al corregir.
- **Ajustes:** el editor del PIN no se cierra ni borra lo escrito si el guardado no terminó, y vuelve a ocultarlo. El progreso, el error y el aviso salen una vez, fijos bajo la cabecera, también los del respaldo. Se quita la campana, que no hacía nada, y el pie muestra la versión de la app (1.0).
- **Pruebas:** nueva, `defectsStage46e`, con once casos vistos antes en rojo; SQLite real en Node, red y almacén de claves falsos. Sin comprobar en un dispositivo.
- **Previo, sin corregir, para el PR 9 (por lectura):**
  1. **Hecho (2026-12-29), PR #68 hacia `main`, `f81fcc4b`; llega a esta rama al integrar `main`.** Desactivar el PIN borraba primero la clave y después guardaba el ajuste: si fallaba lo segundo, la app pedía un PIN que ya no existía. Ahora guarda primero, y si falla el borrado avisa. Sin comprobar en un dispositivo.
  2. Si al cambiar el PIN falla solo el ajuste, el nuevo ya vale aunque se vea un error; el mensaje debe decirlo.
  3. Sin repositorio de ajustes, guardar un PIN se da por hecho sin guardarlo.
  4. El campo del PIN no desactiva el autocompletado (tampoco el de la pantalla de bloqueo, `AppAccessGate.tsx`), y el módulo nativo usa `apply()`, que responde antes de escribir en disco.
  5. TalkBack lee el botón de volver de Ajustes como un símbolo, sin nombre (Honor, 2026-12-29): en `SettingsScreen.tsx` tiene rol de botón, pero no `accessibilityLabel`.

**4.6E, PR 2, lista de Suscripciones y próximos cobros (2026-12-29).** Solo diseño: ningún importe, fecha, estado, consulta ni cobro cambia.
- **Lista (`SubscriptionList`):** compromiso mensual y anual, próximo cobro y «Próximos cobros», con los componentes y tokens de `src/shared`. «Añadir suscripción» pasa encima de los filtros, para no tener que recorrer la lista; sin suscripciones está bajo el estado vacío. Los filtros ocupan varias líneas en vez de desplazarse de lado. Se quita el icono de adorno de cada suscripción.
- **Próximos cobros:** mismos periodos, total, vencidos y grupos por fecha. «Vincular» y «Saltar» siguen abriendo las hojas de antes.
- **Importes:** `formatCurrency`, como en el resto de la app; el texto pierde «COP» al final. Un nombre o un importe largo pasa a otra línea sin cortarse. El resto de la suscripción va en la indicación de TalkBack; la etiqueta sigue siendo «Ver Netflix», que es la que busca la prueba de Android.
- **Sin migrar:** detalle, formulario, hojas y selector de fecha «Personalizado», que siguen con la paleta del módulo.
- **Doble toque:** medido con la app completa sobre SQLite real en Node, igual antes y después. Registrar guarda un movimiento, vincular y saltar llaman una vez a su caso de uso, y las tarjetas quedan bloqueadas mientras se guarda.
- **Pruebas:** nueva, `subscriptionListStage46e`. Ninguna existente cambia. «COMPROMISO MENSUAL» se conserva porque lo busca `SubscriptionInterfaceTest.kt`. Sin comprobar en un dispositivo: letra máxima, TalkBack, contraste en pantalla y frames.

**4.6E, PR 3, detalle de una suscripción y sus hojas (2026-12-29).** Solo diseño: ningún importe, fecha, estado, consulta ni cobro cambia. Las reglas aprobadas para el PR 5 siguen ahí.
- **Detalle:** nombre, estado, importe y datos en una sola tarjeta; historial con los mismos cobros, páginas y acciones. «Cancelar» pasa a botón de texto.
- **Hojas (`SubscriptionSheets`, `SubscriptionPaymentSheet`):** información, recordatorios, vincular, movimiento vinculado, saltar, importe del cobro y pausar, reanudar o cancelar usan `BottomSheet`. La acción queda fija abajo, con su error encima, y mientras guarda no se puede cambiar ni cerrar nada. Se quita «Volver» de la hoja de estado: «Cerrar» y Atrás hacen lo mismo.
- **Vincular:** «Esperado», «Real» y «Diferencia» salen justo debajo del movimiento elegido. Con el botón fijo abajo, solo se puede vincular uno que esté en la página a la vista.
- **Importes:** `formatCurrency`, como en el PR 2. «COP» solo queda en el formulario.
- **TalkBack, «Saltar» y «Vincular»:** añaden la suscripción y la fecha («Netflix, 11 de octubre de 2026»), también en «Próximos cobros». Van en la indicación, no en la etiqueta: el texto y la etiqueta siguen iguales, y `SubscriptionInterfaceTest.kt` no cambia.
- **TalkBack, avisos:** uno nuevo se anuncia una vez (`useAnnounce`), aunque se vea a la vez en la pantalla y en la hoja. Android no anuncia una región viva que aparece junto con su texto.
- **Doble toque:** pausar, cambiar el importe, saltar y vincular escriben una vez.
- **Compartido:** `Button` gana `accessibilityHint` y `TextField`, `multiline`.
- **Sin migrar:** formulario, sus hojas y selector de fecha (PR 4). Entonces se retiran también `subscriptionMoney` y los estilos antiguos sin uso.
- **Pruebas:** nueva, `subscriptionDetailStage46e`, con trece casos. Ninguna existente cambia. Sin comprobar en un dispositivo: letra máxima, teclado, TalkBack, contraste en pantalla y frames.

**4.6E, PR 4, formulario de Suscripciones, sus hojas y selector de fecha (2026-12-29).** Solo diseño: lo que se guarda es igual campo a campo. Las reglas aprobadas para el PR 5 siguen ahí.
- **Prueba de lo guardado:** `subscriptionFormSaved46e` se escribió y pasó primero contra el formulario anterior (`72fa6332`) y pasa sin cambios contra el nuevo. Compara las filas de suscripción, cobros, recordatorios, flujo de caja, avisos y cuentas al crear y al editar: día 31, periodicidad personalizada, centavos, subcategoría y recordatorios. Abrir y guardar sin tocar nada no escribe ninguna fila y pide al teléfono las mismas alarmas.
- **Formulario (`SubscriptionForm`):** mismos campos, textos y orden, con los componentes y tokens de `src/shared`. Mientras guarda no se puede cambiar nada. Cada error se dice en cada intento; «Selecciona primero una categoría» sale junto a la subcategoría, y no al final.
- **Cuenta cerrada:** al editar se ve su nombre y «Está cerrada. Se conserva mientras no elijas otra.», donde antes decía «Referencia no disponible». No se elige otra ni se ofrece la cerrada.
- **Hojas (`PickerField`):** las opciones son una lista con marca de elegida. El valor de cada campo va en la indicación accesible; TalkBack lo dice en el Honor.
- **Fecha (`CivilDateField`), también en «Personalizado» de «Próximos cobros»:** el mes y los días se dicen con palabras. Con una fecha a medio escribir, el calendario abre en el mes actual; antes ofrecía días que no existían y el guardado rechazaba.
- **«Editar importe de este cobro»:** la indicación añade la suscripción y la fecha, como «Saltar» y «Vincular».
- **Retirado:** `subscriptionDesign.tsx` (paleta, estilos y piezas del módulo) y `subscriptionMoney`. `controlContrast` mide el formulario con los colores compartidos, y los dos importes de la prueba de `subscriptionMoney` pasan a la de `formatCurrency`.
- **Defecto previo, corregido (propietario, 2026-12-30):** en «Próximos cobros» → «Personalizado», escribir una fecha a medias (`2026-10-1`) cerraba la pantalla. El resumen usa ahora las fechas de la consulta que trajo los cobros, y la fecha a medias muestra «Fecha civil inválida. Usa YYYY-MM-DD.».
- **Defecto previo, corregido (propietario, 2026-12-30):** al abrir la hoja «Vincular», el temporizador de la búsqueda (250 ms) devolvía la lista a la primera página aunque nadie hubiera buscado: pulsar «Más movimientos» antes no servía, y una prueba fallaba a veces. Ahora solo se vuelve a la primera página al cambiar el texto. Caso nuevo en `subscriptionDetailStage46e` (14).
- **Sin corregir, leve:** con el calendario abierto, el error de una fecha a medias queda detrás de la hoja, y TalkBack podría repetirlo en cada tecla; sin comprobar en el dispositivo.
- **Pruebas:** nuevas, `subscriptionFormSaved46e` (11 casos) y `subscriptionFormStage46e` (13). PR 1 a 4 comprobados en el Honor (2026-12-29), con cuatro defectos menores anotados: `SESION_HONOR_4_6E.md`. Sin comprobar: TalkBack con gestos reales, contraste medido y frames.

**4.6E, PR 5a, cuenta de los cobros y gasto recién guardado (2026-12-30).** Decisiones 1 y 2. Cambio financiero aprobado; sin migración.
- **Cambiar la cuenta:** los cobros sin pagar vencidos, de hoy y futuros pasan a la cuenta nueva, en la misma transacción que la suscripción. Sus previsiones de flujo de caja también. Pagados, saltados, importes, fechas y saldos no cambian.
- **«Sin cuenta asignada» (propietario, 2026-12-30):** misma regla; todos los sin pagar quedan sin cuenta y se pueden vincular con un gasto de cualquier cuenta. Antes, los vencidos y el de hoy conservaban la anterior.
- **Conservar una cuenta cerrada:** no es un cambio, así que no se mueve nada.
- **Formulario:** al elegir otra cuenta dice cuántos cobros vencidos y de hoy se mueven. «Guardar cambios» espera ese dato; si no se puede leer, ofrece «Reintentar».
- **«Registrar nuevo gasto»:** al volver, la hoja propone el gasto guardado con «Vincular este gasto». Si no es compatible, dice por qué. Si se cierra Movimientos sin guardar, no propone nada.
- **Pruebas:** nueva, `subscriptionAccountMove46e`: todas las tablas antes y después, fallo antes y después de cada escritura, doble toque y el gimnasio con la cuenta cerrada. En `subscriptionFormSaved46e` cambia lo previsto: el cobro de hoy pasa a la cuenta nueva.
- **Límite:** un cobro ya pagado conserva su cuenta. Si después se borra su gasto, vuelve a quedar sin pagar con la cuenta anterior. También quedan así los vencidos de una cuenta cambiada antes de este PR. La hoja lo explica: solo se mueven al guardar «Sin cuenta asignada» y después otra vez la cuenta. **Propietario, 2026-12-30:** los vencidos de una cuenta cambiada antes del PR #72 se quedan como están, con esa explicación; no hay corrección automática.
- **Sin comprobar en un dispositivo.** En `SubscriptionInterfaceTest.kt`, la tarjeta del gasto propuesto queda encima de la lista donde la prueba toca «Seleccionar…»; puede necesitar un desplazamiento.
- **`SubscriptionInterfaceTest.kt` (2026-12-30, emulador API 35, `com.smartfin.prueba`, `6980b02e`):** pasa `netflixFlow…`, que crea, vincula, pausa y cancela. Las otras dos fallan antes de llegar a esa tarjeta porque buscan botones que ya no se llaman así: «Guardar Gasto» (ahora «Guardar gasto», 4.6B) y «Hablar con IA» en Inicio (ahora «Asistente»). El posible desplazamiento sigue sin comprobar. `deniedPermission…` no se ejecutó. `SubscriptionReminderTest.kt` no compila: llama a `schedule` y `cancel` sin el `token` que ahora piden.
  - **Repetida el mismo día, con la prueba actualizada en el PR 6:** pasan `netflixFlow…` y `aiSubscriptionReview…`. Esta última guardaba un borrador sin número de revisión y la app lo rechazaba, como debe. La tarjeta del gasto propuesto no necesita desplazamiento.
  - **`enhancements…` es intermitente:** pasó una vez y falló dos; tras «Más» → «Suscripciones» la app queda en Inicio. Causa probable, por lectura y sin reproducir aparte: al terminar de abrir la base, `AppNavigator.tsx` vuelve a Inicio, y la barra ya se puede tocar antes. Defecto previo de la app, sin corregir; no se tapa con una espera en la prueba.

**4.6E, PR 5b, recordatorios, fechas y hojas (2026-12-30).** Decisiones 3 y 12, y tres defectos. Sale de la rama del PR 5a. Sin migración ni cambios nativos.
- **Aviso de un cobro:** «se cobra en 1 día». Al abrir la app, los avisos de un día sin entregar solo cambian de título, una vez; conservan su revisión y la alarma ya puesta, y Android lee el título al entregar. Los entregados no cambian. Los vencidos que no llegaron a programarse se cancelan, como antes. **Propietario, 2026-12-30:** sustituye a «se reprograman una sola vez», porque reprogramar podía perder un aviso si la app se cerraba antes de poner la alarma nueva.
- **Día de cobro:** la fecha lo propone solo cuando está completa y existe. No cambia uno escrito a mano ni, al editar, el guardado. Si se vacía el campo, la fecha vuelve a proponerlo.
- **30 movimientos justos:** «Más movimientos» solo aparece si hay otra página. Se pide uno más de los que se muestran.
- **Periodo personalizado:** el error de una fecha a medio escribir sale dentro del calendario, se anuncia una vez y no lanza búsquedas. Al cerrarlo queda bajo el campo; los cobros visibles son los del último periodo válido, con sus fechas.
- **Nueva categoría con letra grande:** por encima de 1,3 el botón se desplaza con el contenido, así que no le quita sitio al campo. Con letra normal sigue fijo.
- **Pruebas:** nueva, `subscriptionReminderTitle46e`; casos nuevos en `subscriptionFormStage46e` y `subscriptionDetailStage46e`. Cambia lo previsto: dos títulos del snapshot de `subscriptionFormSaved46e`, y dos dobles de `subscriptionDetailStage46e` devuelven 31 movimientos para que haya otra página.
- **Sin comprobar en un dispositivo:** la hoja de categoría con letra máxima y teclado, TalkBack y la entrega real de los avisos.
- **Previo, sin corregir:** «Más vencidos», en Próximos cobros, también lleva a una página vacía con 50 vencidos justos.

**4.6E, PR 6, pantalla de acceso (2026-12-30).** Solo `AppAccessGate`. No cambia qué se verifica, el módulo nativo ni cuándo se bloquea; Atrás sigue sin abrir la app.
- **Cada bloqueo empieza limpio:** PIN vacío y oculto, también al salir de la app con uno a medias.
- **Un toque, una comprobación:** dos toques, o el teclado y el botón, comprueban el PIN una vez. El botón muestra que está ocupado.
- **Errores:** junto al control que falló, y TalkBack los anuncia en cada intento.
- **Una respuesta tardía de la huella** de un bloqueo anterior ya no abre el siguiente.
- **Letra máxima:** el contenido se desplaza. Usa los componentes compartidos; `TextField` gana `secureTextEntry` y `onSubmitEditing`.
- **Pruebas:** `accessGateKept46e`, lo que se verifica y se guarda, en verde con la pantalla anterior y con la nueva; `accessGateStage46e`, los defectos, en rojo con la anterior. `colorLiteralBaseline.json` baja. Huella y almacén falsos, en Node.
- **Pruebas instrumentadas:** `SubscriptionInterfaceTest.kt` y `SubscriptionReminderTest.kt` solo arrancan en `com.smartfin.prueba`. `docs/SUSCRIPCIONES.md` ya no recomienda `connectedDebugAndroidTest`, que apunta a la app real.
- **Sin comprobar en un dispositivo:** huella real, TalkBack, teclado y letra máxima (`SESION_HONOR_4_6E.md`).
- **Previo, sin corregir (por lectura):** el módulo nativo no limita los intentos de PIN; Recientes puede mostrar finanzas, porque la app se bloquea al volver y no usa `FLAG_SECURE`; si solo hay huella y el aviso nunca responde, el botón queda ocupado hasta reabrir la app.

### 4.7 Validación y cierre
Prueba manual (§8), API 24 y 35, teléfono (Android 15), `docs/cierre-fase4.md` y documentación. Merge sin squash, con tu autorización.

## 7. Pendientes heredados

**A. Alta (Fase 1b):** «Registrar pago» tapado por la barra inferior y sin scroll (falta confirmarlo en el teléfono).

**Subidos a alta por el propietario (2026-12-23), en este orden:**
1. Punto decimal: al escribir «1500.75» el importe queda en «150.075» (dinero: exige reproducción y `financial-reviewer`).
2. El carrusel de débito abre otra cuenta en «Modificar»; «Eliminar» usa la misma selección.
3. «Guardar regla automática» viene activada, cambia la categoría de todo el historial del comercio y la regla guardada no se lee. Se corrige con D-U11 (§2.2).

**B. Media:**
- Tasa E.A. 39,29 % al dejarla vacía (`DEFAULT_MONTHLY_INTEREST_RATE = 0.028`); «Movimientos del periodo» muestra meses anteriores; centavos redondeados. Los tres se corrigen según §2.1.
- **(4.2A2)** Contraste, con colores del tema y sin literales nuevos (propietario, 2026-12-23). Mínimos: 4,5:1 en texto y 3:1 en controles.
  - **Medido antes de corregir** todas las acciones principales y controles (botones, interruptores y opciones seleccionables) en ambos temas: tabla completa en §7.D.

**C. Baja** (en 4.6, salvo lo marcado):
- Últimos 4 dígitos de débito inestables; cuentas de origen del pago sin banco.
- Mensaje de pago parcial sin sugerir «Pagar deuda total»; «10,01» sobre un 10,005 heredado sin aviso.
- «Error guardando la transacción.» oculta el motivo; «Deudas» e «Inversiones» no se ven en Categorías.
- **(4.2A2)** Mojibake en la nota del 4x1000. Se corrige lo nuevo y se conserva la lectura tolerante de lo guardado.
- Pegar un importe con punto sobre otro ya escrito puede leerse como miles (`150.5` sobre `150` → 1.505; `20.50` sobre `20.000,50` → 2.050). El resultado se ve antes de guardar.
- La regla automática no iguala las mayúsculas acentuadas: «Éxito» y «éxito» cuentan como comercios distintos (`COLLATE NOCASE` solo cubre ASCII).
- **(4.2B, hecho)** `TransactionCard` y filtros: usar `paymentMethod` y no el prefijo de `notes`. **Decisión (propietario, 2026-12-23):** vacío cuenta como débito, salvo que la cuenta sea una tarjeta; no se reescribe ningún dato. Pasan de verse «Crédito» a «Débito» los movimientos en cuentas bancarias guardados antes de existir `paymentMethod` (17 a 20 de mayo de 2026) y los ingresos guardados con «Crédito» elegido. Su dinero ya se movió como débito.
- **Hallazgos de la 4.2A2, sin corregir:**
  - ~~Editar una tarjeta con tasa la reescribe desde el texto E.A. de dos decimales (0,028 mensual pasa a ≈0,0280005).~~ Resuelto en el PR 1 de la 4.6D. Una tasa muy pequeña se ve como «0,00».
  - La simulación de una deuda que el pago mínimo no amortiza muestra «36 meses», un plazo inventado (`monthsToPayOff ?? 36` en `MinimumPaymentCard`).
  - ~~En «Tipo de Pago» rápido, la opción elegida no se distingue a la vista.~~ Resuelto en el PR 4 de la 4.6C. La comparación con «CrÃ©d» se corrigió en la 4.2B, que además anuncia la opción elegida a TalkBack.
  - Riesgos por comprobar (`design-reviewer`): la fila «Pago de tarjeta» y el saldo de Movimientos, con letra máxima. Resueltos en el PR 4 de la 4.6C: el anillo del color elegido y «Guardar cuotas» fuera de la vista con 36 cuotas.
  - **(4.2B, hecho)** El asistente aceptaba una tasa negativa; ahora la pregunta, no deja escribirla y la rechaza al confirmar. El formulario la muestra vacía y, al guardar, la borra como «sin tasa».
  - Letra y pantalla al máximo (API 35), igual que en la línea base: patrimonio y saldo disponible se parten en dos líneas y la fila «Pago de tarjeta» deja un bloque vacío enorme (el saldo de Movimientos, en «Pendientes visuales»). Con centavos, el texto partido es más largo.
  - «Agrega la tasa de tu tarjeta para simular» no dice dónde se agrega.
  - ~~«Adjuntar Recibo» no hace nada al tocarlo.~~ Quitado en el PR 4 de la 4.6B (2026-12-28).
- **Hallazgos de la 4.2B, previos** (sin corregir salvo los marcados; el alta con categoría vacía necesita decisión del propietario):
  - **Medio, corregido en la 4.2B** (propietario, 2026-12-24). El asistente leía «0.125» como 125 (12.500 % E.A.), porque aplicaba la regla de miles a la tasa.
  - **Bajo.** La tasa del asistente no tiene tope: escribir «24» por 24 % se acepta como 2.400 %. La pregunta pide el formato decimal.
  - **Medio, corregido en la 4.2B con una regla** (propietario, 2026-12-24). Las respuestas del usuario podían pasar a otro movimiento con una corrección y cambiar saldos. Ahora, si una acción tiene respuestas y la corrección cambia su operación o su destino, o la hace desaparecer, no se aplica: el borrador queda intacto y se pide cancelarlo. Un destino que no se identifica por su ID exacto o por un nombre único cuenta como cambiado; también el que falta y el que contradice al nombre. Sin respuestas, la corrección puede cambiar de movimiento como antes, salvo si el ID y el nombre no coinciden (ver abajo).
    Límites: la regla compara cada acción por su `id`. No detecta que Gemini intercambie los `id` de dos altas ni que añada otra acción con datos repetidos; la revisión lo muestra antes de confirmar.
    Rechazos de más, aceptados porque no escriben nada (la revisión permite editar sin corregir por texto): Gemini da el ID correcto con otro nombre, por ejemplo el nuevo que se pide; o la corrección quita del plan una cuenta o categoría nueva con respuestas.
    Probado en API 35 con Gemini real y datos sintéticos (2026-12-24): rechazo entre dos movimientos, corrección normal y saldos. El mensaje quedaba fuera de la vista; ahora la pantalla baja hasta él.
  - **Medio, corregido con una regla** (propietario, 2026-12-24). Sin respuestas, si Gemini conservaba el ID de «Almuerzo» con el nombre «Cena», el borrador seguía en «Almuerzo» sin preguntar. Ahora pregunta cuál es si el nombre es de otro movimiento guardado, al editar y al eliminar, y también si al eliminar no es exactamente el del actual. Ampliada el mismo día: al editar pregunta también si lo escrito es parte del nombre o comercio de otro («Cena» por «Cena con Ana») y no del actual, salvo que sea la descripción nueva.
    Límites: al editar, un nombre mal escrito o que no es parte de ningún otro no pregunta, porque puede ser el nuevo o una referencia vaga («el de ayer»); la revisión muestra el registro real. Puede preguntar de más, sin escribir nada: al renombrar con un nombre que ya usa otro; con un texto corto que aparezca dentro de otro nombre («el» en «Hotel»); o si, tras un renombrado cuyo nombre nuevo es parte de otro, se cambia la descripción en la revisión (por texto y con respuestas, la corrección se rechaza). Responder a la pregunta con el nombre parcial la repite: hay que tocar una opción o escribir el nombre completo. La pregunta solo ofrece 20 movimientos (límite previo); para los demás hay que escribir el nombre o, si se repite, «descripción importe fecha». Solo cubre movimientos: en cuentas, tarjetas, categorías y subcategorías el ID sigue ganando al nombre, sin reproducir. Probado en API 35 con Gemini real y datos sintéticos (2026-12-24, `2f36e30b`), sin confirmar ningún borrador. Al eliminar, el nombre completo pasa al otro movimiento (3 de 3) y «No, era Libro» muestra la lista (1 de 1). Al editar, «Me equivoque de movimiento: quiero cambiar…» pasa al otro con el nombre completo (1 de 1) y pregunta con «Libro» (2 de 2). La respuesta de Gemini no se ve: no consta si la pregunta vino del ID con otro nombre o de un nombre sin ID, así que la contradicción solo está acreditada con Gemini simulado.
  - **Medio, corregido con una regla** (propietario, 2026-12-24; fallo visto con Gemini real). Con un borrador que cambia el importe de «Almuerzo sintetico», «No, era Libro sintetico» o «No, era Libro» se tomaba como un cambio de nombre (3 de 3): seguía en «Almuerzo sintetico», proponía otra descripción y perdía el importe, sin preguntar. Las instrucciones fijas a Gemini dicen ahora que «no, era X» nombra otro movimiento; no se envían más datos.
    Con ese texto, el nombre completo pasa al otro movimiento (5 de 8) o pregunta (2 de 8), pero 1 de 8 volvió a renombrar, con el importe conservado; el parcial pregunta (4 de 4). Una excepción añadida para cuentas y renombrados falló en 1 de 2 y se retiró. Renombrar, corregir el importe, corregir la cuenta y corregir el nombre nuevo de un renombrado funcionaron (1 de 1 cada uno). Si el nombre nuevo corregido coincide con el de un movimiento guardado, Gemini podría pasar a ese movimiento; sin probar. La revisión muestra el registro y no se guarda nada sin confirmar.
    Como Gemini no siempre lo cumple, la app pregunta cuál es cuando una corrección por texto pone como descripción nueva el nombre o comercio exacto de otro movimiento guardado; si la acción ya tiene respuestas, rechaza la corrección. Límites: pregunta de más, o rechaza, al renombrar a propósito por texto con un nombre que ya existe (cambiar la descripción a mano en la revisión no pregunta); mientras la pregunta está abierta, aclararlo por texto puede repetirla: hay que tocar una opción o escribir el nombre en ella; como solo ofrece 20 movimientos, puede haber que escribir el nombre de uno que ya estaba claro; no cubre un nombre parcial («Libro») como descripción nueva; y, si Gemini quitó el importe pedido, la pregunta no lo recupera; al elegir el otro, su descripción puede quedar como la escribió Gemini («cafe» por «Café»). La regla está probada con Gemini simulado, no en dispositivo.
  - **Bajo, pendiente** (previo; reproducido con las funciones puras). Mientras el asistente pregunta qué movimiento es, una categoría cuyo nombre existe en un solo tipo se enlaza sin mirar el del movimiento: «Alimentación» (gasto) puede quedar en un ingreso. No cambia importes ni saldos y la revisión la muestra.
  - **Medio, corregido** (2026-12-24). «Cambia el importe de X a 35.000» devolvía un plan vacío («El plan debe contener entre 1 y 20 operaciones.»); «Actualiza el movimiento llamado X…» funcionaba. Causa probable: Gemini no recibe los movimientos y las instrucciones no le pedían usar `targetName`. Ahora se lo piden, sin enviar más datos, y el mensaje de plan vacío dice qué escribir. En una corrección, se le pide no cambiar un movimiento del borrador por uno guardado con el mismo nombre. Las pruebas, con Gemini simulado, solo cubren las instrucciones, la búsqueda por nombre y ese mensaje. Probado en API 35 con Gemini real y datos sintéticos, sin confirmar ningún plan: la frase original funcionó 3 de 3 veces (en la versión anterior, sobre los mismos datos, volvió a fallar); también «Corrige…», «Elimina…», pasar una edición a eliminación, y corregir un alta con el nombre de un movimiento guardado, con y sin respuestas: siguió siendo un alta. Un nombre inexistente, sin ID, pregunta cuál es. Límite: depende de que Gemini siga las instrucciones; la revisión muestra el movimiento real antes de confirmar.
  - **Bajo.** En un movimiento nuevo, una corrección en la que Gemini devuelve la categoría vacía borra la ya respondida.
  - **Bajo.** Una subcategoría guardada pero inactiva se ve como «Sin subcategoría» en la revisión, aunque se conserva.
  - **Bajo.** El cambio rápido busca el plan por la cuenta del movimiento: si no coincidiera con la del plan, lo quitaría. No se encontró ningún escritor que las deje distintas.
- **Pendientes visuales, en este orden** (4.6, sin corregir):
  1. El saldo de Movimientos se corta con letra máxima (propietario, 2026-12-23: es el primero). Cambiado en el PR 2 de la 4.6C; falta comprobarlo en un dispositivo.
- Del plan original: tarjetas estáticas de Inicio, etiquetas y roles para TalkBack.
- **Escrituras y avisos encontrados antes de la 4.6, previos** (2026-12-26, sin corregir):
  - `saveSettings` guarda sus tres claves una por una, sin transacción: si falla a mitad, unas quedan nuevas y otras no. Riesgo latente: hoy cada acción cambia una sola clave.
  - `applySchema` ejecuta el DDL inicial sentencia por sentencia. Si falla, la app no abre; al cerrarla y volver a abrirla se repite sin daño (es idempotente); las migraciones versionadas van aparte y sí son atómicas.
  - La regla automática se guarda después de la categoría del movimiento, en otra escritura. Si falla, la categoría queda y la pantalla lo avisa.
  - El aviso de tarjeta pendiente se guarda después del movimiento, fuera de su transacción: si falla, el movimiento queda sin él y la pantalla lo dice.
  - En Categorías, un error al guardar se muestra en la pantalla, detrás del formulario abierto, y casi no se ve.
  - **Límite de la siembra atómica:** si falla su COMMIT, la conexión queda bloqueada y la app abre igual con ella: no lee ni guarda hasta reiniciarla. No hay datos a medias. Falta reabrir la conexión o avisar en el arranque (`AppNavigator`).
  - Una instalación cuya siembra de categorías base se cortó a mitad con una versión anterior sigue incompleta: al abrir solo se añade «Otros» si falta. No se repara, porque no se distingue de una en la que la persona borró categorías.
- **Próximo pago de Inicio (4.6A, previo):** corregido en el PR de B4 (2026-12-27): Inicio usa el extracto derivado ([DISENO_EXTRACTOS.md](DISENO_EXTRACTOS.md) §2.5). Antes: un pago hecho después del corte no actualiza el extracto anterior, que sigue «pendiente» con su importe completo (reproducido con SQLite real, 2026-12-26). Por eso Inicio muestra la fecha límite del extracto y no su importe: la fecha puede seguir saliendo después de pagar mientras quede deuda. Además, si la cuota del ciclo ya se pagó, no hay fecha hasta que se registre algo en el ciclo siguiente. Un extracto vencido tampoco se señala: pasada la fecha, Inicio muestra «Ver tarjetas» o, si el ciclo siguiente ya tiene cargos, la fecha de ese ciclo, como si no hubiera nada atrasado (esto último, por lectura). Y un ciclo guardado sin cargos puede tapar hasta su fecha límite el extracto siguiente, que sí los tiene: Inicio no da fecha (por lectura, sin reproducir).
- **Cierre de tarjeta (B3), pendientes en este orden** (propietario, 2026-12-27):
  1. **Compras en «Tarjeta por clasificar».** El aviso al cerrar se añadió en el PR 1 de la 4.6D. Avisar al cerrar una tarjeta si alguna puede ser suya: no cuentan en su deuda. Clasificar una compra en una tarjeta ya cerrada se rechaza sin escribir nada y la compra sigue por clasificar; una compra nueva para esa tarjeta también queda ahí. Crear otra tarjeta con el mismo nombre escrito sí la recoge si es la única activa con él; las parecidas piden confirmación (D-U17; SQLite real en Node, 2026-12-27).
  2. **Pagar una tarjeta con otra.** `saveManualTransaction` lo acepta y resta deuda a las dos; debería rechazarlo. Ni «Pagar tarjeta», ni el formulario de Movimientos ni el asistente llegan ahí.
  3. **Saldo a favor.** Avisar antes de cerrar: el banco podría deber ese dinero y la tarjeta deja de verse.
  4. **Error genérico en Movimientos** (previo). Si un gasto compartido rechaza el importe, la pantalla solo dice «Error guardando la transacción.», no que se cambia desde gastos compartidos.
  5. ~~**Reescribir un importe que se ve igual.**~~ Resuelto en el PR de B3 (2026-12-27): Movimientos guarda el importe que la persona escribe aunque se vea igual que el guardado (300.000,001 se muestra como 300.000); sin tocar el campo lo conserva (D5).
  6. **Pago inválido con la cuenta de origen cerrada** (por lectura). Editarlo exige elegir otra cuenta activa; eso o borrarlo cambia saldos.
  7. **Borrar un pago de una tarjeta ya cerrada** (previo, por lectura). La conciliación omite las tarjetas cerradas y esa deuda no reaparece.
  8. **Mover una compra de una tarjeta cerrada a otra** (previo; SQLite real en Node, 2026-12-28). La deuda sube en la nueva y no baja en la cerrada, por la misma causa que el punto 7.
- ~~**Reembolso en tarjeta que pasa a «Gasto».**~~ Resuelto en el PR 4 de la 4.6B (2026-12-28): empieza sin cuenta elegida y con una cuota.
- **Encontrados en la revisión del PR 4 de la 4.6B, previos, sin corregir:**
  - Al editar un movimiento antiguo sin `civil_date`, activar «Agregar hora» y quitarla pierde la hora de su marca de tiempo. No cambia el día ni los saldos.
  - Si se cierra sin guardar una transferencia con 4x1000 y luego se abre un gasto desde Suscripciones y se cambia a «Transferir», el cobro llega activado (por lectura). El formulario dice el importe.
- **Transferencias, previos encontrados en el PR 1 de la 4.6C** (SQLite real en Node, 2026-12-28):
  1. ~~**4x1000 llevado a una tarjeta o a otra cuenta, o convertido en transferencia.**~~ Resuelto en el PR 1b de la 4.6C.
  2. **4x1000 que ya se había convertido en transferencia antes del PR 1b.** Al editar o eliminar la transferencia principal, quedan filas huérfanas y la pantalla no puede borrarlas. Se evita devolviendo antes el 4x1000 a gasto.
  3. **4x1000 ya pagado en la tarjeta.** Si se editó la transferencia después, ese pago queda como saldo a favor que la app no muestra (por lectura).
  4. **4x1000 antiguo en «Tarjeta por clasificar».** Asociarlo a su tarjeta todavía lo mueve aparte de la transferencia. La deuda se corrige al editarla o eliminarla. Hoy no se puede crear uno así.
  5. **4x1000 antiguo en una tarjeta, acción rápida «Débito».** Usa la primera cuenta débito; si no es la de la transferencia, se rechaza sin escribir. Editar la transferencia lo devuelve a su cuenta.
  6. **Gasto antiguo en una tarjeta con medio «débito».** Al llevarlo a mano a otra cuenta, la deuda no baja hasta la siguiente conciliación. Vale para cualquier gasto, también el 4x1000; no se comprobó si existen filas así.
  7. **Cuenta cerrada.** Eliminar la transferencia, o cambiarle la cuenta, mueve el saldo de la cerrada, como ya pasa con un gasto. El detalle y la confirmación dicen cuál está cerrada; no se bloquea.
- **Inicio no puede reintentar la apertura de la base (4.6A):** si `openSmartFinDatabase` falla, pide cerrar y abrir la app. El reintento va en el arranque (`AppNavigator`).
- **Barra de estado en las demás pantallas (previo):** Inicio fija la suya mientras está en pantalla, como Suscripciones. Las otras siguen con la de `App.tsx`, que usa el tema del sistema y no el de la app: en oscuro, los iconos casi no se ven. Falta en cada pantalla que se migre (4.6B a 4.6E), junto con sacar el margen superior fuera del desplazamiento.
- ~~**Para la 4.6D (Tarjetas):** «Agregar cuenta» de Inicio abre Débito sin el formulario, y el carrusel de crédito no anuncia a TalkBack cuál tarjeta está seleccionada.~~ Resuelto en el PR 1 de la 4.6D.
- ~~**Tarjetas por el asistente de IA:** un día fuera de 1 a 31 se guardaba ajustado y editar conservaba los últimos dígitos inventados.~~ Resuelto en el PR 1 de la 4.6D. Queda (previo): el asistente no puede borrar un día guardado; «No aplica» conserva el anterior.
- **Arneses Android antiguos (4.6A):** `scripts/phase6*/androidHarness.js` y `scripts/androidDashboardPhase2/prepare.js` leen componentes de Inicio que ya no existen; para repetir esas campañas hay que usar su revisión. Desde B3 ocurre lo mismo con `scripts/androidPost3BPerformance/prepare.js`, que busca una línea del cierre anterior.
- **(Tarea aparte)** Tooling: `smartfin-development` no lista los hallazgos si alcanza el tope en una re-revisión.

**Backlog IA (D-U6), en este orden.** Detalle en `docs/cierre-fase3.md`:
1. **51 (hecho en 4.2B):** al editar, preguntar cuando el ID y el nombre de la cuenta se contradicen, y cuando el ID de categoría no existe. Hoy el primero usa el ID y el segundo pierde el cambio, ambos sin avisar. Los casos que `cierre-fase3.md` marca como bajos se aplazan.
2. **31 (residuo, hecho en 4.2B):** el formulario manual y el cambio rápido leen las cuotas del plan (`installment_purchases`), no de la nota (`TransactionsScreen.tsx:277`, `TransactionCard.tsx:114`, `updateTransactionQuickly.ts:69`). No se reescribe ningún dato guardado.
   **Decisión (propietario, 2026-12-23):** sin plan, la nota solo rellena el formulario, donde el valor es visible y editable; el cambio rápido nunca crea un plan a partir de la nota. Motivo: una compra de 1 cuota tampoco guarda plan (`saveManualTransaction.ts:320`), así que una nota vieja con «Cuotas: 3» en una compra pasada a 1 no se distingue de una compra antigua sin plan, y un respaldo oculto recrearía el plan de 3.
3. **45 (hecho en 4.2B):** «Sin categoría» necesita una señal explícita, distinta de «no indicado», para quitar la categoría sin que un dato ausente la borre.
   La señal es la elección del usuario en la revisión; lo que Gemini devuelve vacío cuenta como «no indicado». Pedirlo por texto («quita la categoría») no la activa.
   Límites de las correcciones por texto (bajos; la revisión muestra el resultado antes de confirmar): pedir que vuelva una subcategoría recién quitada no tiene efecto, y si Gemini devuelve una categoría concreta tras «Sin categoría», se usa esa.

**Tarea aparte (privacidad):** riesgo 6, la librería de voz escribe la transcripción del dictado en el logcat.

### D. Contraste de acciones y controles (medido el 2026-12-23, antes de corregir)

Calculado con los colores del código y `contrastRatio` (WCAG 2.x), componiendo las capas translúcidas sobre el fondo opaco de su
pantalla. En **negrita**, lo que no llega al mínimo. En un interruptor cuenta la mejor de dos parejas: pista con su fondo y
pulgar con su pista. Fuera de la tabla: controles desactivados, sombras y los brillos decorativos del tema oscuro.

| Pantalla | Elemento | Claro | Oscuro | Mínimo |
|---|---|---|---|---|
| Agregar | Tipo elegido: «Gasto», «Ingreso», «Transferir» (texto) | 5,73 | **1,50** | 4,5 |
| Agregar | Tipo sin elegir (texto) | 4,54 | 8,44 | 4,5 |
| Agregar | Tipo elegido frente a su fondo | 5,26 | 8,44 | 3 |
| Agregar | «Débito»/«Crédito» elegido (texto) | 5,73 | **1,50** | 4,5 |
| Agregar | «Débito»/«Crédito» sin elegir (texto) | 5,44 | 9,13 | 4,5 |
| Agregar | Cuotas: opción elegida (texto) | **2,03** | 7,74 | 4,5 |
| Agregar | Cuotas: opción sin elegir (texto) | 17,09 | 14,27 | 4,5 |
| Agregar | Cuotas sin intereses: opción elegida (texto) | **1,46** | 7,18 | 4,5 |
| Agregar | Cuotas sin intereses: opción elegida (borde) | **1,65** | 10,42 | 3 |
| Agregar | Interruptor (4x1000, sin intereses), apagado | **1,25** | 11,04 | 3 |
| Agregar | Interruptor (4x1000, sin intereses), encendido | **1,65** | 10,42 | 3 |
| Agregar | Opción elegida en listas (borde) | 6,29 | 10,43 | 3 |
| Agregar | Opción en listas (texto) | 13,66 | 13,63 | 4,5 |
| Agregar | «Crear categoria», «Crear banco», «Crear tarjeta» (texto) | **2,03** | 7,74 | 4,5 |
| Agregar | «Agregar hora» (texto) | 15,87 | 17,34 | 4,5 |
| Agregar | Sugerencia «Venta» (texto) | **1,42** | 9,50 | 4,5 |
| Agregar | Sugerencias restantes (texto) | 5,44 | 10,43 | 4,5 |
| Agregar | «Guardar Gasto», «Guardar Transferencia» (texto) | 5,73 | **1,50** | 4,5 |
| Agregar | «Guardar Ingreso» (texto) | 7,74 | 7,74 | 4,5 |
| Agregar | «Guardar Ingreso»: botón frente al fondo | 1,53 | 11,49 | — |
| Categorizar | «Confirmar [categoría]» (texto) | **2,03** | 7,74 | 4,5 |
| Categorizar | «Editar Detalles» (texto) | 5,44 | 9,69 | 4,5 |
| Categorizar | «Eliminar Transaccion» (texto) | 5,30 | 9,04 | 4,5 |
| Categorizar | «Crear y seleccionar» (texto) | 15,87 | 16,48 | 4,5 |
| Categorizar | «Volver a categorias rapidas» (texto) | 5,84 | 10,93 | 4,5 |
| Categorizar | Regla automática, apagada | **1,25** | 10,08 | 3 |
| Categorizar | Regla automática, encendida | 7,72 | 9,68 | 3 |
| Categorizar | Categoría rápida elegida (borde y texto) | 6,29 | 9,69 | 4,5 |
| Categorizar | Categoría rápida sin elegir (nombre) | 5,44 | 9,69 | 4,5 |
| Categorizar | Categoría rápida sin elegir (siglas, peor color) | **1,65** | 6,87 | 3 |
| Categorizar | Color elegido (borde blanco frente al fondo) | **1,10** | 18,56 | 3 |
| Movimientos | Botón «+» (texto grande) | **2,03** | 7,74 | 3 |
| Movimientos | Filtros (texto) | 17,09 | 15,74 | 4,5 |
| Movimientos | «✕» de búsqueda (texto) | 5,44 | 10,43 | 4,5 |
| Movimientos | Opción en filtros (texto) | 17,52 | 16,14 | 4,5 |
| Movimientos | Cuotas: opción elegida (texto) | **2,03** | 7,74 | 4,5 |
| Movimientos | Cuotas sin intereses: opción elegida (texto) | **1,52** | 7,84 | 4,5 |
| Movimientos | Cuotas sin intereses: opción elegida (borde) | **1,69** | 10,69 | 3 |
| Movimientos | Cuotas sin intereses: estado encendido (texto) | **1,69** | 10,69 | 4,5 |
| Movimientos | «Guardar cuotas» (texto) | **2,03** | 7,74 | 4,5 |
| Tarjetas | «Registrar pago» (abre la hoja y la confirma) (texto) | **3,41** | 4,55 | 4,5 |
| Tarjetas | «Guardar» del formulario (texto) | **3,41** | 4,55 | 4,5 |
| Tarjetas | «Guardar» del formulario abierto desde Movimientos (texto) | **2,71** | 4,55 | 4,5 |
| Tarjetas | «Eliminar Tarjeta» (texto) | 5,21 | 8,67 | 4,5 |
| Tarjetas | Botón «+» (texto grande) | 6,45 | 7,74 | 3 |
| Tarjetas | Hoja de pago: opción sin elegir (círculo) | **1,26** | **1,56** | 3 |
| Tarjetas | Hoja de pago: opción elegida (círculo) | 6,45 | 7,87 | 3 |
| Tarjetas | Agregar tarjeta del carrusel («+») | 5,23 | 10,44 | 3 |
| Tarjetas | Tarjeta elegida en el carrusel (borde) | 6,05 | 10,93 | 3 |
| Débito | «Guardar» y opción elegida (texto) | 6,45 | 7,74 | 4,5 |
| Débito | Opción sin elegir (texto) | 17,24 | 13,42 | 4,5 |
| Débito | «Modificar» (texto) | 6,35 | 8,90 | 4,5 |
| Débito | «Eliminar» (texto) | 6,22 | 8,90 | 4,5 |
| Débito | Accesos rápidos (símbolo y texto, el menor) | 5,23 | 8,90 | 4,5 |
| Inicio | «Hablar con IA» (texto) | 6,45 | **1,69** | 4,5 |
| Categorías | «Añadir Nueva Categoria», «Guardar», tipo elegido (texto) | 6,45 | 7,74 | 4,5 |
| Categorías | Tipo sin elegir y «Cancelar» (texto) | 5,58 | 9,67 | 4,5 |
| Categorías | «Editar» (texto) | 6,45 | 9,58 | 4,5 |
| Categorías | «Eliminar» (texto) | 6,45 | 9,58 | 4,5 |
| Ajustes | Interruptores (biometría, PIN, IA), apagados | **1,11** | 9,32 | 3 |
| Ajustes | Interruptores, encendidos | 6,45 | 8,90 | 3 |
| Ajustes | Tema elegido (texto) | **2,30** | 6,02 | 4,5 |
| Ajustes | Tema sin elegir (texto) | **2,94** | 9,67 | 4,5 |
| Ajustes | Botón principal (texto) | 6,45 | 7,74 | 4,5 |
| Ajustes | Botón suave (texto) | 5,45 | 5,57 | 4,5 |
| Ajustes | «Crear PIN»/«Cambiar PIN» (texto) | 6,45 | 8,90 | 4,5 |
| Ajustes | Borrar datos financieros (texto) | 5,52 | 7,13 | 4,5 |
| Acceso | «Usar huella» (texto) | 6,45 | 7,74 | 4,5 |
| Acceso | «Entrar con PIN» y «Ver» (texto, el menor) | 5,58 | 9,33 | 4,5 |
| Suscripciones | Botón principal, chip y día elegidos (texto) | 6,45 | 7,74 | 4,5 |
| Suscripciones | Botón secundario (texto) | 5,57 | 8,44 | 4,5 |
| Suscripciones | Botón de peligro (texto) | 5,45 | 8,44 | 4,5 |
| Suscripciones | Chip sin elegir (texto) | 4,81 | 8,44 | 4,5 |
| Suscripciones | Recordatorios, apagado | **1,35** | **1,76** | 3 |
| Suscripciones | Recordatorios, encendido | 6,45 | 9,67 | 3 |
| Asistente | Acciones principales (texto) | 6,45 | 7,74 | 4,5 |
| Asistente | Secundarias y opciones (texto) | 15,05 | 11,27 | 4,5 |
| Asistente | «Cancelar borrador» (texto) | 6,05 | 11,65 | 4,5 |
| Asistente | Micrófono (icono) | 5,21 | 7,74 | 3 |
| Barra inferior | Pestaña elegida (icono, peor fondo) | 4,11 | 8,37 | 3 |
| Barra inferior | Pestaña sin elegir (icono, sobre el fondo de la app) | 3,89 | 5,16 | 3 |
| Barra inferior | Pestaña sin elegir (icono, peor fondo) | 3,75 | **2,93** | 3 |
| Barra inferior | Menú «Más» (texto) | 16,07 | 13,04 | 4,5 |

**Después de corregir** (mismos colores del tema, sin literales nuevos; lo comprueba `__tests__/controlContrast.test.tsx` con los componentes reales, salvo el «+» de Movimientos, solo calculado):

| Elemento (colores usados) | Claro | Oscuro | Mínimo |
|---|---|---|---|
| Agregar, Categorizar y Movimientos: tipo, «Débito»/«Crédito» y cuotas elegidas; «Guardar…», «Crear…», «Confirmar…», «Guardar cuotas» y «+» (`background` sobre `primary`) | 5,84 | 11,49 | 4,5 |
| Agregar: interruptores 4x1000 y sin intereses, apagados (pulgar `muted` sobre pista `border`) | 4,32 | 7,32 | 3 |
| Agregar y Categorizar: interruptores encendidos (pulgar `background` sobre pista `primary`) | 5,84 | 11,49 | 3 |
| Categorizar: regla automática apagada (pulgar `muted`) | 4,32 | 6,68 | 3 |
| Agregar: sugerencia «Venta» (`text`) | 14,72 | 14,34 | 4,5 |
| Movimientos: sin intereses «Si» (`primary`) | 6,45 | 10,70 | 4,5 |
| Categorizar: color elegido (borde `text`) | 15,87 | 16,48 | 3 |
| Tarjetas: «Registrar pago» y «Guardar» (`inverseText` sobre `primary`) | 6,45 | 7,74 | 4,5 |
| Tarjetas: opción de pago sin elegir (círculo `muted`) | 5,49 | 8,90 | 3 |
| Inicio: «Hablar con IA» (`background` sobre `primary`) | 6,05 | 10,93 | 4,5 |
| Ajustes: interruptores apagados (pulgar `muted` sobre pista `border`) | 4,40 | 6,49 | 3 |
| Ajustes: interruptores encendidos (pulgar `background` sobre pista `primary`) | 6,09 | 10,93 | 3 |
| Ajustes: tema elegido (sobre `background`) | 5,17 | 7,02 | 4,5 |
| Ajustes: tema sin elegir (sobre `background`) | 5,26 | 10,93 | 4,5 |
| Suscripciones: recordatorios apagados (pulgar `muted`) | 4,11 | 5,47 | 3 |
| Suscripciones: recordatorios encendidos (pulgar `background`) | 6,05 | 10,93 | 3 |

Quedan por debajo del mínimo, sin corregir en esta etapa:
- **Siglas de la categoría rápida sin elegir, en claro (1,65):** llevan el color de la categoría, elegido por la persona, o el de respaldo de `quickCategorySpecs` (no son del tema). El nombre de al lado sí cumple (5,44) e identifica la opción. Corregirlo exige rediseñar la ficha: 4.6.
- **Icono sin elegir de la barra inferior, en oscuro (2,93):** solo si detrás hubiera blanco puro; sobre el fondo de la app da 5,16. La barra se rediseña en 4.5.
- **Verde `tertiary` de Movimientos en claro (≈1,5–1,7):** saldo e importes de ingreso. También el «+» del importe (`AddTransactionModal.tsx:347`) y el importe de `CategorizationModal.tsx:263`. Es texto, no acción ni control, y exige cambiar el valor del token. Decidido en 4.4A: `#00693a`; llega a estas pantallas al migrarlas en 4.6.

## 8. Prueba manual (datos sintéticos)

1. Instalar limpio: se entiende qué hacer sin ayuda.
2. Registrar un gasto, un ingreso, una transferencia y una compra a cuotas; saldos y deuda correctos.
3. Pagar una tarjeta: «Registrar pago» visible con y sin teclado.
4. Botón atrás en cada pantalla y modal.
5. Claro y oscuro; letra y pantalla al máximo; TalkBack en Inicio, Agregar y Tarjetas.
6. «Reducir transparencia» activado: todo se lee y no queda blur.
7. Scroll largo en Movimientos sin tirones.
8. Prueba de facilidad: una persona que no conozca la app hace los pasos 2 y 3 sin ayuda; anotar dónde duda.

## 9. Tablero

| Etapa | Estado | Rama / commit | Notas |
|---|---|---|---|
| 4.0A Investigación | Hecha (2026-12-23) | `fase-4` | `INVESTIGACION.md`. Sin MCP nuevo (D-U8, aprobada); 4 ajustes de 4.0B aprobados |
| 4.0B Tooling | Fusionada (2026-12-23) | PR #18, `986dd99` | Criterio de `design-reviewer`, sin plugins ni memoria: detectó los 3 defectos sembrados y rechazó ese caso (1 de 1). **Pendiente**: el caso correcto no obtuvo `approved`, sino `approved_with_conditions` (2 de 2), por un riesgo potencial `medium` que depende de código que no veía; ningún defecto confirmado `medium` o superior. Se calibra en 4.1 con capturas reales. `/smartfin-design` y `smartfin-design-validation` no se han ejecutado con capturas reales: pasan a 4.1 |
| 4.1 Línea base y diseño | Hecha (2026-12-23); dirección A elegida (D-U9). Fusión autorizada con la CI en verde | PR #19 | [LINEA_BASE.md](LINEA_BASE.md): tres pendientes suben a alta (§7.A). Sin comprobar: TalkBack, teléfono y riesgos de IA 31, 45 y 51 |
| 4.2A1 Altas | Fusionada (2026-12-23) | PR #20, `74c3f382`. `fase-4-2a1-altas`: `4af16d8e`, `261051b3`, `6ad9df96`, `fa3c95d5` | Los cuatro fallos corregidos, con prueba previa en rojo y antes/después en API 35. Regla del punto aprobada: al final del texto vale como coma; en medio se ignora; un tercer decimal se ve y se rechaza. Límites: pegar un importe con punto sobre otro ya escrito puede leerse como miles (`150.5` sobre `150` → 1.505); una tilde distinta es otro comercio. Tema claro comprobado: funciona, con cuatro contrastes previos que pasan a la 4.2A2. Sin comprobar: TalkBack y teléfono |
| 4.2A2 Centavos, tasa y periodo | Fusionada (2026-12-23) | PR #21, `34d1ff26`. `fase-4-2a2-cambios`: un commit por punto | Tasa vacía sin migración, periodo por ciclo, centavos en toda la app, contraste (§7.D) y nota del 4x1000. Cada punto con prueba previa en rojo. Cuatro revisores: 1 aprobado y 3 con condiciones; los defectos de la etapa se corrigieron salvo los anotados en §7.C. API 35 en ambos temas y con letra máxima. Sin comprobar: TalkBack y teléfono |
| 4.2B IA | Fusionada (2026-12-25) | PR #22, `760755ed`. `fase-4-2b-ia`: `ee488a7b` (51), `b2db4be5` (31), `8047f5ee` (45), `5711041f` (`paymentMethod`), `dee5131e` (tasa); revisión: `5339ee28`, `831a5d43`; hallazgos previos que pidió el propietario: `f2bda878` (tasa «0.125»), `e1943dfe` y `d6f97c77` (regla de correcciones, sustituye a la anterior) | Cada punto con prueba previa en rojo. Cinco revisores, todos con condiciones: se corrigieron los defectos de la etapa y lo previo está en §7.C. API 35 sin red: cuotas con y sin plan, nota contradictoria, selector y formulario. Con `d6f97c77` se repitió en API 35: arranque, lista, cuotas 6x y 1x, detalle y asistente desactivado. Sin comprobar: respuestas del asistente en dispositivo (necesitan red), registros antiguos sin `paymentMethod` en dispositivo, TalkBack y teléfono |
| 4.3 Spike glass | Hecha (2026-12-25); D-U4 = A | `spike/fase-4-3-glass` (local, no se fusiona) | Resultado en la etapa 4.3 de este plan. Datos crudos en `artifacts/design/2026-12-25-4-3-glass/` (ignorado por Git) |
| 4.4A Tokens | Fusionada (2026-12-25) | PR #25, `55ba029a`. `fase-4-4a-tokens` | Paleta, tipografía, forma, espaciado y movimiento, con D-U3 aprobada. Sin comprobar en dispositivo: ninguna pantalla los usa |
| 4.4B Componentes | Fusionada (2026-12-25) | PR #26, `8589e646` (`fase-4-4b1-base`), PR #27, `ce06368c` (`fase-4-4b2-dinero`) y PR #28, `c4638937` (`fase-4-4b3-superficies`) | Tres PRs apilados. Sin comprobar en dispositivo: ninguna pantalla los usa |
| 4.5 Navegación | Fusionada (2026-12-25) | PR #30, `b9d23656` (`fase-4-5a-pila`), PR #31, `5efa5d1b` (`fase-4-5b-borradores`), PR #32, `c4b5f6c5` (`fase-4-5c-barra`) y PR #33, `71b8415a` (`fase-4-5d-agregar`) | Cuatro PRs apilados. Un COMMIT cuya respuesta se pierde permitía duplicar una suscripción: confirmado en API 35 y corregido con un bloqueo común a toda la app. Recorrido con build release en API 24 (letra 1,3), 35 (letra 2,0) y 36 (letra 2,0, gesto y tres botones), en oscuro y claro (en API 36 solo oscuro). Frames en API 35, mediana de tres rondas, main frente a la pila: p50 32 y 32 ms, p90 38 y 40 ms, p95 42 y 42 ms, saltos 11,6 % y 11,6 %. Defecto previo anotado, sin corregir: en API 24 el teclado no siempre se abre al tocar el importe (main 7 de 24, pila 5 de 24). El otro, borrar una categoría con varias sentencias sin transacción, se corrigió antes de la 4.6 (PR #34, `9cec14af`), igual que la siembra de categorías base, también por partes (PR #35, `11c6a122`). Sin comprobar: TalkBack y teléfono |
| 4.6A Inicio | Fusionada (2026-12-26) | PR #36, `69b522c6` (`fase-4-6a-inicio`) | API 24 y 35, claro y oscuro, letra normal y máxima. Sin hacer: TalkBack y teléfono |
| 4.6B Agregar movimiento | Fusionada (2026-12-28) | PR #47, `885dfd57`; PR #48, `3fed8f2e`; PR #49, `69a56975`; PR #50, `d04d3680`; PR #51, `45f4bc66`, y PR #52 hacia `main`, `ad6b52f1` | Cuatro PRs: valores iniciales, hoja e importe, categoría y «Pagas con», y el resto. PR 2 y hoja de D-U17 comprobados en el Honor, con TalkBack. TalkBack comprobado también en los PR 3 y 4; la edición en el teléfono, sin comprobar |
| 4.6C Movimientos | Fusionada (2026-12-29) | PR #53, `f8cdcafd`; PR #54, `ec5e52ad`; PR #55, `9f64a108`; PR #56, `b4c89c42`; PR #57, `13f80b00`, y PR #58 hacia `main`, `ed2ed0f4` | Cinco PRs: defectos, 4x1000, cabecera y filtros, fila, y detalle. Detalle comprobado en el Honor. D-U18, en el PR #59, comprobada en el Honor (oscuro, letra máxima y foco de TalkBack) |
| 4.6D Tarjetas | Fusionada (2026-12-29) | PR #60, `d77eeed0`; PR #61, `1e56b52e`; PR #63, `f0dce0d0`; PR #64, `b214650c`; PR #65, `e535e576`, y PR #66 hacia `main`, `6dae03d7` | PR 2 a PR 5 comprobados en el Honor; PR 1, sin comprobar en un dispositivo. **Sin comprobar: TalkBack y frames**; van en la sesión final de la 4.6E |
| 4.6E Pantallas | En curso | PR #67, `093eae6b`; PR #69, `4b87b659`; PR #70, `72fa6332`; PR #71, `11fcaad4`; PR #72 (5a), `1a404d61`; PR #73 (5b), `6980b02e` | Doce PRs hacia `fase-4-6e-integracion`. PR 1 a PR 4, comprobados en el Honor con TalkBack y letra máxima; sin frames |
| 4.7 Cierre | Pendiente | | |
