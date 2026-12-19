# Fase 3 — Privacidad y fiabilidad del asistente de IA

> Ruta en el repositorio: `docs/fase-3/PLAN.md`. Es la fuente de verdad de esta fase.
> Claude Code lo lee al empezar cada sesión y actualiza el **tablero** (§8) al terminarla. Una etapa por sesión.
> Solo el propietario modifica las secciones 1 a 4.
> Base: `main` en `3800d81` (Fase 2 fusionada). Los hechos de §1 los verificó el revisor por lectura estática; la etapa 3.0 los reconfirma.

## 1. Objetivo y alcance

Que ningún dato salga del dispositivo hacia Gemini sin una activación explícita, informada y revocable; que lo que sale esté
acotado por una prueba y descrito con exactitud; que la clave de Gemini deje de ir dentro del APK (según D-G3); que el asistente
no malinterprete importes; y que la documentación coincida con el código.

| # | Hallazgo | Evidencia |
|---|---|---|
| 1 | **[C] No hay activación.** El aviso de `AiAssistantScreen.tsx` es texto pasivo. Cualquier uso envía datos: `createGeminiCommandService()` sin argumentos llama a la red (`useAiAssistantController.ts:140` interpreta, `:234` revisa). | Es el único punto de red de `src/` (`geminiCommandService.ts`, `fetch`). |
| 2 | **[C] Clave compilada.** `Config.GEMINI_API_KEY` (`geminiCommandService.ts:166`) viene de `react-native-config`, que `android/app/build.gradle:10` aplica con `dotenv.gradle`. Que la clave quede en el APK es el diseño de la librería. **[H]** Su extracción no se probó en esta revisión. | `.env.example`; error «Falta GEMINI_API_KEY en el secreto de compilacion.» |
| 3 | **[C] Qué sale.** Texto del usuario, fecha y zona, cuentas activas (id, nombre, tipo, institución), categorías y subcategorías activas. La revisión añade el plan vigente y las respuestas de aclaración. No salen saldos, deuda ni movimientos del catálogo. **El aviso dice «Nunca se envían saldos ni historial»: es falso en un caso**: el texto o el plan pueden llevar saldos que el usuario escribió (`initialBalance`). | `buildGeminiPrompt`, `buildGeminiRevisionPrompt`. |
| 4 | **[C] Voz.** Reconocedor del sistema, sin `requiresOnDeviceRecognition`; puede usar la red de Google. Nunca se probó sin conexión (Fase 0: «Pendiente»). Un error de red llega como «No se pudo reconocer la voz.» | `useAiSpeechInput.ts`, `speechRecognitionOptions.repro.tsx`, `linea-base-fase0.md:81`. |
| 5 | **[C] La documentación contradice el código.** `SEGURIDAD_Y_PRIVACIDAD.md` §2: «No hay llamadas de red en el código TypeScript»; `PRODUCTO_Y_ALCANCE.md` §7 lista «Envío de datos a servicios de IA externos» como fuera de alcance. | Los dos documentos. |
| 6 | **[C] Formato numérico.** El prompt no fija el formato: «10,005» se leyó como 10.005 (caso 4 de `cierre-fase1b.md` §7). **[H]** «10,50» podría leerse como 1.050; no reproducido. Hoy solo lo frena la confirmación del borrador. | `cierre-fase1b.md` §6 (Fase 3, punto 1: «Primero»). |
| 7 | **[C] Pendientes que el propietario asignó a esta fase** (2026-12-15 y `cierre-fase1b.md` §6): (a) la IA no conserva el medio crédito al editar una compra heredada en «Tarjeta por clasificar»; (b) esa cuenta sigue entre las opciones del planificador; (c) un borrador no se puede descartar sin responder sus preguntas; (d) con una cuenta débito y un préstamo del mismo nombre, se resuelve a la débito sin preguntar, y las opciones de aclaración admiten cuentas cerradas. | `cierre-fase2.md` §6; `cierre-fase1b.md` §6. |

**Condiciones del proveedor (verificar la fecha en 3.0).** Con cuota gratuita, Google usa el contenido enviado para mejorar sus productos y revisores
humanos pueden leerlo; con facturación activada («Paid Services»), no. En el EEE, Suiza y el Reino Unido se aplican siempre las condiciones de pago, y el servicio
exige mayoría de edad. Fuente: https://ai.google.dev/gemini-api/terms. Esto cambia lo que la divulgación debe decir (D-G1).

