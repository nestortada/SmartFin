# Diseño: extractos de tarjeta derivados de los movimientos (opción B)

Estado: **aprobado por el propietario** (2026-12-26), con las condiciones de §8. B1 está en `main`; B2 (Tarjetas), B3
(cierre) y B4 (Inicio) van en la rama `fase-4-extractos-integracion`. Falta medir B4 en el Honor.
Las cifras salen de un prototipo con SQLite real en Node y datos sintéticos, no de Android.

## 1. Reglas aprobadas

1. El extracto se calcula al leer, a partir de los movimientos. No se lee la fila guardada.
2. Un pago cubre primero el extracto más antiguo con saldo.
3. El sobrante reduce el ciclo abierto en que se hizo el pago. Lo que lo exceda baja la deuda y las cuotas futuras desde el último mes (§1.1),
   sin adelantar las próximas.
4. Una compra del día del corte entra en el ciclo que cierra, también a cuotas y también si es antigua.
5. Inicio tiene una línea «Vencido» con tarjeta y fecha.
6. Se conservan C-1 (los extractos nunca suman más que la deuda), D4 → B (un plan liquidado no cobra más), D7 y D-B.

### 1.1 Excedente con varios planes (elegida por el propietario, 2026-12-26)

Un pago cubre lo vencido, lo pendiente y el ciclo abierto en que se hizo, en ese orden. Lo que sobra (el excedente) baja cuotas futuras
desde el **último mes hacia atrás**, y solo de compras que existían en la fecha del pago. Dentro del mismo mes baja primero la compra más
reciente.

Ejemplo: nevera de 300.000 en 3 cuotas (11 oct) y televisor de 600.000 en 6 cuotas (12 oct); pago de 500.000 el 25 oct. Octubre y
noviembre suman 400.000 y quedan pagados; sobran 100.000 y la deuda es 400.000.

| | Dic | Ene | Feb | Mar | Suma |
|---|---|---|---|---|---|
| Sin repartir el excedente | 200.000 | 100.000 | 100.000 | 100.000 | 500.000 |
| **Regla elegida** | 200.000 | 100.000 | 100.000 | 0 | 400.000 |

Se descartaron empezar por la compra más antigua y repartir en proporción: las dos rebajaban ya diciembre.

**Mismo día:** las compras cuentan antes que los pagos; entre compras, por hora y, si no la hay o es igual, por identificador.

**Saldo a favor:** si un pago supera toda la deuda de ese día (por ejemplo, se borró la compra que cubría), el extracto sigue la deuda. Es
la única excepción a «no reducir compras posteriores». Se consume con la primera compra posterior y, si es a cuotas, desde su última
cuota. Ejemplo: pago de 300.000 (15 oct) sin compras previas y compra de 400.000 en 4 cuotas (1 nov): deuda 100.000, que queda en la
primera cuota (nov); feb, ene y dic quedan en 0.

## 2. Una sola función

`deriveCardStatements({ card, purchases, payments, installments, today })`, pura, en `creditCards/useCases/`. Devuelve los ciclos con corte,
fecha límite, cargos por compra, saldo y estado: `open` (sin cerrar), `due` (cerrado, por pagar), `overdue` (fecha pasada con saldo),
`paid` o `future` (cuotas de ciclos que aún no empiezan).

1. Reparte cada compra o cuota en su ciclo, una sola vez, con el motor actual y `closingDayPurchasePolicy: 'closingCycle'`.
2. Recorre los movimientos por fecha y aplica cada pago según §1 y §1.1. Así los saldos suman siempre la deuda, y C-1 y D4 → B se cumplen
   sin un recorte aparte.
3. `unscheduledCents` es la deuda de los planes que el motor no puede programar (por ejemplo, sin día de corte): conservan la regla
   heredada, una sola cuota en el ciclo de la compra, y el resto no pertenece a ningún ciclo.

`remainingByDueDate` suma lo pendiente por fecha límite, porque dos ciclos pueden compartirla.

Todo en centavos enteros. Si un importe es negativo o no es exacto al centavo, o una fecha no es válida, la función no da resultado y quien la llame conserva el cálculo anterior.

