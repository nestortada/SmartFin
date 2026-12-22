# Validación en emulador de la prueba manual de la Fase 3 (etapa 3.6)

2026-12-22. Ejecuta en un emulador los pasos de la [prueba manual](../fase-3/PLAN.md#7-prueba-manual-propietario-en-36) que no necesitan una clave real de Gemini ni un teléfono. **No sustituye la prueba en el teléfono.** Autorizada por el propietario; datos sintéticos y una clave inventada.

**Resultado:** 12 pasos ejecutados (3 de ellos con una parte pendiente y uno con fallo), 1 no automatizable, 2 requieren teléfono y 5 requieren clave real. Aparecieron dos problemas: el [micrófono tras el bloqueo](#hallazgos) y un [botón tapado con letra y pantalla al máximo](#hallazgos).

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

## Registro del dispositivo

Se analizó en el equipo y no se guardó completo. En 98.671 líneas de toda la sesión, incluida la petición con la clave inventada, no aparecen la clave, `x-goog-api-key`, el texto de la solicitud, la cuenta ni la dirección de Gemini, y no hubo cierres inesperados. `app-log.txt` conserva solo las líneas de React Native y del dictado del proceso de prueba.

## Límites

- Emulador API 35 con teclado y voz de Google: no representa el teléfono, su reconocedor ni su Keystore por hardware.
- El registro solo cubre una solicitud **rechazada**; una respuesta correcta y una transcripción real no se probaron.
- No se probó huella ni reconocimiento de voz real.