**Fuera de alcance:**
- Cifrado de la base, PIN, respaldos, restauración y C3B (Fase 5); UX general, teclado y mojibake (Fase 4).
- Proxy o backend propio (descartado: rompe la filosofía local), cambio de proveedor o de modelo, telemetría y capacidades nuevas del asistente (entidades u operaciones nuevas).
- Migraciones, esquema, parches del driver y reglas contables. `app_settings` es clave-valor genérica: esta fase no necesita migración.
- Dependencias nuevas, `.nvmrc`/`engines`. Retirar `react-native-config` solo si D-G3 = A y 3.0 confirma que nada más la usa, con aprobación aparte.

Si una etapa descubre que necesita algo fuera de alcance, **se detiene y lo informa**.

## 2. Decisiones del propietario

| Id | Decisión propuesta | Estado |
|---|---|---|
| **D-G1** (activación) | La IA está **desactivada por defecto**, también para quien ya la usaba. Se activa con un interruptor en Ajustes («Asistente de IA») o desde la puerta de la pantalla «Hablar con IA», tras leer una divulgación y pulsar «Activar». «Ahora no» la deja desactivada. Se puede desactivar en cualquier momento. El consentimiento es **versionado**: una clave `aiConsentVersion` en `app_settings` guarda la versión de la divulgación aceptada; la IA está activa solo si coincide con `AI_DISCLOSURE_VERSION`, así que cambiar el texto vuelve a pedir el consentimiento. Se lee y escribe con una pareja propia de lectura y escritura (**no** por `saveSettings`, que reescribe todas las claves desde un estado posible desactualizado). El borrado financiero no lo revoca (los ajustes permanecen); que una restauración no pueda traer un consentimiento de otra instalación queda como pendiente de la Fase 5. La divulgación dice: qué sale (incluido el texto libre y el plan en las correcciones), a quién (Google, Gemini API), bajo qué condiciones (si el plan de la clave es gratuito, el contenido puede usarse para mejorar productos y ser leído por revisores), qué no sale (saldos, deuda, movimientos, PIN), la voz (D-G5), que los borradores quedan en el dispositivo y cómo revocar. **El propietario aprueba el texto exacto antes del merge.** Precisión del propietario (2026-12-19): La clave del propietario usa la cuota gratuita de Gemini (servicio sin pago). La divulgación debe decir explícitamente que, en ese plan, Google puede usar el contenido para mejorar sus productos y que revisores humanos pueden leerlo. Mientras siga en cuota gratuita, el asistente se usa solo con datos sintéticos. | Aprobada (2026-12-19) |
| **D-G2** (dónde se aplica la puerta) | En el **servicio**, no solo en la interfaz: `createGeminiCommandService({ enabled })` rechaza **antes de `fetch`** cuando `enabled` no es `true` (seguro por defecto: sin argumento, no hay red). Con la IA desactivada: enviar y «Responder/Corregir» piden activar; un borrador local ya existente se puede confirmar, cancelar o seguir con sus preguntas locales, porque no usan red. El micrófono también se desactiva. | Aprobada (2026-12-19) |
| **D-G3** (clave de Gemini) | **A.** Clave del usuario guardada en el Keystore (misma técnica AES-GCM que el PIN), que se pega una vez en Ajustes. Es la única opción que saca el secreto del APK. Requiere código nativo, una campaña Android y rotar la clave actual. **B.** Mantener la clave compilada: solo aceptable si el APK es únicamente tuyo. Se añaden cuota y presupuesto en la consola de Google. **[H]** Las restricciones por paquete y firma dependen de cabeceras que un `fetch` crudo no envía y que quien extrae la clave puede falsificar; comprobarlo en la consola antes de confiar. Sin cambios de código: la etapa 3.4 se reduce a documentación. **C.** Backend propio: descartada. *Recomiendo A.* | Propuesta |
| **D-G4** (minimización) | Conservar nombres e ids del catálogo: sin ellos el modelo no puede resolver «pagué con X». Se **excluyen** las cuentas del sistema («Tarjeta por clasificar») y las cerradas; ya se excluyen las subcategorías inactivas. Una prueba de contrato fija exactamente qué campos salen. Sin alias ni seudónimos: el coste de regresión supera el beneficio. *Alternativa:* alias locales (`A1`, `A2`…) con tabla de vuelta. | Propuesta |
| **D-G5** (voz) | Mantener el reconocedor del sistema y **declararlo** en la divulgación (puede usar la red de Google). El botón de dictar solo funciona con la IA activa, porque la transcripción solo sirve para el asistente. Un error de red muestra un mensaje específico («El dictado necesita conexión. Escribe tu solicitud.»). No se fuerza el reconocimiento en el dispositivo: `minSdkVersion` es 24 y **[H]** la API del sistema para eso exige Android 13 o superior (3.0 lo verifica en la librería). *Alternativa:* pedirlo cuando el dispositivo lo ofrezca. | Aprobada (2026-12-19) |
| **D-G6** (formato numérico) | Convención es-CO: «.» separa miles y «,» los decimales. El prompt lo dice explícitamente y una **guardia determinista** compara el importe del plan con los números del texto del usuario (con «mil», «millón/millones» y «k»). Un número con «,» seguido de exactamente 3 dígitos («10,005») es **ambiguo** y genera una pregunta de aclaración. Si ninguna lectura es válida (D5: máximo dos decimales), se rechaza con el mensaje de D5. La guardia solo añade preguntas: nunca cambia un importe sin confirmación. **El propietario aprueba la tabla exacta de lecturas** (la propone 3.0 o 3.1) antes de implementarla. *Alternativa:* solo texto del prompt (más barata; ya falló en el caso 4). | Aprobada (2026-12-19) |
| **D-G7** (pendientes del planificador) | Se incluyen en 3.5 los puntos 7(a), 7(c) y 7(d) del §1; el 7(b) va en 3.2. Si el propietario prefiere que 7(c) (descartar un borrador) pase a la Fase 4 por ser de interfaz, lo indica. | Aprobada (2026-12-19) |

