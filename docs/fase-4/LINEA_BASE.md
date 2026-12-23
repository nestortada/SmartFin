# Fase 4 · Línea base y diseño objetivo (etapa 4.1)

**2026-12-23.** Solo lectura: no se corrigió ningún defecto. Código de `986dd99` (`src/` y `android/` idénticos).
APK `com.smartfin.prueba` 1.0 (1), release, solo x86_64, 20.658.594 bytes, compilado de `b42e297` con JDK 17. Emulador API 35, 1080×2400, 420 dpi.
Datos sintéticos: 32 movimientos, 4 cuentas y 2 suscripciones; para los frames, 1.000 movimientos en 183 días.
Capturas (86) en `artifacts/design/2026-12-23-linea-base/`, maquetas en `artifacts/design/propuestas/` y scripts en `../SmartFin-design-tools/`, todo fuera de Git.

`/verificar` en `main`: todo en verde (typecheck, lint sin errores y con 9 advertencias, skills, hooks 362/362, Jest 2.623 aprobadas y 14 omitidas, reproducciones 6/6).

## 1. Hallazgos por severidad

**[C]** visto en captura · **[L]** confirmado leyendo el código · **★** no estaba en el plan.

### Alta: puede dar un dato falso o impide terminar

| Hallazgo | Evidencia |
|---|---|
| Al escribir `1500.75` el importe queda en **150.075** (no se llegó a guardar). El teclado ofrece «.» y la app lo descarta. En el plan era media; propongo subirlo | [C] `agregar-teclado-*`, `pago-teclado-*`; `copAmountInput.ts:4` |
| El carrusel de débito enseña «Cuenta nómina» y Modificar abre «Ahorro viaje». Eliminar usa la misma selección | [C] `c7-debito-*`; `DebitCardsScreen.tsx:206` |
| Pago de tarjeta con letra máxima: la hoja no se desplaza y «Registrar pago» es inalcanzable. Con letra normal lo tapa el teclado, no la barra | [C] `pago-*-max`; `CreditCardPayment.tsx:90,331` |
| Tarjeta sin tasa: el formulario enseña 39,29 % como dato y la simulación calcula intereses con ella; al guardar quedaría registrada | [C] `c7-credito-editar`; `getCreditCardsOverview.ts:261` |
| ★ «Guardar regla automática» viene activada: cambia la categoría de **todo el historial** de ese comercio y la regla guardada no la lee nadie | [L] `TransactionsScreen.tsx:427`; `CategorizationModal.tsx:93` |
| ★ Se inventan los 4 dígitos de débito y, si faltan, los de crédito, que el formulario precarga y guarda | [C] débito, [L] crédito; `getDebitCardsOverview.ts:219`, `creditCardFormatters.ts:30,135` |
| ★ Contraste: botón Guardar en oscuro 1,51:1; saldo en claro 1,54:1; categorías en claro 1,55:1; «+» en claro 2,04:1 (mínimo 4,5, o 3 en iconos) | [C]; `AddTransactionModal.tsx:753`, `transactionsTheme.ts:26` |
| ★ Letra máxima: título de Inicio letra a letra, importes partidos («$ 9.945.73 / 0»), saldo de Movimientos cortado en «$ 1» | [C] `*-max`; `DashboardHeader.tsx:99`, `TransactionsScreen.tsx:1173` |
| ★ Inicio, Movimientos y Débito enseñan `$ 0` o «no hay» mientras cargan o si fallan | [L] `useDashboardSummary.ts:27`, `useDebitCardsOverview.ts:17` |
| Atrás del sistema cierra la app en vez de volver | [C] probado en Tarjetas; `BackHandler` solo en Suscripciones |

### Media

- «Movimientos del periodo» de Visa mezcla octubre, noviembre y diciembre cuando no hay extracto pendiente [C] (`getStatementTransactions`).
- «Presupuestos» y «Patrimonio» no hacen nada [C]. ★ El «+» tapa «Ajustes» en el menú Más y le quita el toque [C].
- ★ En oscuro, los iconos de la barra de estado son negros sobre negro (1,08:1): usan el tema del sistema, no el de la app [C] (`App.tsx:31`).
- ★ Un pago de tarjeta se titula «Gasto detectado», y la app habla de «nuestra IA local», que no existe [C] (`CategorizationModal.tsx:258,276`).
- ★ La fecha elegida vuelve a hoy al pasar por el formulario de tarjeta [L] (`TransactionsScreen.tsx:156`).
- ★ Errores ocultos: categorizar falla en silencio, el PIN parece guardado si falla y los errores de Ajustes salen dentro de «Respaldo» [L].
- ★ Simulación de pago: «36 meses» cuando la deuda no se puede liquidar. ★ El anillo de cupo dibuja medio círculo para 38 % [L].
- ★ Interruptores (1,11:1) y selector de tema (2,30:1) casi invisibles en claro [C].
- Iconos como caracteres y sin etiqueta visible [C]. Accesibilidad: 16 de 22 controles de Movimientos y 9 de 13 de Agregar no tienen rol; 11 y 10, respectivamente, miden menos de 48 dp.
- Un mismo importe aparece como `$ 154.320,5` y `$ 154.321`; saldos y cupo se redondean [C].

### Baja