| Consumidor | Antes | Con B |
|---|---|---|
| Inicio | Fila guardada con la fecha futura más próxima, sin importe | Línea «Vencido» si hay algo atrasado (§4.1) y, debajo, el próximo pago: fecha e importe |
| Tarjetas | La misma fila; importe, pago mínimo y periodo salen de ella | El mismo extracto que Inicio y, si hay más, los demás con saldo |
| Cierre (pantalla y asistente) | Deuda 0, cupo 0 y fila sin saldo | Solo la deuda exacta de los movimientos (§2.4). Con deuda 0 ningún extracto tiene saldo |

**Sin migración ni reescritura.** La conciliación sigue escribiendo la fila del ciclo de hoy, como ahora, pero nadie la lee para mostrar ni
para cerrar, salvo el respaldo de §2.1. Así se puede volver atrás sin tocar datos. Dejar de escribirla sería otra decisión.

### 2.1 Respaldo (B2)

Tarjetas usa el extracto derivado solo si la función da resultado y su deuda es igual a la guardada, al centavo. Si no, dice «No se pudo
calcular el extracto» y avisa de que puede haber pagos vencidos: nunca se presenta como si no los hubiera, y no simula el pago mínimo.
El periodo y sus movimientos salen entonces de la fila guardada, como antes.

### 2.2 Cuotas sin fecha (B2)

`unscheduledCents > 0` se muestra como «Cuotas sin fecha», aparte de lo vencido y de lo que está por pagar, y nunca junto a «Nada por
pagar». No entra en el pago mínimo. Si falta el día de corte, sugiere configurarlo.

### 2.3 Periodo mostrado (B2)

«Movimientos del periodo» usa el ciclo de «Por pagar»; si dos ciclos comparten esa fecha límite, los dos. Si no hay nada por pagar, usa el
ciclo abierto, también cuando hay vencidos. Las compras a cuotas muestran «Cuota N de M» y el importe cobrado en ese periodo.

### 2.4 Cierre (B3)

Después de conciliar, y en la misma transacción, la tarjeta se cierra si:

1. ningún importe de sus compras y pagos es negativo ni inexacto al centavo;
2. la suma de compras y la de pagos son exactas (`sumExactCopCents`);
3. la deuda es 0.

- La fila guardada del extracto ya no decide. Un rechazo revierte todo, también la conciliación.
- No usa `deriveCardStatements`: una fecha ilegible o una cuota guardada inexacta no cambian la deuda y no bloquean.
- Si falla un importe, el mensaje nombra uno (normalmente el más reciente) y cuántos más hay. El mensaje del total solo sale si todos los importes son
  válidos: por encima de unos 90 billones la suma puede perder un centavo y dar deuda 0 sin serlo.
- Un saldo a favor no bloquea. Una deuda guardada sin movimientos tampoco: la conciliación la deja en 0.

### 2.5 Inicio (B4)

- **Mismas cifras que Tarjetas:** las dos pantallas usan `deriveCardSummary`, con la salvaguarda de §2.1. Inicio suma las tarjetas en
  `summarizeHomeCards`: vencido, fecha más próxima (si varias la comparten, una sola línea con el total), cuotas sin fecha y tarjetas sin calcular.
- **Dos tiempos:** primero saldos, deuda y mes; después lo que se debe por fecha. La segunda carga lee deuda, planes y movimientos en un solo
  turno de la base, así que ningún guardado cae en medio.
- **Un guardado entre las dos cargas** (por ejemplo, un pago) cambia la revisión de los datos, y se leen de nuevo las dos. Lo que se debe por
  fecha se retira al llegar una deuda nueva: nunca se ven juntas cifras de momentos distintos.
- **Si falla solo la segunda carga**, los saldos se quedan y dice «No se pudieron calcular tus pagos».
- **Límite: deuda guardada 0.** Inicio no lee los movimientos de una tarjeta con deuda guardada 0, para no cargar toda su historia. Si esos
  movimientos no dan 0 (por ejemplo, un importe con más de dos decimales), Tarjetas dice «No se pudo calcular el extracto» e Inicio no avisa.
  La siguiente conciliación de la tarjeta corrige la deuda guardada si los importes son válidos.

