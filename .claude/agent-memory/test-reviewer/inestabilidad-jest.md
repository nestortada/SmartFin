# Inestabilidad de Jest

## J1: la cola de callbacks de `realSQLite.transaction` evita desbordar la pila
- Estado: confirmado
- Problema o decisión: el helper invocaba cada callback de éxito dentro de `tx.executeSql`, y `runSQLiteTransaction` encadena desde ahí la sentencia siguiente. La pila crecía unos 5 marcos por sentencia, y el mantenimiento de suscripciones (unas 1.500 sentencias por transacción) daba `RangeError: Maximum call stack size exceeded`. Fallaba de forma intermitente en la suite completa y siempre al ejecutar ese caso solo, porque depende del estado del JIT. Corrección aceptada: cada sentencia se ejecuta en la llamada y sus fallos se lanzan al llamador; solo los callbacks se encolan y se drenan en orden FIFO antes de COMMIT. Alternativas rechazadas: subir la pila (`--stack-size`), diferir las sentencias (rompe la sentencia de aborto que exige `financialAtomicityInfrastructure`), un `await` por sentencia (prohibido dentro de una transacción) y reducir el lote de producción.
- Evidencia: commit 2c025f97; `docs/diagnostico-subscriptionAtomicityPhase4/diagnostico.md`; comentario de `__tests__/helpers/realSQLite.ts:168-176`.
- Archivos y pruebas: `__tests__/helpers/realSQLite.ts` (lo importan unas 60 suites); `__tests__/realSQLiteTransactionQueue.test.ts` (3.000 sentencias con pila constante, FIFO y abortos); detector: `npx jest --runInBand __tests__/subscriptionAtomicityPhase4.test.ts -t "maintenance requests share"`.
- Aplicable mientras: `runSQLiteTransaction` avance el programa desde el callback de cada sentencia.
- Última validación: 2026-11-28 en 5d30c3a.

## J2: el primer render de una pantalla RN paga la carga de componentes diferidos
- Estado: confirmado
- Problema o decisión: `react-native` expone componentes (`ScrollView`, `Modal`, `TextInput`, listas…) mediante getters diferidos. El primer caso que renderiza la pantalla los carga y, con la caché de Jest fría, los transforma con Babel dentro de su propio límite de 5 s: entre 4 y 6 s, con timeouts intermitentes. Si se aísla otro caso, el coste se traslada a él. La CI siempre arranca en frío, y cada checkout nuevo también, porque la clave de caché de `babel-jest` incluye el `rootDir` absoluto. No es un defecto de producción. Corrección aceptada: un `beforeAll` con límite propio de 30 s que solo lee esos getters, sin renderizar, sin SQLite y sin cambiar aserciones ni el timeout global. Ante el mismo síntoma en otra pantalla, la precarga solo se acepta con la evidencia que tuvo esta corrección: una medición por getter con la caché fría donde domine ese coste, un caso que pasa rápido con la caché caliente y ninguna aserción ni timeout cambiados. Sin esa evidencia, un timeout puede ser una ralentización real o una promesa pendiente. No se modificaron los timeouts de los casos ni el timeout global de Jest, porque subirlos ocultaría el problema: solo se añadió un `beforeAll` con su propio límite de 30 s.
- Evidencia: commit 485f3355; `docs/diagnostico-jest-transactionsScreen/diagnostico.md` y `correccion-ci/`.
- Archivos y pruebas: `__tests__/transactionsScreen.test.tsx:39`, `__tests__/subscriptionInterface.test.tsx:37`.
- Aplicable mientras: Jest 29 con `babel-jest` y getters diferidos en `react-native` 0.85.
- Última validación: 2026-11-28 en 5d30c3a.
