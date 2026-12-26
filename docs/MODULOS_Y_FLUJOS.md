# Módulos y flujos

## 1. Mapa de módulos

| Módulo | Estado | Responsabilidad actual |
|---|---|---|
| `dashboard` | Activo | Totales financieros y accesos principales |
| `transactions` | Activo | Libro, fecha editable, hora opcional y API de gastos compartidos sin interfaz |
| `accounts` | Activo | Cuentas/tarjetas débito y métricas asociadas |
| `categories` | Activo | Categorías de ingreso y gasto |
| `creditCards` | Activo | Tarjetas, extractos, cuotas, deuda y pagos |
| `security` | Activo en Android | PIN, biometría y puerta de acceso |
| `settings` | Activo | Preferencias, respaldo y borrado financiero |
| `budgets` | Marcador | Sin implementación funcional |
| `loans` | Marcador | Sin implementación funcional |
| `goals` | Marcador | Sin implementación funcional |
| `subscriptions` | Marcador | Sin implementación funcional |
| `reports` | Marcador | Sin implementación funcional |

## 2. Dashboard

Archivos centrales:

- `src/modules/dashboard/useCases/getDashboardSummary.ts`
- `src/modules/dashboard/useCases/getHomeOverview.ts`
- `src/modules/dashboard/hooks/useHomeOverview.ts`
- `src/modules/dashboard/ui/DashboardScreen.tsx`

Fórmulas:

| Métrica | Regla |
|---|---|
| Saldo disponible | Suma de saldos de efectivo, cuenta bancaria y ahorro activos |
| Deuda total | Suma de `debtBalance` de tarjetas y préstamos activos |
| Patrimonio neto | Activos de cuentas activas + cuentas por cobrar - deuda total - anticipos de terceros |
| Ingreso mensual | Movimientos `income`, `inflow`, `posted` del mes civil; cobros de terceros vinculados excluidos |
| Gasto mensual | Movimientos `expense`, `outflow`, `posted` del mes civil; compras compartidas por participación propia |
| Ahorro mensual | Ingreso mensual - gasto mensual |
| Movimientos recientes | Publicados entre hoy y los 30 días anteriores |

Los pagos de tarjeta y las transferencias internas quedan fuera de ingreso/gasto por su tipo, aunque sí existen en el libro.

Los importes del libro y la deuda de crédito conservan el total bancario. La
proyección de gasto compartido sirve al dashboard y a los futuros informes y
presupuestos. [Esquema, API y cinco escenarios](GASTOS_COMPARTIDOS_Y_FECHAS.md).

## 3. Movimientos

Archivos centrales:

- `src/modules/transactions/useCases/saveManualTransaction.ts`
- `src/modules/transactions/repositories/sqliteTransactionRepository.ts`
- `src/modules/transactions/hooks/useTransactionsList.ts`
- `src/modules/transactions/ui/TransactionsScreen.tsx`

Tipos admitidos: ingreso, gasto, transferencia interna, pago de tarjeta, pago de préstamo, inversión, reembolso y ajuste manual.

### Alta o edición manual

```mermaid
flowchart TD
    A[Usuario completa formulario] --> B{Monto válido y cuentas coherentes}
    B -- No --> E[Mostrar error]
    B -- Sí --> C{Es edición}
    C -- Sí --> D[Revertir impacto anterior]
    C -- No --> F[Continuar]
    D --> F
    F --> G[Resolver cuenta/tarjeta objetivo]
    G --> H[Aplicar impacto a saldos]
    H --> I{Transferencia}
    I -- Sí --> J[Crear pata destino y posible 4x1000]
    I -- No --> K{Compra de crédito a cuotas}
    J --> L[Persistir]
    K -- Sí --> M[Guardar plan de cuotas]
    K -- No --> L
    M --> N[Reconciliar deuda y extracto]
    N --> L
```

Las ediciones preservan `id`, `createdAt`, fecha y moneda del movimiento original. Antes de aplicar los nuevos valores se revierte su impacto previo, incluido el movimiento de impuesto relacionado si existe.

### Transferencias

Una transferencia guarda:

1. Movimiento de origen `internalTransfer` con salida y `targetAccountId`.
2. Movimiento acompañante de entrada en la cuenta destino.
3. Opcionalmente, un gasto separado con identificador `<transacción>-4x1000`.

El filtro por cuenta evita mostrar ambas patas como si fueran el mismo lado. La transferencia no aumenta los gastos mensuales, mientras el impuesto sí es un gasto real.

### Crédito sin tarjeta creada

Cuando una compra de crédito no coincide con una tarjeta activa, se asigna a la cuenta especial `account-credit-card-unclassified`. Al crear una tarjeta cuyos datos coinciden con la pista, los movimientos pendientes se reasignan y se vuelve a calcular la deuda.

