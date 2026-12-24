# Fase 3: cierre (privacidad y fiabilidad del asistente de IA)

22 de diciembre de 2026, America/Bogota. Rama `fase-3`, de `3800d81b` (`main`) a la implementación de 3.5K. La documentación del cierre (3.6) se escribió sobre `87afadc6` y se actualizó con 3.5C, 3.5D, 3.5E, 3.5F, 3.5G, 3.5H, 3.5I, 3.5J y 3.5K.
Validación Android: campaña del Keystore aprobada en emuladores API 24 y API 35. Prueba manual en el emulador API 35: [12 de 20 pasos ejecutados](validacion-fase3-6/README.md). **Prueba manual en el teléfono real (2026-12-22 y 2026-12-23): el riesgo 43 pasa con 3.5I, el 49 y del 52 al 54, con 3.5J, y el 47, con 3.5K; el propietario confirmó los pasos 9, 11, 12 y 14. Los pasos 5 (resto), 10, 13 y 15 (resto) quedan sin probar por decisión suya.**
([PLAN.md](fase-3/PLAN.md) §7). Merge a `main`: pendiente de la autorización del propietario, con «Create a merge commit», sin squash ni rebase.

## 1. Estado inicial

- 3.0: 0 errores de TypeScript y de ESLint (9 advertencias), hooks 357/357; Jest 135 suites aprobadas y 7 omitidas, 2308 pruebas aprobadas y 14 omitidas;
  reproducciones 4/4 suites y 6/6 pruebas. Esa línea base no valida el código de la fase.
- Defectos de partida (§1 del plan): la IA enviaba datos sin activación, la clave iba dentro del APK, el aviso «Nunca se envían saldos» era falso y «10,005» se leía 10.005 sin preguntar.

## 2. Qué cambió, por etapa

| Etapa | Cambio | Commits (reproducción → implementación) |
|---|---|---|
| 3.0 | Plan, inventario y línea base | `879ae633`, `a42d0206` |
| 3.1 | Formato es-CO en el prompt y guarda de importes que solo añade preguntas | `1f6d73d3` → `543009a4` |
| 3.2 | Contrato exacto de lo que sale; cuentas cerradas y del sistema excluidas | `5169426f` → `3005b0f5` |
| 3.3A | Consentimiento versionado; el servicio rechaza antes de `fetch` | `0cc40037` → `1a9f43f3` |
| 3.3B | Interruptor, divulgación, puerta en «Hablar con IA» y micrófono sujeto al consentimiento | `12d13d7e` → `299e193e` |
| 3.4A | Clave del usuario en el Keystore; retirados `react-native-config`, `dotenv.gradle` y `.env.example` | `7a23e717` → `33d78dda` |
| 3.4B | Campo de la clave en Ajustes y nueva divulgación (versión `2026-12-20`) | `c50e7b53` → `bd947ba1`, `4e8e1cd1` |
| 3.4, cierre | Campaña del Keystore, [evidencia](validacion-fase3-4/README.md) | `aef4c991` … `76e73e00` |
| 3.5A | Tasas, respuestas libres, coincidencias ambiguas, más campos y correcciones | `9b825c48` → `c4ab93d6` |
| 3.5B | Cuentas del planificador, 400 por clave inválida, cuota de manejo, moneda y espacios | `61228a34` → `df90a593`; `f01407d5` → `87afadc6` |
| 3.5C | D-G7 7(a), 7(c) y 7(d), y corte del dictado al salir; pedida por el propietario tras el cierre documental (2026-12-22) | `2bcc59ce` → `54f2aeea` |
| 3.5D | Riesgos 31 y 36, y la fuga del 37; pedida por el propietario (2026-12-22) | `8ecb68e0` |
| 3.5E | Riesgos 32 y 39, vistos en el emulador; pedida por el propietario (2026-12-22) | `58532902` |
| 3.5F | Residuo del riesgo 32, visto al repetir el paso 11; pedida por el propietario (2026-12-22) | `4c1c1243` |
| 3.5G | Riesgo 41, visto por el propietario en el teléfono; pedida por el propietario (2026-12-22) | `474647d1` |
| 3.5H | Riesgos 42 y 43; pedida por el propietario (2026-12-22) | `27fec082` |
| 3.5I | Fallo del riesgo 43 visto en el teléfono; pedida por el propietario (2026-12-22) | `d41ae9e6` |
| 3.5J | Riesgos 49 y 52, vistos en el teléfono y reproducidos en Node, y riesgos 53 y 54, hallados al revisarlos; aprobada por el propietario (2026-12-22) | `ac4cd7b6` |
| 3.5K | Riesgo 47, el teclado tapaba el campo; aprobada por el propietario (2026-12-22) | El commit que añade esta fila |

## 3. Decisiones