## 3. Ejemplos

Corte 20, pago 5. Todos los importes en COP. «—» es sin dato o nada pendiente.

| # | Caso y día en que se mira | Deuda | Inicio hoy | Tarjetas hoy | Con B |
|---|---|---|---|---|---|
| 1 | Compra 300.000 (11 oct), pago 100.000 **antes del corte** (15 oct). 26 oct | 200.000 | 5 nov | 200.000 | 200.000, 5 nov. Sin cambio |
| 2 | La misma, pagada entera antes del corte. 26 oct | 0 | — | — | —. Sin cambio |
| 3 | La misma, 100.000 **después del corte** (25 oct). 26 oct | 200.000 | 5 nov | 300.000 | **200.000**, 5 nov |
| 4 | La misma, pagada entera después del corte: **deuda cero**. 26 oct | 0 | — | 300.000 y no deja cerrar | **—** y deja cerrar |
| 5 | 300.000 (11 oct) y 150.000 (23 oct), pago 400.000 (25 oct): **excedente** de 100.000. 10 nov | 50.000 | — | 300.000 de octubre | **50.000**, 5 dic |
| 6 | 600.000 en **6 cuotas** (11 oct), pago 250.000 (25 oct): cubre 100.000 de octubre y 100.000 de noviembre; 50.000 solo bajan la deuda. 26 oct | 350.000 | 5 nov | 100.000 de octubre | **—** hasta el corte del 20 dic |
| 6b | El mismo, sin más pagos. 26 nov | 350.000 | — | 100.000 de octubre | **100.000**, 5 ene |
| 6c | El mismo. 26 mar 2027 | 350.000 | — | 100.000 de octubre | **300.000 vencidos** (dic, ene, feb) y **50.000**, 5 abr: el excedente se nota en la última cuota |
| 7 | 600.000 en 6 cuotas, 100.000 después de cada corte. 25 dic | 300.000 | — | 100.000 de octubre | **100.000**, 5 feb |
| 8 | 300.000 sin pagar y compra de 50.000 (10 nov): **vencido**. 10 nov | 350.000 | 5 dic | 50.000 | **300.000 vencidos** (5 nov) y 50.000, 5 dic |
| 9 | El 8 con pago de 320.000 (12 nov). 12 nov | 30.000 | — | 300.000 de octubre | **30.000**, 5 dic |
| 10 | 600.000 en 6 cuotas, 100.000 el 15 oct, sin más registros. 25 dic | 500.000 | — | — | **100.000 vencidos** (5 dic), 100.000 (5 ene) y 100.000 (5 feb) |
| 11 | 600.000 en 6 cuotas comprados **el día del corte** (20 oct). 25 nov | 600.000 | — | 100.000 de octubre y ninguna cuota más | **100.000 vencidos** (5 nov), 100.000 (5 dic) y 100.000 (5 ene) |
| 12 | Ciclo sin cargos y compra de 80.000 (25 nov). 25 nov | 80.000 | — | 0 | **80.000**, 5 ene |
| 13 | C-1: dos compras de 300.000 en 6 cuotas, pago 550.000 el mismo ciclo. 11 nov | 50.000 | — | — | **50.000**, 5 dic |
| 14 | 600.000 en 6 cuotas, 300.000 pagados el 15 oct, compra de 50.000 el 11 mar. 15 mar 2027 | 350.000 | 5 abr | 150.000 de marzo | **300.000 vencidos** (nov, dic, ene) y **50.000** en marzo |

## 4. Qué cambia a la vista

- **Inicio:** aparece el importe; aparecen vencidos que hoy no se ven; la fecha desaparece al pagar.
- **Tarjetas:** cambian el extracto mostrado, su importe, el pago mínimo, la simulación y «Movimientos del periodo», que siguen a ese extracto.
- **Cierre:** una tarjeta sin deuda se puede cerrar aunque el pago fuera posterior al corte o quede saldo a favor. Deja de poder cerrarse
  si algún importe no es válido (§2.4).