**Tabla de lecturas de D-G6:** la aprobó el propietario el 2026-12-19 sobre la propuesta de 3.0, con cambios («10.5» no pregunta; filas añadidas «1.500», «1500.50», «2,5 millones», «2.5 millones», «1,5k» y «1.25.000»; la pregunta muestra «$10.005» e incluye «Otro importe»). La fuente ejecutable es la matriz de `__tests__/aiNumberFormat.test.ts`; se copiará en `docs/cierre-fase3.md`.

## 3. Invariantes

- Con la IA desactivada o sin consentimiento vigente **no se llama a `fetch`**, en ningún punto de entrada. Una prueba con `fetch` falso lo demuestra.
- Lo que sale es un contrato fijo y probado: no aparecen saldos, deuda, movimientos, notas, PIN ni la clave en el cuerpo de la petición.
- La clave nunca se escribe en SQLite, borradores, logs, mensajes de error, respaldos ni CSV. Los errores no incluyen la petición ni la clave. Los informes no la copian, ni completa ni parcial.
- La IA solo propone. Ningún importe entra en SQLite sin vista previa y confirmación explícita, y la validación de dominio (D5, máximo dos decimales) queda intacta.
- Rechazo ⇒ **cero escrituras**. Desactivar la IA no pierde ningún borrador.
- Ningún saldo, movimiento, extracto ni cifra de dinero cambia por esta fase: no se tocan reglas contables.
- Solo datos sintéticos. Ninguna prueba ni Claude Code llaman al Gemini real: `fetch` falso. La verificación con el modelo real es la prueba manual del propietario. No leer `.env`.
- Ninguna prueba, reproducción u oráculo se debilita, omite o reescribe sin aprobación del propietario y revisión de `test-reviewer`.

## 4. Proceso ligero (obligatorio en esta fase)

Se mantiene la regla «Rigor proporcional» de `smartfin-phase-delivery`.

| Tipo de cambio | Lo que se exige | Lo que **no** se exige |
|---|---|---|
| Prompt y guardia numérica (3.1) | Matriz de formatos con un modelo falso; casos válidos intactos; instantánea del prompt con los cambios explicados | Llamadas al modelo real; campaña Android |
| Contrato de datos (3.2) | Prueba del cuerpo exacto de la petición con un catálogo sintético y valores centinela | Campaña Android |
| Activación y puerta (3.3) | `fetch` falso sin llamadas en cada punto de entrada; repositorio de ajustes; pruebas de render de Ajustes y de la pantalla; borrador local intacto | Inyección de fallos; campaña Android (sin SQL ni nativo) |
| Clave en Keystore (3.4, solo opción A) | Puente JS con nativo falso; `android-native-reviewer`; **una** campaña Android al final (API 24 y API 35), con autorización | Inyección de fallos |
| Planificador (3.5) | Reproducción que falla hoy (`test.failing`) y después la corrección; rechazo ⇒ cero escrituras | Campaña Android |