«Tarjeta por clasificar» es una cuenta del sistema (`isSystemAccount`, por ID): solo recibe compras a crédito. No aparece en Cuentas débito, ni como origen de un pago de tarjeta, ni en los selectores de gasto débito, ingreso, transferencia o suscripción, y no puede editarse ni cerrarse. Registrar con ella un gasto débito, un ingreso, una transferencia (origen o destino), un cobro o reembolso compartido nuevo, un pago de tarjeta (origen o destino) o una suscripción nueva, o cambiar una suscripción a ella, se rechaza sin escrituras. Una suscripción heredada sobre ella conserva sus cambios descriptivos y se marca para elegir otra cuenta. Un movimiento heredado que mueve su saldo (todo lo que no es una compra a crédito; posible antes de la etapa 2.2B) solo admite cambios descriptivos o de fecha: no puede cambiar importe, cuenta, tipo, medio de pago ni destino. Borrarlo se permite. Vincular un movimiento heredado existente a un gasto compartido no mueve saldos y no se rechaza. Si está cerrada con saldo 0, la siguiente compra sin tarjeta la reactiva. La edición de una compra cuya tarjeta real está cerrada se rechaza; para moverla hay que elegir otra tarjeta activa o pasarla a Débito.

## 4. Cuentas débito

Archivos centrales:

- `src/modules/accounts/useCases/manageDebitCards.ts`
- `src/modules/accounts/useCases/getDebitCardsOverview.ts`
- `src/modules/accounts/repositories/sqliteAccountRepository.ts`
- `src/modules/accounts/ui/DebitCardsScreen.tsx`

El módulo considera como débito los tipos `bankAccount` y `savingsAccount`. Los metadatos de ingresos recurrentes se serializan dentro de `accounts.description` con un prefijo privado del módulo.

Operaciones:

- crear o actualizar una cuenta;
- validar nombre, banco y saldo;
- guardar tipo/frecuencia/monto/día de ingreso esperado;
- cerrar lógicamente una cuenta;
- calcular ingresos, recargas, pagos, transferencias y neto mensual;
- construir una tendencia diaria de siete días;
- preparar un borrador de transferencia hacia movimientos.

## 5. Tarjetas de crédito

Archivos centrales:

- `src/modules/creditCards/useCases/manageCreditCards.ts`
- `src/modules/creditCards/useCases/getCreditCardsOverview.ts`
- `src/modules/creditCards/useCases/creditCardTransactionRelations.ts`
- `src/modules/creditCards/repositories/sqliteCreditCardRepository.ts`
- `src/modules/creditCards/ui/CreditCardsScreen.tsx`

### Gestión

Una tarjeta es una `Account` con tipo `creditCard`. El perfil separado guarda la tasa mensual; una tarjeta sin tasa no tiene fila de perfil (el 0 es una tasa válida). Los últimos cuatro dígitos, días de corte/pago y cuota de manejo se guardan como JSON con prefijo dentro de `accounts.description`.

La tasa efectiva anual ingresada por el usuario se transforma a tasa mensual para los cálculos. La eliminación visible es un cierre lógico y se bloquea si existen cuotas activas, saldo usado o movimientos vigentes sin liquidar.

### Reconciliación

```mermaid
flowchart LR
    CreditTx[Compras de crédito] --> Debt[Deuda total]
    Payments[Pagos de tarjeta] --> Debt
    CreditTx --> Cycle[Movimientos del ciclo]
    Installments[Compras a cuotas] --> Cycle
    Cycle --> Statement[Extracto automático]
    Debt --> Account[debtBalance de la cuenta]
```

- La deuda usa el importe completo de las compras menos los pagos.
- En un extracto, una compra activa a varias cuotas aporta su valor mensual.
- El pago genera una transferencia desde una cuenta débito/ahorro y no un gasto.
- El importe pagado se limita a la deuda pendiente y requiere saldo de origen suficiente.

### Simulación de pago mínimo

Sin tasa no hay simulación. Con ella, el resumen estima amortización con la tasa mensual configurada y el pago mínimo. Si el pago no cubre el interés del periodo, el resultado se marca como no amortizable en lugar de prometer una fecha falsa.

## 6. Categorías

Archivos centrales:

- `src/modules/categories/useCases/manageCategories.ts`
- `src/modules/categories/repositories/sqliteCategoryRepository.ts`
- `src/modules/categories/ui/CategoriesScreen.tsx`

La interfaz administra categorías de tipo ingreso y gasto. Los nombres se normalizan, no se permiten duplicados dentro del mismo tipo y el color es obligatorio.

Al abrir la app y tras borrar los datos financieros se aseguran las categorías base (`BASE_CATEGORIES`): las 10 si no hay ninguna categoría, o solo «Otros» si ya hay categorías propias. Se guardan en una sola transacción: si falla, no se crea ninguna y el siguiente arranque lo reintenta. Nunca se sobrescribe una existente.