| Id | Estado final |
|---|---|
| D-G1 Activación | Aprobada (2026-12-19) y aplicada en 3.3. Textos aprobados el 2026-12-19 y el 2026-12-20 |
| D-G2 Puerta en el servicio | Aprobada (2026-12-19) y aplicada en 3.3A y 3.3B |
| D-G3 Clave de Gemini | Aprobada la opción **A** (2026-12-20): clave del usuario en el Keystore. Aplicada en 3.4 |
| D-G4 Minimización | Aprobada como se propuso (2026-12-19, tablero de 3.2) y aplicada. La tabla del §2 del plan aún dice «Propuesta»; solo la cambia el propietario |
| D-G5 Voz | Aprobada (2026-12-19) y aplicada en 3.3B, con el límite del riesgo 1 |
| D-G6 Formato numérico | Aprobada con su tabla (2026-12-19) y aplicada en 3.1, 3.5A y 3.5B |
| D-G7 Planificador | Aprobada (2026-12-19) y **aplicada**: 7(b) en 3.2; 7(a), 7(c) y 7(d) en 3.5C. El tablero había dado 3.5 por hecha sin ellos; se detectó al contrastar el código en 3.6 |
| Prueba manual en el teléfono | Decisión del propietario (2026-12-23): los pasos 5 (resto), 10, 13 y 15 (resto) quedan **sin probar y documentados**. No se dan por aprobados. Los pasos 9, 11, 12 y 14 [pasan, confirmados por el propietario](validacion-fase3-6/README.md#confirmación-del-propietario-en-el-teléfono) (2026-12-23) |
| Riesgos abiertos | Decisión del propietario (2026-12-23): los riesgos 6, 38, 40, 44, 45, 46, 50 y 51, y los restos del 31, 49 y 52 a 54, pasan al [backlog de la Fase 4](#backlog-de-la-fase-4) y **no bloquean la fusión** |

**Tabla de lecturas de D-G6** (fuente ejecutable: `__tests__/aiNumberFormat.test.ts`):

| Resultado | Textos |
|---|---|
| No pregunta | «50.000», «$ 50.000», «50000», «50 mil» y «50k» → 50000; «1.250,50» → 1250,5; «10,50» y «10.5» → 10,5; «1.500» y «1,5k» → 1500; «1500.50» → 1500,5; «1.500.000» → 1500000; «2 millones» → 2000000; «2,5 millones» y «2.5 millones» → 2500000 |
| Pregunta | «50,000» ($50 o $50.000), «1,250.50» ($1.250,50), «10,005» ($10.005) y «1.25.000» (campo libre). También cualquier importe del modelo que no coincida con el texto |
| Rechaza antes de la red | «0,004» (D5: máximo dos decimales) |

## 4. Invariantes y cómo se verifican

| Invariante | Verificación |
|---|---|
| Sin consentimiento vigente no se llama a `fetch` | `aiConsentPhase3`, `aiConsentScreenPhase3` |
| Lo que sale es un contrato fijo, sin saldos, deuda, movimientos ni notas del catálogo | `aiDataContract` (petición exacta y valores centinela) |
| La clave no llega a SQLite, borradores ni errores | `geminiKeyKeystorePhase3`, `geminiKeySettingsPhase3`; en la campaña 3.4, cifrada en reposo y ausente del logcat |
| La IA solo propone; un importe no cambia sin confirmación | `aiNumberFormat`, `aiAmountGuards`, `aiPlannerPhase3_5B` |
| Desactivar no pierde borradores: se confirman o cancelan sin red (con preguntas pendientes, hay que responderlas antes: riesgo 3) | `aiConsentPhase3`, `aiConsentScreenPhase3` |
| No cambian reglas contables, esquema ni migraciones | Diff de la fase sin cambios en `src/database/`; `financial-reviewer` en 3.1, 3.2, 3.3A y 3.5 |

## 5. Hipótesis de 3.0: reconocimiento de voz en el dispositivo

- **Confirmado por lectura del código de `rn-speech-recognition`:** el modo en el dispositivo (`requiresOnDeviceRecognition`) solo se usa desde Android 13 (API 33). Por debajo, la librería solo pide `EXTRA_PREFER_OFFLINE`.
- **Sin verificar:** que funcione en un dispositivo real y con es-CO. SmartFin no lo activa (D-G5), así que tampoco lo cubre la prueba manual.

## 6. Riesgos residuales y pendientes

Severidad: **alta** (fallo de privacidad o de dinero probable), **media** (posible en uso normal, con límite conocido), **baja** (raro, solo molesto o con otra barrera). No hay ninguno de severidad alta conocido.

**Detectados en este cierre** (los puntos 1 a 4 se corrigieron en 3.5C; se conserva la numeración)

1. **Corregido.** Salir de «Hablar con IA», o pasar la app a segundo plano, aborta el reconocedor; un permiso concedido después de salir de la pantalla ya no lo arranca. Probado con un reconocedor simulado y en el teléfono por el propietario (paso 12, 2026-12-23; los segundos que tarda en apagarse el micrófono, no medidos). Queda el riesgo 32.
2. **Corregido.** 7(a): editar con la IA una compra a crédito de «Tarjeta por clasificar» conserva el medio crédito, la pista de la tarjeta, las cuotas y todos los saldos. Si la pista o el texto coinciden con una tarjeta real, la edición se rechaza sin escrituras y pide elegirla expresamente, porque moverla sumaría deuda. El formulario manual, en cambio, sí la mueve.
3. **Corregido.** 7(c): «Cancelar borrador» está siempre que hay borrador. Una corrección en curso ya no lo repone, y un fallo al cancelar se avisa.
4. **Corregido.** 7(d): editar o cerrar una cuenta débito que se llama igual que un préstamo activo pregunta, también si Gemini propone el ID, y solo ofrece cuentas débito activas. La revisión final nombra la cuenta elegida, no la que propuso el modelo. Cambia lo que fijaba una prueba de E3 (`debitAccountTargetPhase1b3D`); el préstamo sigue sin ser un destino.
5. **Baja.** Revocar o quitar la clave con una solicitud en curso no la cancela, y su único reintento puede salir (unos 40 s como máximo). La divulgación dice «no se envía nada más».
6. **Media.** `rn-speech-recognition` escribe en el logcat la transcripción del dictado, parcial y final, también en release. La puede leer quien tenga ADB o un informe de errores. Por lectura; corregirlo exige cambiar o parchear la librería.

**Importes** (el propietario decidió documentarlos, no corregirlos)

7. **Media.** La cuota de manejo que propone el modelo no se compara con el texto; solo se validan las respuestas y ediciones.
8. **Media.** «10$20» como respuesta libre se lee 1020.
9. **Media.** «1 250,000» como respuesta libre se lee 1250.
10. **Media.** «10, 20» como respuesta libre se lee 10,2.
11. **Baja.** Un importe en palabras no se comprueba si el texto no tiene cifras; si hay otras cifras (fecha, cuotas), pregunta de más.
12. **Baja.** «15 por ciento» en palabras no se excluye como importe.
13. **Baja.** «tasa 0,2899», sin «%», «EA» ni «EM», se rechaza con el mensaje de D5.
14. **Baja.** Un saldo inicial 0 propuesto por el modelo no se compara con el texto.

**Sin verificar en un dispositivo**

15. **Resuelto (2026-12-22).** El 400 real con una clave inválida trae `API_KEY_INVALID`, y la app muestra «Gemini rechazó la clave. Revisa tu clave de Gemini en Ajustes.»
16. **Baja** (antes media). Que el `fetch` de Android no registre el cuerpo ni las cabeceras en el logcat. En el emulador API 35 no quedó rastro de una solicitud rechazada; falta una respuesta correcta.
17. **Baja.** `\p{L}` en Hermes: el compilador de Hermes del proyecto acepta la expresión; su resultado en ejecución no está verificado.
18. **Baja.** Teclado y reconocedor del teléfono, y TalkBack: los pasos 5, 10 y 13 quedan sin probar por decisión del propietario (2026-12-23). Los pasos 9 y 12 pasan en el teléfono (propietario, 2026-12-23). Botón atrás y error `network` del dictado, comprobados en el emulador; letra grande, en el riesgo 39.

**Clave y Keystore**

19. **Media.** La clave puede quedar en el portapapeles y en el historial del teclado, y Ajustes no usa `FLAG_SECURE`. El campo está enmascarado.
20. **Resuelto (2026-12-22).** Las builds anteriores a 3.4 llevaban dentro la clave antigua; se comprobó en los tres APK de `android/app/build`. El propietario confirmó que la revocó (no se comprobó contra Google) y la carpeta se borró. No se encontró en los 18 APK de los workspaces `C:/sf-*` ni en el historial de Git. Queda una copia, ya sin uso, en la caché local `android/.gradle`.
21. **Baja.** El Keystore se probó por software en emuladores, no con hardware (TEE o StrongBox).
22. **Baja.** De las entradas corruptas solo se probó la ruta AEAD (etiqueta GCM inválida); las demás, por lectura.
23. **Baja.** La campaña solo inspeccionó un archivo, `smartfin_secrets.xml`; que la clave no se escriba en otro sitio se apoya en el código y en Jest.

**Código y proceso**

24. **Baja.** Un error de `fetch` que no sea de red ni de tiempo se relanza con su mensaje original. No se ha visto en React Native.
25. **Baja.** `android-native-reviewer` no se invocó en la 3.3A, que no tocó código nativo. Sí revisó la 3.4A.
26. **Baja.** Sin prueba automática: el cableado de `AppNavigator` y la corrección sobre un plan `update` sin campos tocados.

**Para la Fase 5**

27. **Media.** H1 de seguridad de 3.3A: la captura copia `app_settings` completa. Una restauración no debe traer `aiConsentVersion`.
28. **Media.** Regresiones Android heredadas de 1a.4B, sin ejecutar en esta fase.
29. **Baja.** Una copia SQLite incluye los borradores de IA. La publicación de respaldos está desactivada (`BACKUP_PUBLICATION_UI_ENABLED`).
30. **Baja.** Sin `dataExtractionRules`, la transferencia entre dispositivos de Android 12+ podría copiar SQLite (anterior a la fase). La clave cifrada no se puede leer sin su alias.

**Detectados al corregir 3.5C** (31, 35, 36 y 37 se corrigieron en 3.5D; se conserva la numeración)

31. **Corregido en 3.5D** (aprobado por el propietario, 2026-12-22). Cada edición con la IA repetía el prefijo y las cuotas en las notas, y una compra pasada de 3 cuotas a 1 recuperaba el plan de 3 en la siguiente edición. Ahora la fila del plan es la única fuente y las notas se limpian al editar. **Residuo, medio:** las notas que versiones anteriores dejaron repetidas y que la IA no vuelva a tocar aún pueden mostrar cuotas viejas, o recrear el plan desde el formulario manual o el cambio rápido, que leen la nota. **Residuo corregido en la 4.2B** (`b2db4be5`): leen el plan; sin plan, la nota solo rellena el editor visible.
32. **Corregido en 3.5E y 3.5F, y comprobado con PIN en el emulador API 35.** Con PIN o huella, conceder el permiso de micrófono arrancaba el dictado detrás de la pantalla de bloqueo. 3.5E impidió que siguiera y descarta el texto tardío, pero aún arrancaba hasta 175 ms en 2 de 5 intentos. Desde 3.5F el dictado arranca en un render que ya incluye el bloqueo pedido: 0 arranques en 15 intentos ([repetición](validacion-fase3-6/README.md#repetición-del-paso-11-con-35f)). En el teléfono, el paso 11 pasa (propietario, 2026-12-23); no anotó si con PIN, con huella o con ambos. Sin prueba automática: que `AppNavigator` pase su bloqueo a la pantalla.
33. **Baja.** 7(d) no vuelve a preguntar si el usuario ya respondió qué cuenta y una corrección posterior cambia a otra que también se llama como un préstamo. Se elige la débito, nunca el préstamo.
34. **Baja.** Si el modelo enviara `answeredFields`, que el esquema no pide, la primera interpretación lo aceptaría y se saltarían la pregunta de 7(d) y la guarda de importes.
35. **Corregido en 3.5D.** Si el registro tocado desaparece, se vuelve a preguntar; no se sustituye por otro con el mismo nombre.
36. **Corregido en 3.5D.** La revisión nombra el registro al que apunta el ID, aunque Gemini envíe el nombre de otro.
37. **Corregido en 3.5D antes de publicarse.** Desde `54f2aeea`, tocar un movimiento guardaba su descripción, importe y fecha en el plan, que se envía a Gemini al corregir. Un borrador creado con ese commit los conserva: si se instaló, cancela el borrador activo.
38. **Baja.** Al corregir un borrador sobre un movimiento se envía su identificador interno, que revela cuándo se creó. El aviso solo nombra los de cuentas, categorías y subcategorías. Cambiar el texto obliga a pedir otra vez el consentimiento.

**Detectado en la prueba en el emulador**

39. **Corregido en 3.5E y comprobado en el emulador API 35.** Con el tamaño de letra y el de pantalla al máximo a la vez, el campo de texto tapaba «Revisar y activar» en «Hablar con IA». Ahora el campo ocupa su propio espacio y no se superpone. Jest no calcula tamaños: la prueba solo comprueba el estilo. Con el teclado abierto a ese tamaño, «Interpretar» también se ve entero.
40. **Salir de la app justo al tocar el micrófono (bajo, sin reproducir).** Con el permiso ya concedido, si la app pasa a segundo plano antes de que el dictado arranque, podría arrancar después del corte. Ya podía ocurrir antes de 3.5F, que alarga la ventana lo que tarda un render. Corrección posible: no arrancar con la app en segundo plano.
41. **Corregido en 3.5G; el propietario confirmó en el teléfono que funciona (2026-12-22).** Gemini podía enlazar un registro nuevo con una categoría, subcategoría o cuenta que su plan no creaba. SmartFin preguntaba el dato, pero conservaba el enlace roto y rechazaba todo el lote al confirmar, sin escribir nada («La referencia del plan todavía no existe»). Ahora el enlace roto se descarta en los registros nuevos y se pregunta el dato; en las ediciones se sigue rechazando. Un borrador guardado con la versión anterior también se puede confirmar. Una corrección que enlaza otro registro ya no recupera la respuesta anterior ni la subcategoría de la categoría anterior. No se vio la respuesta real de Gemini: el fallo se reprodujo en Node con el mismo mensaje. Sin prueba propia, solo por lectura: una suscripción, la categoría de una subcategoría nueva y una compra a cuotas con el enlace roto.
42. **Corregido en 3.5H y comprobado en el teléfono (2026-12-22), también con 3.5I; el editor aún muestra el identificador interno (riesgo 49).** Al escribir una categoría, subcategoría o cuenta nueva en un borrador se perdía el enlace: se volvía a preguntar el dato y la nueva se creaba aunque se eligiera otra. Ahora queda enlazada, tiene el tipo del movimiento y, si después se elige otra, se retira del lote. Cambiar la categoría descarta la subcategoría anterior.
43. **Corregido en 3.5I y [comprobado en el teléfono](validacion-fase3-6/README.md#repetición-en-el-teléfono-con-35i) (2026-12-22).** Con 3.5H, al corregir en el teléfono la cuenta de un movimiento guardado, la revisión mostraba un identificador interno y al confirmar se rechazaba el lote, sin guardar nada ([detalle](validacion-fase3-6/README.md#hallazgos-en-el-teléfono)). Por lectura, Gemini pone el ID de una cuenta existente en el campo de enlaces, y en las ediciones ese enlace no se resolvía ni se descartaba. Ahora, si es el ID de un registro válido, se usa ese registro. Si no se reconoce, o contradice el nombre indicado, al editar un movimiento se pregunta y no se escribe nada antes de la respuesta; en un registro nuevo decide el nombre o se pregunta. Una cuenta de destino enlazada a un gasto se sigue rechazando al confirmar. Lo que hizo 3.5H: Una corrección que solo nombraba otra cuenta o categoría conservaba la anterior. Ahora usa la nombrada o pregunta si no la encuentra, también en la cuenta de destino y al editar un movimiento guardado, donde el nombre desconocido se ignoraba. Al editar, cambiar la categoría ya no conserva la subcategoría de la anterior. Las suscripciones se revisaron solo por lectura.
44. **Otros enlaces incoherentes del plan (bajo, previo, por lectura).** Un enlace a una acción posterior se rechaza al confirmar. Uno a una acción de otro tipo no se detecta al preguntar.
45. **«Sin categoría» no tiene efecto al editar con la IA un movimiento guardado (medio, previo, reproducido en Node).** Confirma sin error y conserva la categoría o subcategoría guardada. Obedecerlo sin más podría borrar categorías, porque Gemini usa el mismo valor vacío para «dato no indicado». La pregunta nueva de 3.5H no ofrece esa opción; el editor de campos sí. **Corregido en la 4.2B** (`8047f5ee`, `5339ee28`, `831a5d43`).
46. **Casos límite de las correcciones de la IA (bajo).** Una cuenta escrita como respuesta y después pedida por separado se retira del lote si nada la usa. Con el lote en su límite de 20 acciones, reemplazar un registro nuevo por otro da error. Repetir un nombre duplicado o una subcategoría inactiva puede provocar una pregunta de más. Si Gemini usa el nombre de un banco y otra cuenta se llama igual, gana esa cuenta; el borrador la muestra antes de confirmar. Pasar un gasto a ingreso sin indicar categoría conserva la de gasto, y editar una subcategoría con una categoría desconocida conserva la suya sin avisar (previos).

**Detectados en la revisión de 3.5I**

51. **Datos contradictorios de Gemini que aún no se preguntan.** Al editar un movimiento guardado, si da el ID de una cuenta y el nombre de otra, se usa el ID sin avisar (medio, previo, reproducido en Node). Si solo da un ID de categoría que no existe, ese cambio se pierde sin avisar (previo, por lectura). En un registro nuevo, si el ID y el enlace se contradicen, se usa el ID (bajo, previo). Un movimiento nuevo sin tipo, con una subcategoría de ingreso, conserva la categoría de ingreso aunque se responda «Gasto» (bajo, por lectura; ya pasaba con el ID). Se rechazan al confirmar, sin preguntar ni escribir: editar una subcategoría con un enlace a una categoría desconocida, borrar un movimiento con un enlace no reconocido y, por lectura, corregir hacia una cuenta nueva sin `clientRef` que se llame como otra guardada (bajo). **En la 4.2B** (`ee488a7b`, `5339ee28`) los dos primeros casos se preguntan, también en una corrección; los bajos siguen aplazados.

**Detectados en la prueba en el teléfono** ([detalle](validacion-fase3-6/README.md#hallazgos-en-el-teléfono))

47. **Corregido en 3.5K y [comprobado en el teléfono](validacion-fase3-6/README.md#comprobación-en-el-teléfono-con-35k) (2026-12-22); medio.** En el HONOR con Android 15, el teclado tapaba el campo y «Interpretar» en «Hablar con IA» casi siempre en la primera apertura (3 de 4) y no en las siguientes (0 de 7); al cerrarlo quedaba un hueco de 174 px. Android 15 ya no encoge la ventana (`targetSdk` 36), y React Native avisa del teclado una sola vez; se deduce, sin verlo por dentro, que a veces lo hace antes de conocer su altura. Ahora `MainActivity` reserva ese espacio desde API 35, en todas las pantallas, y la barra inferior se oculta con el teclado abierto porque, si no, tapaba el campo de Ajustes. Sin comprobar: Android 14 o anterior, donde solo cambian la barra y el ajuste de «Hablar con IA»; rotación, pantalla dividida y teclado flotante.
48. **Al crear una cuenta para un gasto, la pregunta lo llama «ingreso» (bajo, antes medio; previo). En backlog por decisión del propietario (2026-12-22): no bloquea la fusión.** Reproducido en Node con un script desechable, con el mismo resultado en `main` y en `fase-3`; la pregunta viene de `906ee3e2`. «Sí» no crea movimientos, suscripciones ni recordatorios, y no cambia saldos ni ingresos: pide aparte importe, frecuencia y tipo, y los guarda como dato informativo de la cuenta nueva. Según el código, se ven y se editan en la revisión final. Lo peor que puede pasar es que la cuenta muestre un ingreso recurrente que no existe. «Sí» no se probó en el teléfono. Al corregirlo: no llamar «ingreso» al gasto y revisar «automáticamente», porque la app no registra esos ingresos sola.
49. **Corregido en 3.5J y [comprobado en el teléfono](validacion-fase3-6/README.md#comprobación-en-el-teléfono-con-35j) (2026-12-22).** El editor de la revisión mostraba identificadores internos de lo nuevo, como `__ref__action-1-category-ref` (visto con 3.5I). Guardar sin cambios conservaba el enlace, pero borrar el primer carácter proponía crear un registro con ese texto. Ahora el campo aparece vacío, la opción sigue marcada y guardar sin cambios conserva el enlace. **Residuo, bajo (previo):** con una categoría ya guardada, el campo aún muestra su ID (visto en el teléfono); con una cuenta, por lectura.
50. **Mensaje poco útil y preguntas de más (bajo).** Si Gemini no propone nada, sale «El plan debe contener entre 1 y 20 operaciones.» A veces se pregunta una cuenta o categoría ya indicada.
52. **Corregido en 3.5J y [comprobado en el teléfono](validacion-fase3-6/README.md#comprobación-en-el-teléfono-con-35j) (2026-12-22); medio, antes bajo; previo, igual en `main`.** Con una categoría nueva en el borrador se ofrecían subcategorías de otras, y al confirmar se escribía un movimiento con categoría y subcategoría que no se corresponden. También ocurría al responder la pregunta, al escribir el nombre, si lo proponía Gemini y al editar un movimiento guardado. No cambiaba importes ni saldos. Ahora no se ofrecen; en un movimiento nuevo se pregunta la subcategoría, en una transferencia se retira y, como última defensa, al confirmar se rechaza el lote sin escribir nada. Una pareja incoherente ya guardada se conserva si la edición no la toca; no se comprobó si los datos reales contienen alguna. **Residuos, bajos, sin escritura incorrecta:** una suscripción con categoría nueva y una subcategoría guardada de otra se rechaza con un mensaje poco claro (previo), y si el mismo lote edita una categoría y le añade una subcategoría, esta puede preguntarse de más. Si Gemini pone la subcategoría nueva después del movimiento y nombra su categoría solo por texto, al confirmar puede volver a preguntarse o, en una transferencia, fallar hasta reabrir el borrador (por lectura).
53. **Corregido en 3.5J y [comprobado en el teléfono](validacion-fase3-6/README.md#comprobación-en-el-teléfono-con-35j) (2026-12-22); medio, previo.** Mover con la IA una subcategoría guardada a otra categoría dejaba incoherentes los movimientos que ya la usaban, porque conservan la categoría anterior; no cambiaba importes. Decisión del propietario (2026-12-22): impedir el cambio, no reclasificar. Si la usa algún movimiento o suscripción, en cualquier estado, al confirmar se rechaza el lote sin escribir nada. Se puede renombrar, y mover si nada la usa. **Residuo, bajo:** una subcategoría que ya se movió antes de esta regla tampoco se puede devolver con la IA; hay que corregir sus movimientos.
54. **Corregido en 3.5J y [comprobado en el teléfono](validacion-fase3-6/README.md#comprobación-en-el-teléfono-con-35j) (2026-12-22) de forma indirecta y sin «Guardar regla automática»; medio, previo, igual en `main`, sin IA.** Recategorizar a mano desde Movimientos conservaba la subcategoría de la categoría anterior: un movimiento de Mascotas y Comida Perro pasaba a Alimentación y Comida Perro. «Aplicar a futuros» lo hacía en todos los movimientos con la misma descripción o comercio. No cambiaba importes. Ahora se quita la subcategoría si no pertenece a la categoría nueva. **Residuo, bajo:** las parejas incoherentes ya guardadas no se reparan solas; se corrigen al volver a elegir la categoría.
55. **Cobertura de Android (bajo).** La Fase 3 solo se probó en Android 15 (HONOR) y en emuladores API 24 y 35; el ajuste del teclado de la 3.5K, que solo actúa en Android 15 o posterior, no se ha visto en Android 14 o anterior (propietario único con Android 15).

### Backlog de la Fase 4

Decisión del propietario (2026-12-23): nada de esta lista bloquea la fusión. El detalle está en el riesgo del mismo número. Que figure aquí no autoriza a implementarlo.

| Riesgo | Severidad | Qué corregir |
|---|---|---|
| 6 | Media | Que la librería de voz no escriba la transcripción del dictado en el logcat; exige cambiarla o parchearla |
| 31 (resto) | Media, corregido en la 4.2B | Limpiar las cuotas repetidas en notas antiguas, para que el formulario manual y el cambio rápido no recreen un plan viejo |
| 38 | Baja | No enviar el identificador interno del movimiento, o nombrarlo en el aviso y pedir otra vez el consentimiento |
| 40 | Baja, sin reproducir | No arrancar el dictado si la app ya está en segundo plano |
| 44 | Baja | Detectar al preguntar, y no al confirmar, los enlaces a una acción posterior o de otro tipo |
| 45 | Media, corregido en la 4.2B | Que «Sin categoría» se aplique al editar un movimiento guardado, distinguiéndolo de «dato no indicado» |
| 46 | Baja | Resolver los casos límite de las correcciones: cuenta retirada del lote, límite de 20 acciones, preguntas de más y categorías conservadas sin avisar |
| 48 | Baja | No llamar «ingreso» a un gasto al crear una cuenta, y revisar «automáticamente» (en backlog desde el 2026-12-22) |
| 49 (resto) | Baja | Mostrar el nombre, y no el ID, de una categoría o cuenta ya guardada en el editor de la revisión |
| 50 | Baja | Dar un mensaje útil cuando Gemini no propone nada, y no preguntar lo ya indicado |
| 51 | Media, corregido en la 4.2B; quedan los casos bajos | Preguntar cuando Gemini da datos contradictorios, sobre todo el ID de una cuenta y el nombre de otra |
| 52 (resto) | Baja | Aclarar el mensaje de una suscripción con subcategoría de otra categoría, y evitar preguntas repetidas o fallos por el orden del lote |
| 53 (resto) | Baja | Permitir devolver a su categoría una subcategoría movida antes de la regla |
| 54 (resto) | Baja | Detectar y ofrecer corregir las parejas de categoría y subcategoría incoherentes ya guardadas |

## 7. Resultados de verificación

Corrida del 2026-12-22 con el código de 3.5K (TZ America/Bogota, Node en Windows). Tras la corrida completa solo se corrigió un error de tipos en una prueba nueva, y se repitieron esa prueba, typecheck y el lint de ese archivo. La de `ac4cd7b6` (3.5J) dio 148 suites y 2606 pruebas aprobadas; la de `d41ae9e6` (3.5I) dio 146 suites y 2574 pruebas aprobadas; la de `27fec082` (3.5H) dio 146 suites y 2533 pruebas aprobadas; la de `474647d1` (3.5G) dio 146 suites y 2501 pruebas aprobadas; la de `4c1c1243` (3.5F) dio 145 suites y 2484 pruebas aprobadas; la de `58532902` (3.5E) dio 145 suites y 2483 pruebas aprobadas; la de `8ecb68e0` (3.5D) dio 144 suites y 2479 pruebas aprobadas; la de `54f2aeea` (3.5C) dio 144 suites y 2462 pruebas aprobadas; la de `87afadc6`, 143 y 2438; todas con 0 fallidas:

| Verificación | Resultado |
|---|---|
| `npm run typecheck` | Sin errores |
| `npm run lint` | 0 errores, 9 advertencias (las mismas que en 3.0) |
| Jest completo, en cuatro partes simultáneas (`--shard`) | 149 suites aprobadas, 7 omitidas (156); 2609 pruebas aprobadas, 14 omitidas (2623); 0 fallidas |
| `npm run test:reproductions -- --runInBand` | 4/4 suites, 6/6 pruebas; ninguna es de la Fase 3 |
| `npm run skills:check` y `git diff --check` | Copias idénticas; limpio |
| Pruebas de hooks | No repetidas en 3.6; última cifra, 357/357 en 3.5B |

- **Android:** solo la [campaña del Keystore](validacion-fase3-4/README.md) (8/8 ejecuciones en emuladores API 24 y API 35). Después de 3.5D, [prueba manual en el emulador API 35](validacion-fase3-6/README.md) con las versiones `bd947ba1` y `8ecb68e0`: 12 de 20 pasos ejecutados, uno con fallo (riesgo 39). Los pasos 11 y 14 se repitieron con `58532902` (3.5E): el 14 pasa y el 11 dejaba un residuo. El 11 se repitió con `4c1c1243` (3.5F) y pasa 15 de 15. El propietario probó `4c1c1243` en su teléfono y encontró el riesgo 41; con `474647d1` (3.5G) confirmó que está corregido. Los demás resultados del teléfono están por registrar. 3.5H (`27fec082`) se probó en el teléfono el 2026-12-22: [resultados](validacion-fase3-6/README.md#prueba-en-el-teléfono-con-35h), con un fallo (riesgo 43). 3.5I (`d41ae9e6`) se compiló una vez para arm64 y [se probó en el teléfono](validacion-fase3-6/README.md#repetición-en-el-teléfono-con-35i) el 2026-12-22, solo los riesgos 42, 43 y 47: el 43 pasa; el 47 y el 49 fallan. 3.5J (`ac4cd7b6`) se compiló una vez para arm64 y [se probó en el teléfono](validacion-fase3-6/README.md#comprobación-en-el-teléfono-con-35j) el mismo día, solo los riesgos 49 y 52 a 54: pasan, con los límites indicados allí. 3.5K se compiló dos veces para arm64 y [se probó en el teléfono](validacion-fase3-6/README.md#comprobación-en-el-teléfono-con-35k) el mismo día, solo el riesgo 47: pasa. El 2026-12-23 el propietario [confirmó en el teléfono](validacion-fase3-6/README.md#confirmación-del-propietario-en-el-teléfono) los pasos 9, 11, 12 y 14: pasan.
- **Revisores:** en 3.6, `security-privacy-reviewer` aprobó con condiciones y sus correcciones de texto están aplicadas. En 3.5C, `financial-reviewer` y `test-reviewer` aprobaron la versión final; `security-privacy-reviewer` y `code-quality-reviewer` aprobaron con condiciones la primera versión, y sus hallazgos se corrigieron o figuran en los riesgos 31 a 36. En 3.5D, `financial-reviewer` y `test-reviewer` aprobaron la versión final; `security-privacy-reviewer` y `code-quality-reviewer`, con condiciones, la versión anterior al último ajuste. En 3.5E, `security-privacy-reviewer`, `test-reviewer` y `code-quality-reviewer` aprobaron con condiciones; las dos de código se aplicaron después (descartar el texto tardío y ampliar el límite de tiempo de la prueba) y no se volvieron a revisar. Las de Android se comprobaron después en el emulador, con PIN. En 3.5F, `code-quality-reviewer` y `test-reviewer` aprobaron, y `security-privacy-reviewer` aprobó a condición de repetir el paso 11, ya cumplida. En 3.5G, `financial-reviewer` y `code-quality-reviewer` aprobaron la versión final, después de corregir los fallos que encontraron en las dos anteriores. En 3.5H, `financial-reviewer` y `test-reviewer` aprobaron la versión final; `code-quality-reviewer`, la anterior al último ajuste de una condición. Sus hallazgos se corrigieron o figuran en los riesgos 45 y 46. En 3.5I, `financial-reviewer` y `test-reviewer` aprobaron la segunda versión y `code-quality-reviewer` la aprobó con la condición de ejecutar pruebas y typecheck, ya cumplida. La primera versión tenía un fallo alto (un enlace válido ganaba al nombre contradictorio), corregido. Después solo se añadieron 4 pruebas, que `test-reviewer` también aprobó. Lo demás figura en el riesgo 51. En 3.5J, `financial-reviewer`, `test-reviewer` y `code-quality-reviewer` aprobaron la segunda versión. Después se corrigió un hallazgo bajo (una transferencia corregida podía fallar al confirmar) y se añadieron pruebas; lo demás figura en los riesgos 49 y 52. El arreglo del 53 lo aprobaron `financial-reviewer` y `code-quality-reviewer`; sus notas figuran en los riesgos 53 y 54. El del 54 lo aprobaron `code-quality-reviewer` y, con la condición de corregir ese error de tipos, ya aplicada, `financial-reviewer`.

**Veredicto:** **lista para fusionar** (2026-12-23). El propietario confirmó en el teléfono los pasos 9, 11, 12 y 14. El 5 (resto), el 10, el 13 y el 15 (resto) quedan sin probar por decisión suya (§3), y los riesgos abiertos, en el [backlog de la Fase 4](#backlog-de-la-fase-4). La fusión necesita la autorización del propietario y debe hacerse con «Create a merge commit», porque el plan y este cierre citan commits por hash.

Siguiente etapa: Fase 4 (UX), no iniciada.