**Reglas de entrega:**
1. **Diffs pequeños.** Guía: ≤ 300 líneas de código de producción por etapa. 3.3 puede dividirse en 3.3A (ajuste, servicio y pruebas) y 3.3B (interfaz).
2. **Sin SQL nuevo ni migración.** Si una etapa los necesita, se detiene y pregunta.
3. **Evidencia.** No se versionan JSON nuevos en `docs/`; las evidencias de Jest van a `artifacts/`.
4. **Informe de etapa** de una página en el commit o PR (formato en §6).
5. **Un solo documento de fase:** `docs/cierre-fase3.md`, máximo 2 páginas, con las secciones de `smartfin-phase-delivery`.
6. **Revisores** (una pasada por etapa): `security-privacy-reviewer` en 3.2, 3.3, 3.4 y 3.6; `financial-reviewer` en 3.1 y 3.5; `test-reviewer` siempre que se modifique una prueba existente (por ejemplo `geminiCommandService.test.ts`, que deberá pasar `enabled: true`); `android-native-reviewer` en 3.4 (A); `code-quality-reviewer` al final de cada etapa.
7. **Pide aprobación antes de:** compilar o instalar un APK, ejecutar la campaña Android, añadir o retirar dependencias, tocar permisos Android, o editar el plano de control (`.claude/skills/**`, `AGENTS.md`).
8. Lee al empezar: `AGENTS.md`, `CLAUDE.md`, `docs/INDICE.md`, `smartfin-phase-delivery`, `smartfin-security-privacy` (con `references/ai-and-external-services.md`, `secrets-and-credentials.md` y `privacy-and-compliance.md`), `SEGURIDAD_Y_PRIVACIDAD.md` §9, `cierre-fase1b.md` §6–7 y `cierre-fase2.md` §6.

## 5. Etapas