`category-other` es la categoría de respaldo protegida. Al eliminar otra categoría, el repositorio reasigna movimientos y reglas relacionadas a `Otros`, limpia referencias de subcategoría incompatibles y después elimina la fila, todo en una sola transacción: si una sentencia falla, no se reasigna ni se elimina nada.

## 7. Ajustes

Archivos centrales:

- `src/modules/settings/useCases/manageSettings.ts`
- `src/modules/settings/repositories/sqliteSettingsRepository.ts`
- `src/modules/settings/repositories/sqliteFinancialDataRepository.ts`
- `src/modules/settings/ui/SettingsScreen.tsx`

Preferencias persistidas:

- `theme`: `dark` o `light`;
- `biometricsEnabled`;
- `localCredentialEnabled`;
- `aiConsentVersion`, el consentimiento del asistente de IA, con lectura y escritura propias ([detalle](BASE_DE_DATOS.md#consentimiento-de-ia-en-app_settings-fase-3)).

Ajustes → «Asistente de IA» también guarda o quita la clave de Gemini, que va al Android Keystore y no a `app_settings`.

El borrado financiero elimina las tablas de dominio en orden seguro, conserva `app_settings`, y luego el navegador vuelve a asegurar las categorías base. No crea cuentas ni datos de demostración.

## 8. Seguridad

`AppAccessGate` cubre cualquier ruta cuando el estado global está bloqueado. Si se proporciona un PIN, se valida directamente. Sin PIN introducido, se intenta biometría; si falla y hay credencial local, se ofrece el formulario de PIN.

El bloqueo se reactiva cuando la aplicación vuelve al estado `active`, siempre que al menos un método esté habilitado.

## 9. Respaldo

Flujo Android:

```mermaid
sequenceDiagram
    participant U as Usuario
    participant JS as Settings/AppNavigator
    participant DB as SQLite
    participant K as Módulo Kotlin
    participant P as Proveedor de documentos

    U->>JS: Elegir carpeta / actualizar
    JS->>DB: checkpoint WAL y leer revisión
    JS->>DB: cerrar conexión
    JS->>K: exportBackup(revisión)
    K->>P: escribir DB, CSV y manifiesto
    P-->>K: archivos escritos
    K-->>JS: resultado validado
    JS->>DB: reabrir conexión
```

El estado remoto se obtiene leyendo `smartfin-manifest.json`. Si la revisión local crece, la aplicación presenta un aviso. El significado y las limitaciones de privacidad están en [Seguridad y privacidad](SEGURIDAD_Y_PRIVACIDAD.md).

## 10. Módulos preparados

El esquema ya reserva entidades para presupuestos, sobres, suscripciones, préstamos, amortizaciones, metas, inversiones, recibos, impuestos, flujo de caja y score financiero. Presupuestos, préstamos y otros módulos pendientes siguen siendo infraestructura futura. Suscripciones dispone de interfaz nativa funcional, API de dominio, persistencia y recordatorios Android.

## Suscripciones: compromiso → cobro esperado → gasto real → conciliación

Hablar con IA (con el asistente [activado](ARQUITECTURA.md#asistente-de-ia-fase-3)) también permite crear el compromiso por voz o texto, con importe COP, cuenta, categoría/subcategoría, fecha y día contractuales, recurrencia y recordatorios. Pregunta por datos faltantes, permite revisar/editar el borrador y guarda al pulsar Confirmar todo. Reutiliza el dominio, conserva la atomicidad del lote y programa recordatorios después del commit; crear la suscripción no crea un gasto ni cambia saldos/deuda. Los detalles están en `SUSCRIPCIONES.md`.

La creación genera ocurrencias, proyecciones y recordatorios locales sin cambiar saldos. La fecha vencida marca una obligación como overdue, no un gasto. Movimientos registra el gasto real y la confirmación explícita vincula su ID con la ocurrencia; importe esperado y real se conservan separados. Ediciones/eliminaciones del movimiento actualizan o desvinculan la conciliación atómicamente. Pausa/cancelación conserva historial y salta futuros pendientes con motivo. Reanudar no recupera periodos suspendidos. [API, recurrencias y estados](SUSCRIPCIONES.md).

La interfaz se abre desde Más → Suscripciones. El listado filtra Todas/Activas/Pausadas/Canceladas y presenta los equivalentes mensual/anual. Próximos cobros ofrece hoy…hoy+6, hoy…hoy+29 y fechas inclusivas personalizadas, separando vencidos. El detalle pagina 50 registros y permite consultar el movimiento vinculado. El panel de vinculación explica puntuación y señales, sin selección automática. Pausa, reanudación, salto y cancelación requieren confirmación; cancelar en SmartFin no cancela el servicio con el proveedor. Los errores de programación de recordatorios conservan el guardado financiero y ofrecen reintento.
