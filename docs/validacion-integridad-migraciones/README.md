# Integridad antes de las migraciones: evidencia Node

Defecto: `openSmartFinDatabase` ejecutaba `applySchema` y las migraciones antes de `PRAGMA integrity_check`. Una base
con páginas de datos dañadas, pero con `sqlite_master` legible, recibía escrituras de esquema y de migración antes de
ser rechazada.

Toda la evidencia es de Node: código JS de producción, SQLite real en archivos temporales, el simulador del driver y el
modelo ejecutable de `SmartFinDatabaseLocation.kt`. No es evidencia Android. Solo usa datos sintéticos.

## Archivos

| Archivo | Código | Resultado |
|---|---|---|
| `antes-escenario-a.json` | `main` 86120d3, sin corrección | Base íntegra con la migración 4 pendiente. Se ejecutan 136 sentencias de escritura antes de la comprobación (posición 143). Abre y migra. |
| `antes-escenario-b.json` | `main` 86120d3, sin corrección | Base dañada (`row 1 missing from index idx_transactions_account_id`) con la migración 4 pendiente. Se ejecutan 136 sentencias de escritura y la migración 4 queda confirmada. El hash del archivo cambia y la base se rechaza después. |
| `despues-escenario-a.json` | Con la corrección | La comprobación es la segunda sentencia, después de la consulta de estructura. La migración se aplica igual que antes. |
| `despues-escenario-b.json` | Con la corrección | Se ejecutan 2 sentencias (estructura y `PRAGMA integrity_check`). No hay escrituras, el hash no cambia y la base se rechaza. |

Cada archivo registra:
- el estado inicial (hash, tamaño, migraciones, integridad, tabla de la migración 4);
- el SQL ejecutado en orden y las sentencias de escritura;
- el resultado de la apertura;
- el estado final.

## Cómo se obtuvieron

`__tests__/integrityBeforeMigrations.test.ts`, bloque `reproducción`, con `TZ=America/Bogota`. En una ejecución normal,
la prueba escribe `escenario-a.json` y `escenario-b.json` en `artifacts/jest-evidence/` (redirección de
`__tests__/setup/redirectEvidenceWrites.js`) y nunca toca estos archivos.

Los archivos versionados se generaron así:
1. Con `SMARTFIN_WRITE_EVIDENCE=1`.
2. Primero sobre el código sin corrección y después con ella.
3. Renombrando cada salida a `antes-*` o `despues-*`.

Los hashes de la base no se pueden comparar entre ejecuciones. El fixture y la adopción generan identificadores y
marcas propias en cada ejecución. Solo son comparables dentro de un mismo archivo (inicial frente a final).

## Medición de coste

Medición de `PRAGMA integrity_check` en Node, con una conexión nueva y la mediana de 7 ejecuciones. Usa historiales
representativos con datos de AGENTS.md.

| Movimientos | Período | Bytes | `integrity_check` | `quick_check` |
|---|---|---|---|---|
| 1.000 | 6 meses | 1.064.960 | 3,96 ms | 2,07 ms |
| 10.000 | 5 años | 4.923.392 | 33,58 ms | 11,71 ms |
| 100.000 | 50 años | 44.552.192 | 1.113,66 ms | 76,67 ms |

La corrección suma una comprobación completa a cada apertura. Ahora hay dos, cada una con su propio plazo de 10 s
(`SQLITE_LIFECYCLE_TIMEOUT_MS`). Falta medirlo en dispositivo: el coste en API 24 y API 35 es el dato que decide si
hace falta una alternativa.

Hay una alternativa segura sin implementar. Consiste en omitir la comprobación posterior cuando `applySchema` y las
migraciones no escribieron nada (`total_changes()` sin variación), porque entonces el estado es el mismo que ya se
comprobó. Requiere decisión del propietario y pruebas propias.

`quick_check` no sustituye a `integrity_check`: no compara índices con tablas. Por eso no detecta el escenario B
(índice que no coincide con su tabla).