| Etapa | Contenido | Criterio de aceptación |
|---|---|---|
| **3.0 Preparación** (solo lectura) | (a) Versionar este plan en la rama `fase-3`. (b) Estado inicial: commit, `/verificar`, `npm run test:reproductions`. (c) Inventario con archivo:línea: todos los puntos de red y de `Config.`; cada campo que entra en el prompt de interpretación y en el de revisión; consumidores de `SETTING_KEYS` y `getSettings` (nota: su consulta tiene tres marcadores `?` fijos); secciones de `SettingsScreen.tsx`; puntos de entrada a la pantalla de IA; opciones de `rn-speech-recognition` (¿`requiresOnDeviceRecognition`? ¿desde qué versión de Android?); cómo resuelve el planificador un nombre repetido entre débito y préstamo; dónde se ofrece «Tarjeta por clasificar»; si algo más usa `react-native-config`. (d) Comprobar la fecha de las condiciones de Gemini. (e) Proponer la tabla de lecturas numéricas de D-G6 y el texto de la divulgación. No cambia código de producto. | Tablero con cifras reales. Inventario con archivo:línea. Respuesta explícita a: ¿hay otro punto de red?, ¿qué más usa `react-native-config`?, ¿existe el modo on-device en la librería? Sin cambios en `src/` ni `android/`. |
| **3.1 Formato numérico (D-G6)** | Primero, `__tests__/reproductions/aiNumberFormat.repro.ts`: con un modelo falso que devuelve 10005 para «gasté 10,005», hoy el plan llega a la revisión sin pregunta (caracterización) y el criterio de aceptación falla (`test.failing`). Después, la instrucción del prompt y la guardia determinista que genera la pregunta mediante el mecanismo existente de aclaraciones. | Matriz aprobada por el propietario, como mínimo: «50.000», «50,000», «1.250,50», «1,250.50», «10,005», «10,50», «10.5», «1.500.000», «2 millones», «50 mil», «50k», «$ 50.000», «50000» y «0,004». Los no ambiguos no preguntan. Ambiguo ⇒ pregunta. D5 intacta. Ningún importe cambia sin confirmación. Sin regresiones en `aiCommandPlanner.test.ts`. |
| **3.2 Contrato de datos (D-G4)** | `__tests__/aiDataContract.test.ts`: catálogo sintético con valores centinela en los campos que no deben salir (saldos, deuda, límite, últimos 4 dígitos, notas, movimientos). Se afirma el cuerpo exacto de la petición de interpretación y de revisión. Excluir «Tarjeta por clasificar» del catálogo enviado y de las opciones del planificador (punto 7(b)), con reproducción previa. Los mensajes de error no incluyen cuerpo ni clave. | El cuerpo contiene exactamente los campos del contrato y ningún centinela. Cuentas cerradas, del sistema y subcategorías inactivas no salen. El caso de uso sigue resolviendo las demás cuentas. Pasa `security-privacy-reviewer`. |
| **3.3 Activación explícita (D-G1, D-G2, D-G5)** | Parte A: lectura y escritura propias de `aiConsentVersion`; `AI_DISCLOSURE_VERSION`; `createGeminiCommandService({ enabled })` rechaza antes de `fetch`; el controlador pasa `enabled` desde el ajuste; `geminiCommandService.test.ts` y las demás pruebas pasan `enabled: true` (con `test-reviewer`). Parte B: sección «Asistente de IA» en Ajustes (interruptor y «Qué se envía»), modal de divulgación, puerta en la pantalla «Hablar con IA» (sustituye al aviso pasivo, cuyo texto se corrige), micrófono desactivado sin IA, mensaje específico para el error de red del dictado. | Instalación nueva y actualización desde una build anterior ⇒ desactivada. Sin consentimiento, `fetch` falso sin llamadas en enviar, corregir y dictar. `createGeminiCommandService()` sin `enabled` no llama a `fetch`. Aceptar guarda la versión; desactivar la anula; cambiar `AI_DISCLOSURE_VERSION` vuelve a pedir. Con un borrador local y la IA desactivada: confirmar, cancelar y las preguntas locales funcionan; corregir pide activar. Guardar el tema u otro ajuste no pisa el consentimiento. Pruebas de render de Ajustes y de la puerta. El texto de la divulgación coincide con el contrato de 3.2 y lo aprobó el propietario. |
| **3.4 Clave de Gemini (D-G3)** | **Opción A:** módulo nativo mínimo de secretos (Keystore AES-GCM, como el módulo del PIN) con guardar, comprobar y borrar; puente TypeScript con validación de la respuesta nativa como `unknown`; campo enmascarado en Ajustes («Guardar» y «Quitar»); sin clave, un mensaje claro y sin red; una clave rechazada (400/403) no se repite en el mensaje. Se retira `Config.GEMINI_API_KEY` y se actualiza `.env.example`. Se retira `react-native-config` solo con aprobación y si 3.0 confirmó que nada más la usa. Campaña Android única, con autorización. **Opción B:** solo documentación de las acciones del propietario (§9). | **A:** la clave no aparece en SQLite, logs, borradores ni errores. Sobrevive a un reinicio del proceso y desaparece con «Quitar». Una build de depuración con un valor centinela en `.env` produce un APK donde ese valor no aparece (comprobación de cadenas sobre el APK, con autorización para compilar). Campaña aprobada en API 24 y API 35. Pasan `android-native-reviewer` y `security-privacy-reviewer`. **B:** acciones del §9 hechas y registradas. |
| **3.5 Planificador (D-G7)** | Cada punto con su reproducción previa que falla hoy: (a) conservar el medio crédito al editar una compra heredada en «Tarjeta por clasificar» (hoy calcula «Débito» y se rechaza con un mensaje confuso); (c) «Cancelar borrador» siempre disponible, también con preguntas pendientes; (d) un nombre repetido entre débito y préstamo genera pregunta, y las opciones de aclaración solo ofrecen cuentas activas. | Cada reproducción pasa a la suite estable. Rechazo ⇒ cero escrituras. Los casos válidos quedan idénticos. Sin cambios de saldos ni de deuda. Pasa `financial-reviewer`. |
| **3.6 Documentación y cierre** | `SEGURIDAD_Y_PRIVACIDAD.md`: §2 exacto, sección «Asistente de IA» que cubra todos los puntos de su propio §9 («Reglas para cambios futuros»): datos exactos, finalidad y consentimiento, proveedor y jurisdicción, cifrado, retención, comportamiento sin conexión, revocación y pruebas. `PRODUCTO_Y_ALCANCE.md` §7 y `ARQUITECTURA.md` (ajuste de consentimiento y servicio). Referencias de la skill `smartfin-security-privacy` (con aprobación, y `npm run skills:sync`). Prueba manual (§7). `docs/cierre-fase3.md`, fila en `INDICE.md`, `ROADMAP.md` y `PRUEBAS_Y_CALIDAD.md`. Pendientes por destino, incluida la Fase 5 (el consentimiento no debe viajar en una restauración). | La documentación coincide con el código. Sin `test.failing` de la Fase 3. Revisión final sin hallazgos críticos ni altos abiertos. Merge a `main` autorizado por el propietario, **sin squash** (el plan cita commits por hash). |