- **No cambia:** deuda, cupo, saldos, patrimonio, ingresos, gastos, avance de cuotas, historial, respaldo ni lo que recibe Gemini.
- **Efecto inmediato:** al actualizar, los usuarios con extractos atrasados verán vencidos de golpe. Es el estado real según sus registros,
  pero quien no registró pagos antiguos verá muchos ciclos vencidos sumados en esa línea.
- **Compras antiguas del día del corte:** aparecen las cuotas que nunca se cobraron (ejemplo 11). La deuda ya las incluía.

### 4.1 Línea «Vencido» de Inicio (propuesta de detalle)

Para varias tarjetas la sustituye la condición de §8, que es lo que hace B4.

Muestra la tarjeta, la fecha límite **más antigua** sin cubrir y la suma vencida de esa tarjeta. Si hay varias tarjetas vencidas, la de
fecha más antigua y «y N más»; el detalle está en Tarjetas. Con las cifras de §3, para una tarjeta Visa:

| # | Línea «Vencido» | Próximo pago |
|---|---|---|
| 6c | Visa, desde el 5 ene: 300.000 | 5 abr: 50.000 |
| 8 | Visa, desde el 5 nov: 300.000 | 5 dic: 50.000 |
| 10 | Visa, desde el 5 dic: 100.000 | 5 ene: 100.000 |
| 11 | Visa, desde el 5 nov: 100.000 | 5 dic: 100.000 |
| 14 | Visa, desde el 5 dic: 300.000 | 5 abr: 50.000 |

## 5. Pruebas

- **Los 16 ejemplos** con SQLite real: cifras de §3 y suma igual a la deuda guardada. Pasa. Saldos y patrimonio idénticos se comprueban en
  B2 a B4, con los consumidores: la función de B1 no recibe la base.
- **200 historias aleatorias** con semilla fija y cortes 1 a 31, en `__tests__/deriveCardStatements.test.ts` (B1): vencido + pendiente +
  futuro = deuda en varias fechas, una compra posterior al pago se debe entera y el orden de entrada no cambia nada. Pasa.
- Base de regresión fuera de Git: `C:\Users\nesto\Proyectos\SmartFin-extractos-regresion` (62 pruebas). Entra en `__tests__/` con cada PR.
- Se ampliarán: compras canceladas y varias tarjetas, con los consumidores.
- Las pruebas que hoy fijan el comportamiento anterior (`creditCardStatementsPhase1a2`, `homeScreen`, `creditCardPeriod`, cierre 1b)
  necesitarán expectativas nuevas. Se listarán una a una para aprobarlas antes de tocarlas.

## 6. Rendimiento de Inicio

Medido en Node con historias repartidas (mediana de 8 lecturas, dos tarjetas, una de cada tres compras a cuotas):

| Movimientos | Inicio hoy | Leer compras y pagos | Leer planes | Calcular |
|---|---|---|---|---|
| 1.000 (6 meses) | 2 ms | 1 ms | 0 ms | 1 ms |
| 10.000 (5 años) | 3 ms | 9 ms | 1 ms | 7 ms |
| 100.000 (50 años) | 13 ms | 116 ms | 9 ms | 72 ms |

Con una historia más exigente (los 10.000 en una sola tarjeta y planes de hasta 36 cuotas), calcular tarda unos 170 ms en Node, igual que
el prototipo. En un teléfono será bastante más; no está medido. Plan, en orden:

1. No leer movimientos de tarjetas con deuda 0.
2. Mostrar saldos y patrimonio primero, y el próximo pago cuando esté listo. No retrasa las cifras principales.
3. Medir en Android con build release, 10.000 y 100.000. Límite propuesto: 300 ms añadidos con 10.000 movimientos.
4. Solo si no se cumple: un índice para compras y pagos de tarjeta. Es una migración y pediría aprobación aparte.

Se descarta guardar el resultado: volvería a haber una copia que puede quedar desactualizada, que es el defecto actual.

## 7. PRs, de unas 300 líneas cada uno

