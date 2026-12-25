---
name: smartfin-design-system
description: Sistema de diseño de SmartFin (Material 3 Expressive en el contenido y glass solo en la capa flotante) con sus invariantes, tokens, componentes, estados y lista de comprobación. Úsala al crear o cambiar pantallas, componentes compartidos, colores, tipografía, espaciado, movimiento, navegación o superficies glass; no para lógica financiera, persistencia ni capturas y mediciones en emulador (smartfin-design-validation).
---

# Sistema de diseño de SmartFin

Un solo sistema para toda la app, en `src/shared/`. La autoridad es `docs/fase-4/PLAN.md` (§2 decisiones, §3 invariantes, §5 combinación); si esta skill lo contradice, gana el plan. Las fuentes externas están en `docs/fase-4/INVESTIGACION.md`.

**Estado a 2026-12-25:** los tokens están en `src/shared/theme/` (4.4A) y ninguna pantalla los usa todavía. Los componentes de la tabla de [componentes](references/components.md) están en `src/shared/components/` (4.4B), sin comprobar en dispositivo; las pantallas se migran en 4.6. Hasta migrar una pantalla, reutiliza el tema de su módulo y no añadas otro. D-U4 está decidida: el glass es una superficie translúcida **sin blur** en todas las API, sin componente nativo ni librería.

## Invariantes

- Ningún saldo, deuda, cuota ni regla contable cambia por un cambio de diseño. Un componente no calcula dinero: `MoneyText` y las pantallas usan `src/shared/utils/formatCurrency.ts`.
- Importes, saldos y formularios van sobre superficie **opaca**, nunca sobre glass.
- Contraste ≥ 4,5:1 en texto y ≥ 3:1 en texto grande e iconos, en claro, en oscuro y sobre el peor fondo posible del glass.
- Áreas táctiles ≥ 48 × 48 dp. Con letra y pantalla al máximo no se corta ni se tapa ninguna acción.
- El color nunca es la única señal de ingreso, gasto o deuda: añade signo, texto o icono con etiqueta.
- Glass sin blur en ninguna API (D-U4): B y C no cumplieron el umbral de frames en el spike de 4.3.
- «Reducir transparencia» (interruptor propio en Ajustes, pendiente) y contraste alto fuerzan superficies opacas. En Android, React Native siempre devuelve `false` en `isReduceTransparencyEnabled`: no sirve como señal.
- Reducir movimiento se respeta con `AccessibilityInfo`.

## Qué lenguaje usa cada elemento

| Elemento | Lenguaje | Material |
|---|---|---|
| Fondo, tarjetas de saldo, listas, gráficos | Material 3 Expressive | Opaco, `surface` / `surfaceContainer` |
| Cifras de dinero | Material: jerarquía grande, cifras tabulares | Opaco |
| Botones primarios, chips, segmentados | Material: forma y tamaño expresivos | Opaco, color con intención |
| Formularios y hojas de captura | Material | Opaco |
| Barra inferior, app bar al hacer scroll, menú «Más» | Apple: capa flotante | Glass variante «regular» |
| FAB | Apple: capa flotante | Opaco, `primary` |
| Diálogos de confirmación | Material | Opaco, con scrim |

Máximo 2 superficies glass visibles a la vez, nunca glass sobre glass y nunca dentro de una lista.

## Reglas

1. Una acción primaria por pantalla: la más grande y con más énfasis.
2. Icono **con** etiqueta visible en navegación y acciones; iconos de `MaterialIcons`, no caracteres (`⌂`, `CC`).
3. Color solo por rol y en su pareja (`primary` / `onPrimary`). Ningún color literal nuevo: `__tests__/designTokens.test.ts` falla si aparece uno y su lista de excepciones solo decrece.
4. Espacio, forma, tipografía y movimiento salen de los [tokens](references/tokens.md).
5. Movimiento breve, cancelable y opcional; ninguno en acciones frecuentes. Empieza con `Animated`: `react-native-reanimated` no es una dependencia del proyecto.
6. Cada pantalla cubre carga, vacío, error y éxito ([estados](references/components.md#estados)).
7. No se añaden UI kits, librerías de glass ni otras dependencias sin aprobación del propietario.

## Lista de comprobación antes de terminar

- [ ] Una sola acción primaria y visible, también con teclado abierto.
- [ ] Dinero y formularios sobre superficie opaca; máximo 2 superficies glass.
- [ ] Sin colores literales nuevos; si quitaste alguno, bajaste su excepción en `__tests__/helpers/colorLiteralBaseline.json`.
- [ ] Rol, etiqueta y estado accesibles; objetivos de 48 dp (o `hitSlop` que los alcance).
- [ ] Ingreso, gasto y deuda distinguibles sin color.
- [ ] Sin alturas fijas que corten texto ampliado ni `allowFontScaling={false}`.
- [ ] Carga, vacío, error y éxito cubiertos.
- [ ] `design-reviewer` invocado con la lista de archivos y su estado (A, M o D): no ve el diff.
- [ ] Lo que exige pantalla real se comprobó con `smartfin-design-validation` o quedó como pendiente.