## 6. Informe de etapa (máximo una página)

1. Rama, commit inicial y commit final.
2. Archivos cambiados (A/M/D) y una línea de motivo por archivo.
3. Decisión aplicada.
4. Pruebas: suites y pruebas aprobadas, omitidas y fallidas, antes y después. Cifras reales de `/verificar` y `test:reproductions`.
5. Qué `test.failing` pasó a la suite estable y qué caracterización se eliminó.
6. Revisores invocados: hallazgos y cómo se resolvieron.
7. Riesgos, pendientes y lo que no se hizo. Distinguir lo verificado de lo supuesto.

## 7. Prueba manual (propietario, en 3.6)

Con una build de prueba (`com.smartfin.prueba`), nunca con datos reales, y con internet salvo donde se indica:

1. **Actualizar** desde la build anterior, en un dispositivo donde ya usabas la IA. «Hablar con IA» muestra la puerta: la IA está **desactivada**.
2. Pulsar «Ahora no». Sigue desactivada. Ajustes → «Asistente de IA» muestra el interruptor apagado.
3. Activar y leer la divulgación: debe coincidir con lo que realmente sale (§1, hallazgo 3) y con el plan de tu clave. Aceptar.
4. Pedir «gasto de 10,005 en comida». **Debe preguntar** cuál es el importe, según la tabla aprobada.
5. Pedir «gasté 50.000 en el almuerzo con la cuenta X». **No debe preguntar el importe.**
6. Desactivar en Ajustes y volver: puerta visible y micrófono desactivado. Si hay un borrador, se puede confirmar o cancelar.
7. Con la IA activa y el dispositivo en modo avión, tocar el micrófono y enviar un texto. Ambos deben dar un mensaje de conexión claro, sin quedarse cargando.
8. Si D-G3 = A: sin clave, enviar muestra «configura tu clave» sin red; una clave inválida da un error que no la repite; una válida funciona; cerrar la app del todo y reabrirla conserva la clave; «Quitar» la borra.
9. Ajustes → borrar datos financieros. El consentimiento sigue activo (D-G1).
10. Editar con la IA una compra heredada en «Tarjeta por clasificar» (3.5a): debe conservar el medio crédito. Con un borrador con preguntas pendientes, «Cancelar borrador» está disponible (3.5c).

## 8. Tablero

