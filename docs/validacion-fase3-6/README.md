# Validación en emulador de la prueba manual de la Fase 3 (etapa 3.6)

2026-12-22. Ejecuta en un emulador los pasos de la [prueba manual](../fase-3/PLAN.md#7-prueba-manual-propietario-en-36) que no necesitan una clave real de Gemini ni un teléfono. **No sustituye la prueba en el teléfono**, que se hizo después y en parte ([3.5H](#prueba-en-el-teléfono-con-35h), [3.5I](#repetición-en-el-teléfono-con-35i), [3.5J](#comprobación-en-el-teléfono-con-35j), [3.5K](#comprobación-en-el-teléfono-con-35k) y [confirmación del propietario](#confirmación-del-propietario-en-el-teléfono)). Autorizada por el propietario; datos sintéticos y una clave inventada.

**Veredicto de la fase (2026-12-23):** lista para fusionar. El propietario [confirmó en el teléfono](#confirmación-del-propietario-en-el-teléfono) los pasos 9, 11, 12 y 14; los pasos 5 (resto), 10, 13 y 15 (resto) quedan sin probar por decisión suya. Los riesgos que siguen abiertos están en el [backlog de la Fase 4](../cierre-fase3.md#backlog-de-la-fase-4) por decisión del propietario y no bloquean la fusión.

**Resultado en el emulador:** 12 pasos ejecutados (3 de ellos con una parte pendiente y uno con fallo), 1 no automatizable, 2 requieren teléfono y 5 requieren clave real. Aparecieron dos problemas: el [micrófono tras el bloqueo](#hallazgos) y un [botón tapado con letra y pantalla al máximo](#hallazgos).

## Entorno

- Emulador `SmartFin_Integrity_Synthetic_API35` (Android 15, x86_64, Gboard), en modo de solo lectura: sus cambios se descartan al apagarlo. Sin audio del equipo.
- `com.smartfin.prueba`, release, sin depuración. La versión A se instaló en limpio y la B encima, sin desinstalar.
- Automatización con `adb`: `uiautomator dump`, `input` y capturas. El teclado de `adb` no escribe tildes: se envió «gaste», no «gasté».

| APK (x86_64) | Commit | Divulgación | SHA-256 |
|---|---|---|---|
| A | `bd947ba1` | `2026-12-19` | `e6a5635fac8ef95e8d4abc8d7bce55d87316b2582546235826625e61af172801` |
| B | `8ecb68e0` | `2026-12-20` | `37afd7d5519ef17269e04bdbc23fa7d08a900a06a5bc4e41a7283e6a3a476244` |

Los APK arm64 para el teléfono son otros archivos: A `32da0b0715c5df4b5f0f8d32d7c7dd5a6872003c56224fae4e958f6d29fb3a29` y B `faa7c62e7bd5196f898ccf859db06c9dad67c7baa6324c67a2dc45272b1d0c89`. Cada x86_64 tiene el mismo contenido que su pareja arm64, salvo `lib/` y `resources.arsc` (el nombre visible es «SmartFin», no «SmartFin Prueba»). Los cuatro comparten firma y ninguno contiene una clave con forma de clave de Google. Se compilaron sin editar el repositorio: el identificador se cambió con un script de inicio de Gradle externo, porque Gradle no trae una propiedad para eso.

## Comprobación del 400 de Gemini

Una sola petición desde el PC a `gemini-3.5-flash-lite:generateContent` con una clave inventada: HTTP **400**, `error.code` 400, `error.status` `INVALID_ARGUMENT`, razones de `error.details`: `API_KEY_INVALID`. Es la forma que espera el código. La app hizo después otra petición con la misma clave inventada (paso 6).

## Los 20 pasos

| # | Estado | Esperado | Observado |
|---|---|---|---|
| 1 | ejecutado | B vuelve a pedir el consentimiento | Sí: puerta visible, interruptor apagado y micrófono desactivado |
| 2 | ejecutado | Atrás y «Ahora no» cierran sin activar | Sí, las dos veces; la app sigue en Ajustes |
| 3 | ejecutado | Texto aprobado; «Activar» enciende y quita la puerta | Sí. El texto coincide con la constante `AI_DISCLOSURE`; el §11 del documento de seguridad la resume y remite a ella, no la copia |
| 4 | ejecutado | «Configura tu clave de Gemini en Ajustes.», sin borrador | Mensaje exacto; sin borrador |
| 5 | ejecutado (parcial) | Texto enmascarado; el teclado no la sugiere; «Clave guardada.» y campo vacío | Enmascarada también en el árbol de la interfaz; «Clave guardada.» y campo vacío. Gboard ofrece pegar el portapapeles, enmascarado. Falta el teclado del teléfono |
| 6 | ejecutado | «Gemini rechazó la clave. Revisa tu clave de Gemini en Ajustes.» | **Mensaje exacto: «Gemini rechazó la clave. Revisa tu clave de Gemini en Ajustes.»** Sin borrador; la clave no aparece |
| 7 | requiere clave real | Borrador de $50.000 | — |
| 8 | requiere clave real | Pregunta el importe | — |
| 9 | requiere teléfono | Pide permiso y transcribe | — |
| 10 | ejecutado (parcial) | Mensajes sin conexión; nada se queda cargando | Dictado: «El dictado necesita conexión. Escribe tu solicitud.» Envío: «No se pudo conectar con Gemini. Revisa tu conexion.» en unos 2 s. Falta el reconocedor del teléfono, que puede tener voz sin conexión |
| 11 | ejecutado | El diálogo tapa la app; mensaje con «No permitir»; anotar qué pasa con PIN | El diálogo no deja tocar la app. «Activa el permiso de microfono para dictar.» **Con PIN, el dictado arranca detrás del bloqueo** (hallazgo 1) |
| 12 | requiere teléfono | El micrófono se apaga al salir | — |
| 13 | no automatizable | Recorrido con TalkBack | No se usó TalkBack. El árbol de la interfaz ya muestra lo previsto: atrás se lee «‹», el campo solo tiene su texto de ejemplo e «Interpretar» no tiene rol de botón |
| 14 | ejecutado, **con fallo** | La divulgación se desplaza entera y sus botones se pueden pulsar | La divulgación, sí. En «Hablar con IA», «Revisar y activar» queda tapado (hallazgo 2) |
| 15 | ejecutado (parcial) | IA activa y clave guardada tras reabrir; la solicitud funciona | Las dos siguen tras forzar el cierre (no se cerró desde recientes). Falta la solicitud, que requiere clave real |
| 16 | requiere clave real | Se puede confirmar o cancelar el borrador | — |
| 17 | ejecutado | El consentimiento y la clave siguen | Sí; la cuenta de prueba desaparece |
| 18 | ejecutado | «Clave quitada.», «Sin configurar» y mensaje sin clave | Los tres, también tras reabrir |
| 19 | requiere clave real | Se cancela con preguntas | — |
| 20 | requiere clave real | Se guarda sin cambiar saldo ni deuda | — |

## Hallazgos

1. **Micrófono detrás del bloqueo (riesgo 32, confirmado).** Con PIN, al conceder el permiso de micrófono la app se bloquea y el dictado arranca igualmente. La [captura](capturas/11-microfono-tras-bloqueo.png) muestra el indicador de Android sobre «SmartFin bloqueado», y `app-log.txt` registra el inicio del reconocedor (16:25:27). Sin red, falló a los 0,2 s; con red podría seguir escuchando y dejar el texto en el campo. No se comprobó con red.
2. **Botón tapado (riesgo 39, nuevo).** Con letra 2,0 y pantalla al máximo (densidad 540) a la vez, «Revisar y activar» queda detrás del campo de texto y no se puede alcanzar desplazando ([captura](capturas/14-boton-tapado.png)). El espacio inferior es fijo (`paddingBottom: 180`, `AiAssistantScreen.tsx:128`) y el campo crece con la letra. No ocurre con letra 1,3, 1,5 o 2,0 y pantalla normal, ni con letra 1,3 y pantalla al máximo. Se puede activar desde Ajustes.
3. **Mensajes que se tapan entre sí (menor).** Si hay un error de envío en pantalla, el del dictado no se ve, porque solo se muestra uno. Al denegar el permiso, el aviso no apareció hasta repetirlo con la pantalla limpia.

Los hallazgos 1 y 2 se corrigieron después, en 3.5E. Lo anterior describe `8ecb68e0`, sin esa corrección.

## Repetición de los pasos 11 y 14 con 3.5E

2026-12-22, mismo emulador, instalación limpia de `58532902` («SmartFin Prueba»), autorizada por el propietario. SHA-256: x86_64 `f4b085ed3f9201333a4b58310689914033334a6212ea885a84accf292ecff8cc`; arm64, para el teléfono y sin instalar, `b2f24fad840790afacdfb817beae23ce5a601093597ae19391faa68a9dd9ae56`. Los dos tienen el mismo contenido salvo `lib/`.

- **Paso 11, mejora con residuo.** Con PIN, se concedió el permiso cinco veces (una sin red y cuatro con la red activa) y la app quedó bloqueada en todas. En tres, el reconocedor no arrancó. En dos (17:18:31 y 17:19:29) arrancó y se canceló solo unos 140–175 ms después; en la última, Android registró 45 ms de uso del micrófono. Ninguna produjo texto. Tras desbloquear, el dictado no arrancó solo y el campo seguía vacío (comprobado en los dos primeros intentos). Sin bloqueo, y con un toque después de desbloquear, el dictado arranca con normalidad.
- **Paso 14, correcto.** Con letra 2,0 y densidad 540, «Revisar y activar» se ve entero sobre el campo de texto y abre la divulgación ([captura](capturas/14-boton-visible-3.5E.png)); «Activar» funciona. Con el teclado abierto y varias líneas, «Interpretar» y el micrófono se ven enteros ([captura](capturas/14-teclado-3.5E.png)).
- **Registro:** en las 1.490 líneas del proceso no aparecen el texto escrito, el PIN ni claves, y no hubo cierres inesperados.
- **Sin probar:** huella, voz real (el emulador no tenía audio) y teléfono.

## Repetición del paso 11 con 3.5F

2026-12-22, mismo emulador, instalación limpia de `4c1c1243`, autorizada por el propietario. SHA-256: x86_64 `be0ba7504566e6d71f4bbb1963915d8842976ba512c2a9f35fce951a64b8b3c0`; arm64, para el teléfono y sin instalar, `c0d641ddee6ad0d1dc9951952770fcb6599730a6085a0f86f1e6a321d6708ca9`. Respecto a `58532902` solo cambia el código JavaScript.

- **Con PIN y red, 15 de 15 correctas:** la app quedó bloqueada, el reconocedor no arrancó y Android no registró uso del micrófono. Tras desbloquear (comprobado en 3 de las 15), el dictado no arrancó solo y el campo seguía vacío. Con la tasa anterior (2 de 5), 15 aciertos seguidos por azar tendrían una probabilidad de un 0,05 %.
- **Controles:** sin bloqueo, el dictado arranca al conceder el permiso; con PIN, arranca al tocar el micrófono después de desbloquear.
- **Registro:** en las 2.580 líneas del proceso no aparecen el PIN ni claves, y no hubo cierres inesperados.
- **Sin probar:** huella, voz real y teléfono. El paso 14 no se repitió: su código no cambió.

## Prueba en el teléfono con 3.5H

2026-12-22, autorizada por el propietario. HONOR CRT-NX3, Android 15 (API 35), `com.smartfin.prueba` de `27fec082`; el SHA-256 instalado es `384d3951aecc80eb0da0ab9aa1fd9afdba59f1a22c07de25ab723f61c3254218`. Automatizada con `adb`, solo con datos inventados y con la clave real que el propietario ya había guardado, que no se leyó ni se tocó. Las peticiones se escribieron sin tildes. **La prueba se detuvo al fallar el riesgo 43.**

| # | Estado | Esperado | Observado |
|---|---|---|---|
| 5 (resto) | sin probar (decisión del propietario, 2026-12-23) | El teclado no sugiere la clave | — |
| 7 | ejecutado | Borrador de $50.000 sin pregunta de importe; nada se guarda | Sí. Hizo 4 preguntas, ninguna de importe. Una fue la cuenta, aunque el texto decía «Cuenta Prueba». Cancelado; el saldo no cambió |
| 8 | ejecutado | Pregunta el importe y permite escribir otro | «¿Cuál es el importe? «10,005» se puede leer de más de una forma.» Aceptó 12.000. Cancelado; el saldo no cambió |
| 9 | pasa después (propietario, 2026-12-23) | Pide permiso y transcribe | No se ejecutó en esta prueba: necesita voz |
| 10 (resto) | sin probar (decisión del propietario, 2026-12-23) | Mensajes sin conexión | Necesita voz y el modo avión |
| 11 (repetición) | pasa después (propietario, 2026-12-23) | El dictado no arranca tras el bloqueo | No se ejecutó en esta prueba: necesita PIN o huella |
| 12 | pasa después (propietario, 2026-12-23) | El micrófono se apaga al salir | No se ejecutó en esta prueba: necesita voz |
| 13 | sin probar (decisión del propietario, 2026-12-23) | Recorrido con TalkBack | — |
| 14 (repetición) | pasa después (propietario, 2026-12-23) | Botones visibles con letra y pantalla al máximo | Hay que juzgar el tamaño táctil. **Con el tamaño actual (letra 0,85) y el teclado abierto, «Interpretar» queda tapado** (hallazgo 5) |
| 15 | ejecutado (parcial) | IA activa y clave guardada tras reabrir; la solicitud funciona | Las tres cosas, tras forzar el cierre. Cerrarla desde recientes queda sin probar (decisión del propietario, 2026-12-23) |
| 16 | ejecutado | Se puede confirmar con la IA desactivada; «Responder/Corregir» pide activar | Sí: corregir abre la divulgación y el borrador se confirmó con la IA apagada. Después se activó de nuevo |
| 19 | ejecutado | El borrador desaparece y no vuelve | Sí, con 5 preguntas pendientes |
| 20 | ejecutado | Se guarda como crédito sin clasificar, sin cambiar saldo ni deuda | Sí: sigue en «Tarjeta por clasificar». Saldo $1.000.000 y deuda $0, antes y después |
| Riesgo 42 | ejecutado | Lo nuevo queda enlazado y no se vuelve a preguntar; si se elige otro, se retira | Sí. Se crearon cuenta, categoría, subcategoría y movimiento enlazados; el patrimonio pasó de $1.000.000 a $1.175.000 (+200.000 − 25.000). En otro borrador, al elegir «Transporte», la categoría nueva salió del lote (la retirada se probó solo con la categoría) |
| Riesgo 43, borrador nuevo | ejecutado | Usa la cuenta o categoría nombrada, o pregunta | Sí: cambió la cuenta y la categoría. Con «Cuenta Fantasma» preguntó la cuenta, y también la categoría ya resuelta. Confirmado: patrimonio $1.135.000 (−40.000) |
| Riesgo 43, movimiento guardado | ejecutado, **con fallo** | Usa la cuenta nombrada | La categoría se propuso bien; la cuenta quedó como identificador interno y el lote se rechazó al confirmar (hallazgo 4). No se guardó nada |

### Hallazgos en el teléfono

4. **Corregir la cuenta de un movimiento guardado falla (riesgo 43).** «cambia la categoria del movimiento croquetas a Salud» y después «la cuenta es Cuenta Prueba»: la revisión muestra `__ref__debit-card-banco-ficticio-cuenta-prueba` y al confirmar sale «La referencia del plan todavía no existe. Revisa el orden de las acciones.» ([captura](capturas/telefono-43-cuenta-guardada.png)). Visto una vez. Ese texto es el ID que la app da a «Cuenta Prueba» (`manageDebitCards.ts:126`): por lectura, Gemini puso un ID válido en el campo de enlaces. `dropDeadReferences` (`aiCommandPlanner.ts:445`) solo descarta esos enlaces en los registros nuevos. No se vio la respuesta de Gemini.
5. **El teclado tapa el campo y «Interpretar» (riesgo 47).** Visto en las dos aperturas en que se midió: el teclado empieza en y=1557; el campo, en y=1920, y el botón, en y=2112 ([captura](capturas/telefono-teclado-tapa-campo.png)). Al cerrarlo, los dos quedan unos 170 px más arriba que al principio. No ocurrió en el emulador con 3.5E. Causa sin comprobar. Toda la prueba se hizo cerrando el teclado antes de enviar.
6. **Un gasto se llama «ingreso» (riesgo 48).** Al crear una cuenta para un gasto: «¿este ingreso de $25.000 COP se repetirá automáticamente en esta cuenta?» ([captura](capturas/telefono-42-pregunta-ingreso.png)). `aiCommandPlanner.ts:769` solo distingue transferencia o ingreso. Con «No», el movimiento se guardó como gasto. No se probó «Sí» en el teléfono; en Node solo guarda un dato informativo (riesgo 48 del [cierre](../cierre-fase3.md), en backlog).
7. **Identificador interno en el editor (riesgo 49).** Al editar una categoría nueva, el campo muestra `__ref__action-1-category-ref` ([captura](capturas/telefono-42-identificador-interno.png)).
8. **Plan vacío (riesgo 50).** «cambia la categoria de croquetas a Salud» dio «El plan debe contener entre 1 y 20 operaciones.», que no dice qué hacer. Con «del movimiento croquetas» funcionó. Una petición anterior que cambiaba categoría y cuenta a la vez tampoco dio borrador; su mensaje no se vio.

### Límites de la prueba en el teléfono

- **Registro:** no se pudo comprobar. El teléfono no guarda líneas de la app (0 líneas; nivel de registro `S`), así que el riesgo 16 sigue abierto. No se guardó ningún logcat.
- **Incidencias de la automatización:** un toque abrió Ajustes sin cambiar nada; otro envió la solicitud del paso 7 antes de tiempo; «atrás» sacó la app una vez. El panel de notificaciones tapó la app una vez y la prueba se pausó hasta que el propietario lo cerró. La app no se cerró sola.
- **Sin probar del riesgo 43:** la cuenta de destino, un nombre desconocido en un movimiento guardado, guardar el cambio de categoría y las suscripciones.
- **Quedan en la app de prueba:** 2 cuentas, 1 categoría, 1 subcategoría, 3 movimientos inventados y el borrador rechazado.

## Repetición en el teléfono con 3.5I

2026-12-22, autorizada por el propietario: una compilación arm64 de `d41ae9e6`, instalada con `adb install -r` sobre `com.smartfin.prueba` en el mismo HONOR CRT-NX3 (Android 15, API 35). Misma firma que 3.5H; los datos y la activación de la IA se conservaron. SHA-256 del APK, igual en el teléfono: `be45dc94852730900dd434f979d90b67d1585a34b3fb43d5972ac05f000ac431`. Automatizada con `adb`, con datos inventados y Gemini real; la clave no se leyó ni se tocó. Las peticiones se escribieron sin tildes. En las capturas se tapó la barra de estado.

| Prueba | Estado | Esperado | Observado |
|---|---|---|---|
| Riesgo 43, borrador guardado que 3.5H rechazaba | ejecutado | Usa la cuenta guardada y se confirma | Sí: «Cuenta Prueba · Banco Ficticio», sin `__ref__` ([captura](capturas/telefono-35i-43-borrador-guardado.png)). «croquetas» quedó en Salud y Cuenta Prueba; Cuenta Nueva recuperó $25.000 y el total no cambió |
| Riesgo 43, edición nueva de un movimiento guardado | ejecutado | Usa la cuenta o categoría nombrada, o pregunta | Sí, en tres correcciones: «Cuenta Nueva» y «Transporte» se usaron; «Cuenta Fantasma» se preguntó ([captura](capturas/telefono-35i-43-cuenta-desconocida.png)). Al responder «Cuenta Nueva» y confirmar se guardó; total $1.135.000 |
| Riesgo 43, movimiento nuevo | ejecutado | Usa la cuenta y la categoría nombradas | Sí: una sola corrección cambió Cuenta Prueba por Cuenta Nueva y Salud por Transporte. Guardado (−$15.000) |
| Riesgo 42, enlaces | ejecutado | Lo nuevo queda enlazado | Sí: cuenta, categoría y subcategoría aparecen como «se creará con este lote» ([captura](capturas/telefono-35i-42-revision.png)). Guardado con Jardin y Cuenta Semilla ([captura](capturas/telefono-35i-42-movimientos.png)); total $1.208.000 (+100.000 − 12.000) |
| Riesgo 42, ningún `__ref__` visible | ejecutado, **con fallo** | Ningún campo muestra `__ref__` | Las preguntas y la revisión no lo muestran. **Los editores de cuenta, categoría y subcategoría nuevas sí** (riesgo 49): `__ref__act-1-account-ref`, `__ref__act-1-category-ref` y `__ref__act-1-subcategory-ref` ([captura](capturas/telefono-35i-42-identificador-en-editor.png)). 3.5I no cambió esa parte |
| Riesgo 47, teclado abierto | ejecutado, **con fallo** | El campo se ve | **No se ve.** Pantalla de 1080 × 2388: teclado desde y=1557; campo, y=1905–2082; «Interpretar», y=2112–2256. Los dos quedan tapados por completo ([captura](capturas/telefono-35i-47-teclado.png)) |

**Visto además:** se repite el riesgo 48 («¿este ingreso de $12.000 COP…?» en un gasto). El editor de la subcategoría ofrece «Comida Perro», creada en la prueba anterior para otra categoría, aunque la categoría es la nueva «Jardin» (riesgo 52 del [cierre](../cierre-fase3.md)); no se eligió.

**Límites:**

- La app no muestra la subcategoría de un movimiento guardado: su enlace se vio en la revisión, no después de guardar.
- No se probó «Guardar» en un editor que muestra `__ref__…`, la cuenta de destino, las suscripciones ni una categoría desconocida.
- La prueba se pausó cuando un aviso de Bluetooth de Google tapó la app; siguió con permiso del propietario. «Atrás» sacó la app una vez.
- Quedan en la app de prueba 3 cuentas, 2 categorías, 2 subcategorías y 5 movimientos inventados, sin borrador pendiente.

## Comprobación en el teléfono con 3.5J

2026-12-22, autorizada por el propietario: una compilación arm64 de `ac4cd7b6`, instalada con `adb install -r` sobre `com.smartfin.prueba` en el mismo HONOR CRT-NX3 (Android 15, API 35). Misma firma que 3.5I; los datos y la activación de la IA se conservaron. SHA-256 del APK, igual en el teléfono: `1a8a0863bead5e4b47f1e4dc060e18c865057e881a22c50ac7eb656e8c444169`. Automatizada con `adb`, con datos inventados y Gemini real; la clave no se leyó ni se tocó. Las capturas no se publicaron.

| Riesgo | Estado | Esperado | Observado |
|---|---|---|---|
| 49, editores de cuenta, categoría y subcategoría nuevas | ejecutado | Campo vacío, sin `__ref__…`; guardar sin cambios conserva el enlace | Sí, en los tres. El lote con la categoría y la subcategoría se guardó; el de la cuenta se canceló |
| 52, gasto en la categoría nueva «Huerta» | ejecutado | No se ofrecen subcategorías de otras categorías | Sí, en la pregunta y en el editor. Al escribir «Comida Perro», que ya existía en otra categoría, se creó una propia de Huerta. Saldo: de $1.208.000 a $1.201.000 (−7.000) |
| 53, mover esa subcategoría, ya usada, a Transporte | ejecutado | Se rechaza sin guardar | Sí: «No se puede mover «Comida Perro» a otra categoría: ya la usan movimientos o suscripciones.» |
| 54, pasar el gasto a mano a Transporte | ejecutado (indirecto) | El gasto pierde la subcategoría de Huerta | Sí: la misma petición de mover la subcategoría se aceptó después, y Huerta quedó sin subcategorías |

**Límites:**

- La app no muestra la subcategoría de un movimiento guardado; por eso el 54 se comprobó con la regla del 53. «Guardar regla automática» se desactivó y no se probó.
- No se probaron transferencias, suscripciones ni la edición de un movimiento guardado.
- Con una categoría ya guardada, el editor muestra su ID (residuo del 49).
- Tras cambiar el gasto a mano, el borrador pendiente pidió generar la solicitud de nuevo, como está previsto cuando cambian los datos.
- Se añadieron a la app de prueba 1 categoría, 1 subcategoría y 1 movimiento inventados. Sin borrador pendiente.

## Comprobación en el teléfono con 3.5K

2026-12-22, autorizada por el propietario: dos compilaciones arm64 de 3.5K, sobre `d0063fe0` y antes de su commit, instaladas con `adb install -r` en el mismo HONOR CRT-NX3 (Android 15, 1080 × 2388, Gboard). La primera (SHA-256 `b2acab160d299f8d3a851a2377393ae8aaf6628a5efde7460de75cbe1c5b6476`) no ocultaba la barra inferior. La definitiva, igual en el teléfono: `726b5c140f0159f3205b2b8b036cfc6dfbc49bb6c26bb6a4128000efc5753cf0`. Posiciones leídas con `uiautomator`. El teclado empieza en y=1557.

| Comprobación | Antes (`ac4cd7b6`) | Con 3.5K |
|---|---|---|
| «Hablar con IA», primera apertura tras arrancar | Campo tapado en 3 de 4 | Visible en 9 de 9: campo en y=1170–1347, «Interpretar» también encima del teclado |
| «Hablar con IA», siguientes aperturas | Visible en 7 de 7 | Visible en 6 de 6 |
| «Hablar con IA», al cerrar el teclado | Hueco de 174 px | Sin hueco, 15 de 15 |
| Ajustes, campo con contraseña enfocado | No medido | Con la primera compilación lo tapaba la barra inferior (y=1320–1506). Con la definitiva la barra se oculta y el campo se ve |
| Movimientos, búsqueda | No medido | La barra se oculta y vuelve al cerrar el teclado, también tras pasar la app a segundo plano |
| Formulario de tarjeta de crédito (ventana aparte) | No medido | El último campo sube solo y se ve. No se guardó nada |

**Límites:** de las 15 aperturas de «Hablar con IA», 13 son de la primera compilación y 2 de la definitiva. No se probaron Android 14 o anterior, rotación, pantalla dividida, teclado flotante, otros teclados, bloqueo con el teclado abierto, letra al máximo ni los formularios de Suscripciones. No se leyó ni se tocó la clave, y no se añadieron datos.

## Confirmación del propietario en el teléfono

2026-12-23. Pasos hechos a mano por el propietario, que comunicó solo el resultado de cada uno. La última versión instalada en el teléfono era la definitiva de [3.5K](#comprobación-en-el-teléfono-con-35k).

| Paso | Resultado | Sin anotar |
|---|---|---|
| 9 Dictado con red | OK | — |
| 11 Permiso de micrófono | OK | Si se hizo con PIN, con huella o con ambos |
| 12 Revocar durante el dictado | OK | Segundos que tarda en apagarse el micrófono: no medido |
| 14 Letra grande | OK | — |

No hay capturas ni registro de estos pasos. Los pasos 5 (resto), 10, 13 y 15 (resto) siguen sin probar por decisión del propietario.

## Registro del dispositivo

Solo del emulador.

Se analizó en el equipo y no se guardó completo. En 98.671 líneas de toda la sesión, incluida la petición con la clave inventada, no aparecen la clave, `x-goog-api-key`, el texto de la solicitud, la cuenta ni la dirección de Gemini, y no hubo cierres inesperados. `app-log.txt` conserva solo las líneas de React Native y del dictado del proceso de prueba.

## Límites del emulador

- Emulador API 35 con teclado y voz de Google: no representa el teléfono, su reconocedor ni su Keystore por hardware.
- El registro solo cubre una solicitud **rechazada**; una respuesta correcta y una transcripción real no se probaron.
- No se probó huella ni reconocimiento de voz real.
