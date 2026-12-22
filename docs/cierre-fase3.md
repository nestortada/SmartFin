# Fase 3: cierre (privacidad y fiabilidad del asistente de IA)

22 de diciembre de 2026, America/Bogota. Rama `fase-3`, de `3800d81b` (`main`) a `87afadc6`; el cierre (3.6) es solo documental.
Validación Android: campaña del Keystore aprobada en emuladores API 24 y API 35. **La prueba manual en el teléfono real está pendiente**
([PLAN.md](fase-3/PLAN.md) §7). Merge a `main`: pendiente de la autorización del propietario, sin squash.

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

## 3. Decisiones

| Id | Estado final |
|---|---|
| D-G1 Activación | Aprobada (2026-12-19) y aplicada en 3.3. Textos aprobados el 2026-12-19 y el 2026-12-20 |
| D-G2 Puerta en el servicio | Aprobada (2026-12-19) y aplicada en 3.3A y 3.3B |
| D-G3 Clave de Gemini | Aprobada la opción **A** (2026-12-20): clave del usuario en el Keystore. Aplicada en 3.4 |
| D-G4 Minimización | Aprobada como se propuso (2026-12-19, tablero de 3.2) y aplicada. La tabla del §2 del plan aún dice «Propuesta»; solo la cambia el propietario |
| D-G5 Voz | Aprobada (2026-12-19) y aplicada en 3.3B, con el límite del riesgo 1 |
| D-G6 Formato numérico | Aprobada con su tabla (2026-12-19) y aplicada en 3.1, 3.5A y 3.5B |
| D-G7 Planificador | Aprobada (2026-12-19), **aplicada solo en parte**: 7(b) en 3.2 y parte de 7(d) en 3.5B. **7(a) y 7(c) no se implementaron**: el encargo de 3.5B cubrió otros puntos, (d) a (h), y el tablero dio la etapa por hecha (§6, riesgos 2 a 4) |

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

**Detectados en este cierre** (exigen código; no se tocaron)

1. **Media.** Salir de «Hablar con IA» mientras se dicta no detiene el reconocedor: `useAiSpeechInput` solo llama a `stop()` si la pantalla sigue montada. Como el consentimiento se revoca en Ajustes, que es otra pantalla, revocar durante el dictado tampoco lo corta; el audio puede seguir hasta el silencio. Si se vuelve antes, el texto puede aparecer en el campo aunque la IA esté desactivada, y el botón no muestra que sigue escuchando; a Gemini no se envía sin activar y pulsar «Interpretar». Por lectura; confirmar en el paso 12 de la prueba manual.
2. **Media.** D-G7, punto 7(a), **sin implementar**: editar con la IA una compra a crédito heredada en «Tarjeta por clasificar» sigue calculando «Débito» (`executeAiCommandPlan.ts:276`) y se rechaza. Sin escrituras.
3. **Media.** D-G7, punto 7(c), **sin implementar**: «Cancelar borrador» solo aparece cuando no quedan preguntas (`AiAssistantScreen.tsx`, `questions.length === 0`). La divulgación dice que un borrador se puede cancelar siempre.
4. **Media.** D-G7, punto 7(d), **parcial**: un movimiento con un nombre repetido entre débito y préstamo pregunta, y no se ofrecen cuentas cerradas. Editar o cerrar una cuenta débito con ese nombre repetido sigue eligiendo la débito sin preguntar (comprobado con una sonda).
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

15. **Media.** Forma real del 400 de Gemini con una clave inválida. Si no trae `API_KEY_INVALID`, sale el mensaje genérico (paso 6).
16. **Media.** Que el `fetch` de Android no registre el cuerpo ni las cabeceras en el logcat.
17. **Baja.** `\p{L}` en Hermes: el compilador de Hermes del proyecto acepta la expresión; su resultado en ejecución no está verificado.
18. **Baja.** Teclados, TalkBack, letra grande, botón atrás y error `network` real del dictado (pasos 9 a 14).

**Clave y Keystore**

19. **Media.** La clave puede quedar en el portapapeles y en el historial del teclado, y Ajustes no usa `FLAG_SECURE`. El campo está enmascarado.
20. **Media.** Las builds anteriores a 3.4 pueden llevar dentro la clave antigua: el propietario debe revocarla y borrar `android/app/build`.
21. **Baja.** El Keystore se probó por software en emuladores, no con hardware (TEE o StrongBox).
22. **Baja.** De las entradas corruptas solo se probó la ruta AEAD (etiqueta GCM inválida); las demás, por lectura.
23. **Baja.** La campaña solo inspeccionó un archivo, `smartfin_secrets.xml`; que la clave no se escriba en otro sitio se apoya en el código y en Jest.

**Código y proceso**

24. **Baja.** Un error de `fetch` que no sea de red ni de tiempo se relanza con su mensaje original. No se ha visto en React Native.
25. **Baja.** `android-native-reviewer` no se invocó en la 3.3A, que no tocó código nativo. Sí revisó la 3.4A.
26. **Baja.** Sin prueba automática: el cableado de `AppNavigator`, el corte del dictado al revocar y la corrección sobre un plan `update` sin campos tocados.

**Para la Fase 5**

27. **Media.** H1 de seguridad de 3.3A: la captura copia `app_settings` completa. Una restauración no debe traer `aiConsentVersion`.
28. **Media.** Regresiones Android heredadas de 1a.4B, sin ejecutar en esta fase.
29. **Baja.** Una copia SQLite incluye los borradores de IA. La publicación de respaldos está desactivada (`BACKUP_PUBLICATION_UI_ENABLED`).
30. **Baja.** Sin `dataExtractionRules`, la transferencia entre dispositivos de Android 12+ podría copiar SQLite (anterior a la fase). La clave cifrada no se puede leer sin su alias.

## 7. Resultados de verificación

Una sola corrida el 2026-12-22, con el código de `87afadc6` más esta documentación (TZ America/Bogota, Node en Windows):

| Verificación | Resultado |
|---|---|
| `npm run typecheck` | Sin errores |
| `npm run lint` | 0 errores, 9 advertencias (las mismas que en 3.0) |
| `npm test -- --runInBand` | 143 suites aprobadas, 7 omitidas (150); 2438 pruebas aprobadas, 14 omitidas (2452); 0 fallidas; 650,7 s |
| `npm run test:reproductions -- --runInBand` | 4/4 suites, 6/6 pruebas; ninguna es de la Fase 3 |
| `npm run skills:check` y `git diff --check` | Copias idénticas; limpio |
| Pruebas de hooks | No repetidas en 3.6; última cifra, 357/357 en 3.5B |

- **Android:** solo la [campaña del Keystore](validacion-fase3-4/README.md) (8/8 ejecuciones en emuladores API 24 y API 35). En 3.6 no se compiló ni se ejecutó nada en Android.
- **Revisor de 3.6:** `security-privacy-reviewer` aprobó con condiciones, sin hallazgos críticos ni altos; sus correcciones de texto están aplicadas.

**Veredicto:** implementada y validada en Node, pero **la fase no está cerrada**. Faltan la prueba manual en el teléfono y la decisión del propietario sobre los riesgos 1 a 4 y 6.

Siguiente etapa: Fase 4 (UX), no iniciada.