| Etapa | Estado | Rama / commit | Informe | Notas |
|---|---|---|---|---|
| 3.0 Preparación | Hecha (2026-12-18) | `fase-3`, base `879ae633`; tablero en `a42d0206` | En la conversación (formato §6) | Base: typecheck 0 errores; lint 0 errores y 9 advertencias; hooks 357/357; Jest 135 suites aprobadas y 7 omitidas, 2308 pruebas aprobadas, 14 omitidas y 0 fallidas; reproducciones 4/4 suites, 6/6. Un solo punto de red (`geminiCommandService.ts:202`). `react-native-config` solo en `geminiCommandService.ts:1,166` y `build.gradle:10`. La librería tiene `requiresOnDeviceRecognition`: reconocedor en el dispositivo desde API 33; por debajo, solo `EXTRA_PREFER_OFFLINE`. Condiciones de Gemini vigentes desde el 2026-03-23. |
| 3.1 Formato numérico | Hecha (2026-12-19) | `fase-3`, base `c64854eb`: tablero `fb9e38db`, reproducción `1f6d73d3`, implementación en el commit que cierra la etapa | Mensaje del commit de implementación (formato §6) | Guardia `aiAmountFormat.ts` (~99 líneas de producción). Jest 136 suites aprobadas y 7 omitidas, 2339 pruebas aprobadas, 14 omitidas y 0 fallidas; reproducciones 4/4, 6/6 (la de 3.1 promovida a `aiNumberFormat.test.ts`); hooks 357/357. Pendientes: los puntos 1, 2, 3 y 6 pasan a 3.5 y los puntos 4 y 5 a 3.6 (decisión del propietario, 2026-12-19). |
| 3.2 Contrato de datos | Hecha (2026-12-19) | `fase-3`: reproducción `5169426f`, implementación en el commit que cierra la etapa | Mensaje del commit de implementación (formato §6) | D-G4 aprobada tal como se propuso. ~15 líneas de producción. `aiDataContract.test.ts` fija la URL, las cabeceras, el cuerpo y las líneas exactas del catálogo y de la revisión, sin centinelas; los errores no llevan clave, cuerpo ni texto del modelo. Jest 137 suites aprobadas y 7 omitidas, 2353 pruebas aprobadas, 14 omitidas y 0 fallidas; reproducciones 4/4, 6/6 (la de 3.2 promovida); hooks 357/357; lint 0 errores y 9 advertencias. |
| 3.3 Activación explícita | En curso (3.3A) | `fase-3`, base `69b1646d`; reproducción `aiConsentGate.repro.tsx` | | D-G1, D-G2, D-G5 y D-G7 aprobadas (2026-12-19); D-G3 pendiente (antes de 3.4). 3.3A sin interfaz; 3.3B requiere aprobar el texto de la divulgación |
| 3.4 Clave de Gemini | Pendiente | | | Requiere D-G3; con A, campaña Android |
| 3.5 Planificador | Pendiente | | | Recibe de 3.1 (D-G6): (1) una tasa con coma y más de dos decimales («0,2899 EA») se rechaza con el mensaje de D5; (2) una corrección después de responder el importe no repasa la guardia; (3) la respuesta libre «50,000» se lee 50 sin volver a preguntar; (6) la guardia solo cubre el importe de movimientos y suscripciones, no cupo, saldo inicial ni ingreso recurrente. Hallazgos de la revisión independiente de 3.1 (aprobada 2026-12-19; reproducidos por el revisor): (a) falso negativo por número casual: «compré en 10 cuotas, gasté 10,000» con el modelo devolviendo 10 no pregunta; regla propuesta: si algún token ambiguo tiene como lectura el importe del plan, se pregunta aunque otro número también coincida; (b) la respuesta libre a una pregunta de importe debe usar las lecturas de `aiAmountFormat.ts`: «50,000» hoy da 50 sin avisar y «0.004» da 4; (c) cupo (`creditLimit`) y saldo inicial (`initialBalance`) sin guardia: entran en el pendiente 6. Desde 3.2: (d) la resolución por nombre (`normalizeAiCommandPlan` y la respuesta escrita de `accountId`) excluirá también las cuentas del sistema y las cerradas en altas (decisión del propietario, 2026-12-19; una edición de un movimiento heredado conserva su cuenta); hoy puede llevar su id al plan de revisión y el dominio la rechaza tarde; (e) una suscripción heredada con la cuenta del sistema muestra el id sin nombre al editarla. |
| 3.6 Documentación y cierre | Pendiente | | | Riesgo residual documentable de 3.1 (D-G6): (4) un importe en palabras junto a otros dígitos (fecha, hora, cuotas) genera una pregunta de más; (5) «15 por ciento» en palabras no se excluye como importe. De 3.2: un error del `fetcher` que no sea `TypeError` ni `AbortError` se relanza con su mensaje (teórico en React Native). |

## 9. Acciones del propietario fuera del repositorio

1. **Elegir el plan de la clave.** Con facturación activa en el proyecto de Google Cloud, rigen las condiciones de pago (el contenido no se usa para mejorar productos). La divulgación de 3.3 debe decir cuál es tu caso, o ser condicional si cada usuario trae su clave.
2. **Rotar la clave actual** cuando 3.4 llegue a `main`: las builds anteriores (emulador incluido) la llevan dentro y siguen siendo extraíbles.
3. **Fijar cuota y alertas de presupuesto** en la consola de Google, sea cual sea D-G3.
4. Si D-G3 = B: comprobar en la consola qué restricciones admite la clave y si de verdad se aplican a las peticiones del APK.