| PR | Contenido | Visible |
|---|---|---|
| B1 | Función pura y sus pruebas, sin consumidores | No |
| B2 | Tarjetas: extracto, importe, mínimo, periodo y vencido | Sí |
| B3 | Cierre, por pantalla y asistente | Sí |
| B4 | Inicio: importe, vencido, carga en dos tiempos y medición con la lectura de SQLite | Sí |

B2 a B4 deben publicarse juntos: por separado, Inicio y Tarjetas darían cifras distintas.

## 8. Decisiones

Tomadas por el propietario (2026-12-26):

1. La regla del día del corte se aplica también a las compras antiguas.
2. Inicio tiene una línea «Vencido» con tarjeta y fecha.

3. Diseño y límite de 300 ms aprobados. Condiciones:
   - **Excedente:** regla escrita y elegida (§1.1). B1 la prueba con cifras, junto con el mismo día, el saldo a favor y el ejemplo 14.
   - **Pruebas de B1:** vencido + pendiente + cuotas futuras = deuda en cualquier fecha; un excedente nunca reduce compras posteriores al
     pago; dos ciclos con la misma fecha límite se suman; el orden de entrada no cambia el resultado.
   - **Línea «Vencido»:** con una tarjeta, nombre, fecha e importe; con varias, total vencido, número de tarjetas y la más antigua. Dice que
     es un cálculo de SmartFin y permite registrar el pago con su fecha real. Sustituye a la propuesta de §4.1 para varias tarjetas.
   - **Antes de B2:** mostrar pago mínimo, simulación y «Movimientos del periodo», hoy y con B, en los casos 6c y 8.
   - **B2, B3 y B4** van a una rama de integración y entran juntos a `main`; comprobar que la CI corre en los PRs hacia esa rama.
   - **Medición:** build release de `com.smartfin.prueba` en el Honor, datos sintéticos, 10.000 movimientos y varios arranques en frío;
     Inicio y Tarjetas.
4. Para B2: el pago mínimo estimado es todo lo vencido más el 10 % del extracto. Las cuotas cobradas aparecen dentro de «Movimientos del
   periodo» con el importe realmente cobrado. Con algo vencido no se muestra la simulación; en su lugar, una nota breve dice que SmartFin
   no calcula la mora.

### 8.1 Medición de `deriveCardStatements` (2026-12-26)

Honor (CRT-NX3), build release con datos sintéticos en memoria, 10.000 movimientos, nueve arranques en frío. Solo la función, sin leer
SQLite. La primera versión **superaba los 300 ms aprobados**:

| Escenario | Primera llamada (mín.–máx.) | Mediana de las 9 siguientes (mín.–máx.) |
|---|---|---|
| Dos tarjetas de 5.000, hasta 12 cuotas | 366–808 ms | 486–588 ms |
| Una tarjeta, hasta 12 cuotas | 375–622 ms | 491–603 ms |
| Una tarjeta, hasta 36 cuotas | 677–1.229 ms | 928–1.121 ms |

La primera llamada depende de qué escenario corre primero en cada arranque.

La versión rápida (opción A, mismo resultado) se midió igual, con 14 arranques en frío y el teléfono entre 38 y 36 °C:

| Escenario | Primera llamada: mediana (mín.–máx.) | Sobre 300 ms |
|---|---|---|
| 1.000 movimientos, hasta 12 cuotas | 25 ms (18–38) | 0 de 14 |
| 1.000 movimientos, hasta 36 cuotas | 28 ms (24–47) | 0 de 14 |
| 3.000 movimientos, hasta 12 cuotas | 52 ms (49–79) | 0 de 14 |
| 3.000 movimientos, hasta 36 cuotas | 75 ms (69–108) | 0 de 14 |
| Dos tarjetas de 5.000, hasta 12 cuotas | 159 ms (149–236) | 0 de 14 |
| 10.000 en una tarjeta, hasta 12 cuotas | 165 ms (142–232) | 0 de 14 |
| 10.000 en una tarjeta, hasta 36 cuotas | 234 ms (213–333) | 4 de 14 |

El propietario aceptó la opción A con la excepción del último caso (D-U15). B4 volvió a medir con la lectura de SQLite incluida (§8.2).

### 8.2 Inicio con SQLite incluido (B4, 2026-12-27)

