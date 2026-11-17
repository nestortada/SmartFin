# Diagnóstico del timeout intermitente de `transactionsScreen` (2026-11-15)

Árbol: `C:/sf-c3a-r10-src` (LF). Sin cambios de código. Evidencia: los `.txt` de esta carpeta.

- Caso: `editing the date and optional hour through form inputs preserves the amount and bank balance`, el primero del archivo.
- Tiempos del primer caso: aislada con caché caliente 971–1.205 ms; aislada en la primera ejecución 4.186 ms; aislada `--no-cache` 6.311 ms (**timeout reproducido**) y 4.547 ms; completa en serie con caché caliente 457 ms; completa en paralelo con caché caliente 2.404 ms; completa en serie `--no-cache` 4.971 ms (a 29 ms del límite). Los demás casos no varían (25–550 ms).
- Si se ejecuta solo el segundo caso, el coste se traslada a él: 817 ms con caché caliente y 3.996 ms en frío, frente a 170–229 ms habituales.
- Causa: coste único de cargar y, con caché fría, transformar con Babel los módulos que `react-native` expone mediante getters diferidos (`SectionList`, `VirtualizedList`, `FlatList`, `Modal`, `TextInput`). Se cargan en el primer render, dentro del temporizador de 5 s de la primera prueba. La clave de caché de `babel-jest` incluye `configString` (con el `rootDir` absoluto), así que cada checkout nuevo (`C:/sf-c3a-rN-src`) empieza en frío. El fallo r10 ocurrió en la primera ejecución completa del árbol nuevo (suite 14.ª). La contención de CPU con workers paralelos añade tiempo (2.404 ms).
- Descartado con evidencia: no hay contaminación entre pruebas ni recursos pendientes (los demás casos son estables y en caliente aprueba siempre). **No es un problema de producción.**
- CI: `npm test -- --ci --runInBand` en ubuntu sin caché de Jest, por tanto siempre en frío; mismo riesgo.
- Corrección mínima recomendada (no aplicada; modifica un test y debe pasar por `test-reviewer`): en `__tests__/transactionsScreen.test.tsx`, un `beforeAll` con timeout propio (por ejemplo, 30 s) que haga un render de calentamiento de `TransactionsScreen` sobre una base vacía, sin tocar aserciones ni el timeout global. Riesgo: oculta el coste de arranque, no el de los casos; el calentamiento debe desmontarse y cerrar su SQLite.