Cuentas de origen sin banco [C] · pago parcial sin sugerir la deuda total [C] · ★ «topUp» en crudo [C] · ★ «LOCK» e icono roto en Guardar Tarjeta [C] · ★ versión «v2.4.0 (Build 8291)» falsa [C] · ★ «Ver todas», «Adjuntar Recibo», «!», «?» y «=» sin acción [L] · tildes ausentes [C] · tarjetas estáticas de Inicio [C] · «Deudas» e «Inversiones» no se ven en Categorías [C] · 10,005 se enseña como 10,01 sin aviso [L] · «Error guardando la transacción.» [L] · prefijo de `notes` [L] · mojibake en la nota del 4x1000 y en `FilterModals.tsx:260`, que impide marcar «Crédito» [L] · sin `AccessibilityInfo` [L].

### Estado de lo heredado

Los hallazgos 1 a 6 de §1 siguen vigentes: 308 literales hex, 65 distintos, y 152 `rgb()/rgba()`. El 7 ya se resolvió con D-U2.
De §7, A, B y C están **confirmados**, con un matiz en A: tapa el teclado, no la barra. **No comprobado:** riesgos de IA 31, 45 y 51 (requieren clave de Gemini).

## 2. Métricas de scroll

Release, tema oscuro, 1.000 movimientos. Recorrido: 6 gestos arriba y 6 abajo (1.200 px en 250 ms, con 0,7 s entre ellos).

| Pantalla | Janky (3 repeticiones) | Mediana | `p95` (3 repeticiones) | Mediana |
|---|---|---|---|---|
| Inicio | 24,5 / 29,9 / 33,1 % | **29,9 %** | 48 / 48 / 48 ms | **48 ms** |
| Movimientos | 20,9 / 28,2 / 26,1 % | **26,1 %** | 53 / 61 / 57 ms | **57 ms** |

Solo sirven para comparar en este mismo emulador. La variación entre repeticiones (hasta 9 puntos y 8 ms) supera el umbral de +2 del plan: aceptar 4.7 con ese umbral exige un teléfono autorizado.

## 3. Calibración de `design-reviewer`

`/smartfin-design audit`, 2 tandas de 12 capturas: 59 hallazgos de `design-reviewer` y 16 de `code-quality-reviewer`. Los contrasté con el código o las capturas.

- **Falsos positivos:** ninguno en `design-reviewer`; uno acierta a medias (el FAB no llega a tapar el último importe) y dos potenciales quedan sin comprobar. `code-quality-reviewer` tuvo 1: el teclado del emulador sí permite escribir la coma.
- **No vio, con la captura delante:** la barra de estado negra, la tasa de 39,29 % inventada, que Modificar use otra cuenta, «Gasto detectado» en un pago y «IA local».
- **No podía verlo:** el error del punto decimal, Atrás y el periodo de Visa exigen usar la app.
- **Severidad:** razonable. Marcó crítico un contraste de 1,51:1, que aquí es alto. Repitió 2 hallazgos entre tandas.
- **Propuesta (no aplicada):** pedirle que revise la barra del sistema y que compare cada dato mostrado con su origen.

## 4. Direcciones visuales

Las tres respetan D-U5, cifras tabulares (Manrope las incluye), contenido opaco y glass solo en la barra. Hoy, registrar un gasto desde Inicio cuesta 3 toques, pero con categoría y cuenta puestas por orden alfabético; corregir ambas sube a 7.

| | A · Saldo claro | B · Lo que sigue | C · Libro de cuentas |
|---|---|---|---|
| Idea | Cuánto hay, luego cuánto se debe | Qué pagar y cuándo; repetir gastos frecuentes | Tienes − debes = te queda; sin tarjetas |
| Toques por gasto* | 3 | 3; 2 desde un frecuente | 3, más saltos entre huecos |
| Contraste mínimo claro / oscuro | 5,15 / 6,40 | 5,89 / 6,43 | 5,99 / 6,17 |
| Coste | **Bajo:** datos que Inicio ya tiene, más el próximo pago | **Medio-alto:** agenda y frecuentes son lógica nueva | **Medio:** el formulario en frase es un componente a medida |
| Riesgos | Es la menos distinta | Más alcance; una agenda vacía deja Inicio pobre | Frase difícil con letra máxima y TalkBack; «Te queda» exige definir préstamos |

\* Sin contar importe y descripción: Agregar, categoría, Guardar. Suponen proponer la última cuenta usada, un comportamiento nuevo que debes aprobar.

**Recomiendo A.** Responde a los tres objetivos del plan con el menor cambio y sus bloques aguantan mejor la letra grande. De B tomaría la rejilla de categorías, que enseña ocho sin desplazarse.

**Ajustes tras elegir A (2026-12-23).** `propuesta-a` incluye D-U9 y los centavos; `propuesta-a-max` es la misma con letra 2,0 y 320 dp. Una comprobación automática no encontró textos cortados ni controles menores de 48 dp (el carrusel de filtros se desplaza a propósito). Es HTML: falta repetirlo en la app. Lo que enseñó, para 4.4 a 4.6:
- El importe grande debe encoger hasta caber: `$ 114.421.650,50` baja de 41 a 32 px con letra máxima.
- Con letra máxima no caben los nombres en la barra: quedan solo iconos, con etiqueta para TalkBack.
- Con letra máxima y teclado abierto hay que desplazarse para llegar a «Guardar gasto».
- Una categoría de «Más» cuesta 4 toques: el objetivo de 3 se cumple solo con las que están a la vista.

## 5. No comprobado

TalkBack (requiere una persona) · teléfono y API 24 · Débito, Ajustes, Categorías y formulario de tarjeta con letra máxima · estados de carga y error en pantalla · asistente de IA activado · PIN y biometría · navegación de 3 botones.