Honor (CRT-NX3), build release, bases sintéticas, una tarjeta con hasta 12 cuotas. De los saldos pintados a los pagos pintados, en ms:
mediana (mín.–máx.) de 3 o 4 arranques en frío.

| Lectura | 1.000 movimientos | 3.000 | 10.000 |
|---|---|---|---|
| Completa, la de la conciliación | 138 (135–165) | 318 (307–320) | 856 (839–908) |
| **En bloques, solo para Inicio** | 90 (82–106) | 155 (145–167) | **359 (343–361)** |

- **Causa:** con 10.000 movimientos, SQLite tarda unos 60 ms. El resto de la lectura es pasar cada valor de Android a JavaScript. Quitar
  `INDEXED BY` no aportó una mejora clara; con menos columnas quedaba en 692 y con una fila de texto por movimiento, en 602.
- **Cambio:** `readCardDebtInBlocks` trae movimientos y planes en bloques de texto, solo con los campos que usa el cálculo. No cambia el
  esquema ni las consultas de la conciliación y del cierre. Si un importe no es exacto al centavo, un ID contiene un separador o hay más de
  300 tarjetas, Inicio usa la lectura completa: mismas cifras, con el tiempo anterior más el del intento.
- **Toques:** quedan unos 156 ms de cálculo con 10.000 movimientos, en los que la app puede tardar ese tiempo en responder.
- Las cifras de esta tabla son del prototipo, con las mismas consultas. La medición se detuvo en la cuarta de ocho rondas.

**Código final** (`4f97aee0`, con #43 y #44), mismo teléfono y mismo día. Mediana (mín.–máx.) en ms, en frío: diez arranques de Inicio por caso
(nueve con dos tarjetas) y cinco de Tarjetas.

| Caso | Inicio: de saldos a pagos | Hasta ver Tarjetas |
|---|---|---|
| 1.000 movimientos, una tarjeta, hasta 12 cuotas | 101 (82–122) | 613 (564–696) |
| 3.000, una tarjeta, hasta 12 cuotas | 172 (138–205) | 865 (828–981) |
| 10.000, una tarjeta, hasta 12 cuotas | **403 (373–450)** | 2.035 (1.967–2.721) |
| 10.000, dos tarjetas, hasta 12 cuotas | **438 (397–450)** | 2.055 (2.023–2.131) |
| 10.000, una tarjeta, hasta 36 cuotas | **475 (451–528)** | 2.292 (2.231–2.365) |

- **Excepción aceptada (D-U15):** los tres casos de 10.000 movimientos, con los tiempos del código final. Con la lectura completa Inicio
  tardaba 872, 885 y 926 ms.
- **Sin medir con la lectura en bloques:** 100.000 movimientos. Con la completa fueron 15.174 ms.
- Con muchos arranques seguidos, Honor cierra la app (`iAwareF[CrashClean]`, tras unos 55): conviene medir en tandas más cortas.

### 8.3 Prueba manual del propietario (2026-12-27)

En el Honor (CRT-NX3), con la build normal de `4f97aee0` y datos sintéticos. Según el propietario, los 11 pasos pasaron:

- **Con TalkBack, tema claro y letra normal:** Inicio con lo vencido y lo por pagar; pago con fecha futura, rechazado, y con fecha pasada,
  registrado; «Ver 20 más» en «Compras a cuotas»; cierre rechazado por deuda y por un importe no válido.
- **Sin TalkBack, tema oscuro y letra máxima:** Inicio, extracto, formulario de pago y lista larga.

## 9. Límites que B no resuelve

- Los pagos anteriores a C6 hechos desde las 19:00 siguen contando al día siguiente. Solo importa si ese día es el del corte.
- Con cortes 28 a 30 y pago 29 a 31, dos ciclos seguidos pueden compartir fecha límite; se suman al mostrarlos.
- Sin día de corte se usa el mes calendario y las cuotas conservan la regla heredada.
- Si se cambia el día de corte o de pago, los ciclos pasados se recalculan con el nuevo, y algo vencido puede dejar de estarlo.
- No se calculan intereses ni mora.
