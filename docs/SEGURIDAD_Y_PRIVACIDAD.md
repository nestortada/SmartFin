# Seguridad y privacidad

## 1. Modelo de datos sensibles

SmartFin procesa información financiera: saldos, deudas, movimientos, comercios, categorías, notas y hábitos de pago. Toda esa información se considera sensible, incluso cuando no contiene un nombre o número de identificación.

Superficies de almacenamiento actuales:

| Superficie | Datos | Protección actual |
|---|---|---|
| `smartfin.db` | Información financiera y preferencias | Sandbox de la aplicación; base no cifrada |
| Preferencias privadas Android | Credencial cifrada y URI de respaldo | Sandbox; credencial cifrada con clave del Keystore |
| Preferencias privadas `smartfin_secrets` | Clave de Gemini del usuario, cifrada | Sandbox; AES-GCM con una clave propia del Keystore |
| Android Keystore | Claves AES locales (PIN y clave de Gemini, separadas) | Administrada por el sistema |
| Carpeta de respaldo | Copia SQLite, CSV y manifiesto | Acceso del proveedor; archivos no cifrados |
| Memoria de la app | Estado visible y formularios | Protegida solo por el ciclo de vida del proceso |

## 2. Garantías actuales

- La única llamada de red del código propio es la del asistente de IA a Gemini API (`src/services/geminiCommandService.ts`). Está desactivada por defecto y exige aceptar la divulgación y guardar una clave propia (§11). Los módulos nativos del proyecto no usan la red. El dictado usa el reconocedor de voz del sistema, que puede enviar audio a su proveedor.
- No hay telemetría, analítica ni publicidad.
- No se usa una API financiera ni un agregador bancario.
- La persistencia principal es local y todo, salvo el asistente de IA, funciona sin conexión.
- El usuario inicia y elige el destino de cada configuración de respaldo.
- La credencial local no se guarda en texto plano.
- Las respuestas de módulos nativos se validan antes de convertirse a tipos de dominio.
- El borrado financiero conserva ajustes, pero elimina las tablas financieras conocidas.

## 3. PIN y credencial local

En Android, el módulo nativo:

1. exige un secreto de al menos cuatro caracteres desde el caso de uso;
2. genera una sal aleatoria;
3. cifra la representación almacenada con AES/GCM/NoPadding;
4. guarda la clave AES en `AndroidKeyStore`;
5. verifica sin devolver el secreto a la interfaz.

El PIN protege el acceso desde la propia aplicación. No cifra la base SQLite ni evita que un dispositivo rooteado, un backup del sistema o una vulnerabilidad de plataforma accedan a archivos de la app.

## 4. Biometría

- Disponible solo en Android en la implementación actual.
- Requiere un dispositivo con bloqueo seguro y biometría compatible.
- Usa `android.hardware.biometrics.BiometricPrompt` para huella o rostro disponible; el bloqueo seguro del dispositivo es un prerrequisito, pero no se ofrece como método alternativo dentro del prompt actual.
- Un error nativo se trata como autenticación fallida.
- La biometría no cifra por sí misma la base de datos.

## 5. Bloqueo de aplicación

Si PIN o biometría están habilitados, la app se muestra bloqueada al arrancar. También se vuelve a bloquear cuando retorna a primer plano. No existe todavía un temporizador configurable de inactividad: el texto de interfaz sobre bloqueo automático corresponde al comportamiento de reentrada, no a un periodo seleccionable.

## 6. Respaldo Android

El respaldo usa Storage Access Framework:

- el usuario selecciona una carpeta;
- Android entrega un URI y, cuando es posible, un permiso persistente;
- SmartFin crea o reemplaza archivos mediante `DocumentsContract`;
- no se reciben credenciales de Google;
- no se llama a la API de Google Drive.

Archivos exportados:

- `smartfin-backup.db`;
- `movimientos-AAAA.csv` por año;
- `cuentas.csv`;
- `categorias.csv`;
- `subcategorias.csv`;
- `tarjetas-credito.csv`;
- `compras-cuotas.csv`;
- `smartfin-manifest.json`.

### Advertencia crítica

Los archivos se exportan **sin cifrar**. Cualquier persona, aplicación o servicio con acceso a la carpeta puede leerlos. El campo `encrypted: false` del manifiesto lo declara de forma explícita.

“Respaldo al día” significa que SmartFin escribió los archivos y pudo leer una revisión equivalente desde el proveedor. No demuestra que Google Drive haya terminado la transferencia a sus servidores. El usuario debe comprobar la carga desde Drive.

## 7. Borrado de datos

La zona de peligro elimina filas de todas las tablas financieras conocidas, en orden y en una transacción, con las claves foráneas habilitadas. Después se vuelven a asegurar las categorías base; no se crean cuentas.

Límites:

- no es un borrado criptográfico del archivo SQLite;
- páginas libres, WAL, respaldos externos o copias del sistema podrían conservar datos;
- los archivos ya exportados no se eliminan de la carpeta elegida;
- el PIN, el tema, el consentimiento del asistente de IA, la clave de Gemini y otras preferencias permanecen.

No debe etiquetarse como “borrado seguro” hasta implementar y verificar garantías adicionales.

## 8. Riesgos conocidos y mitigaciones recomendadas

| Prioridad | Riesgo | Mitigación recomendada |
|---|---|---|
| Alta | Base SQLite sin cifrar | Evaluar SQLCipher y una migración segura de bases existentes |
| Alta | Backups SQLite/CSV sin cifrar | Contenedor cifrado con clave controlada por el usuario y flujo de recuperación |
| Alta | No hay restauración validada | Diseñar importación con versión, copia previa, validación y rollback |
| Media | Dinero en `REAL`/`number` | Migrar importes a unidades menores enteras o decimal explícito |
| Media | Borrado no criptográfico | Documentar retención y añadir estrategia de compactación/clave destruible |
| Media | Metadatos en `description` | Crear columnas o tabla versionada para reducir parsing implícito |
| Media | Semillas demo | Separar con claridad demo, desarrollo y primera ejecución de producción |
| Media | Lo enviado a Gemini con cuota gratuita puede usarse para mejorar productos y leerlo un revisor | Declarado en la divulgación; el propietario usa solo datos sintéticos mientras siga en cuota gratuita |
| Media | Al salir de «Hablar con IA» mientras se dicta, la app no detiene el reconocedor | Detenerlo al desmontar la pantalla ([cierre de la fase 3](cierre-fase3.md), riesgo 1) |
| Media | La librería de dictado escribe la transcripción en el logcat | Cambiar o parchear la librería (mismo cierre, riesgo 6) |
| Baja | PIN mínimo de cuatro caracteres | Ofrecer política configurable y retraso ante intentos fallidos |

## 9. Reglas para cambios futuros

Antes de añadir red, nube, analítica, sincronización o IA externa se debe documentar:

- datos exactos que salen del dispositivo;
- finalidad y base de consentimiento;
- proveedor y jurisdicción;
- cifrado en tránsito y reposo;
- retención y eliminación;
- funcionamiento offline y comportamiento ante fallos;
- forma de desactivar o revocar;
- pruebas y actualización de esta documentación.

Toda capacidad debe ser opt-in si transmite datos financieros y debe quedar detrás de una interfaz de servicio.

## 10. Reporte de vulnerabilidades

El repositorio no define todavía un canal público de seguridad. Hasta establecerlo, una vulnerabilidad no debe publicarse con datos reales ni incluir bases de usuario en un issue. El propietario del proyecto debe definir un contacto privado antes de una distribución pública.

## 11. Asistente de IA

Responde a cada punto de §9. El texto que ve el usuario es `AI_DISCLOSURE` (`AiDisclosureModal.tsx`), aprobado por el propietario; su versión vigente es `2026-12-20`.

| Punto de §9 | Situación actual |
|---|---|
| Datos que salen | **Siempre:** la solicitud tal como se escribe o dicta, fecha, hora y zona; cuentas activas (id, nombre, tipo, institución), categorías (id, nombre, tipo) y subcategorías activas (id, nombre, categoría). **Al corregir, además:** el borrador completo, las preguntas y sus respuestas. Si edita un registro existente, el borrador incluye su identificador interno. |
| Datos que no salen por sí solos | Saldos, deuda, movimientos, extractos, cuotas, notas guardadas, PIN, respaldos, cuentas cerradas y «Tarjeta por clasificar». Sí salen si el usuario los escribe o los dicta. |
| Finalidad y consentimiento | Convertir texto en un borrador de operaciones. Desactivado por defecto; se activa tras leer la divulgación. El consentimiento es versionado (`aiConsentVersion`): si cambia el texto, se vuelve a pedir. |
| Proveedor y jurisdicción | Google, Gemini API, con la clave del usuario. Puede procesar los datos fuera de Colombia. Con cuota gratuita, Google puede usar el contenido para mejorar sus productos y revisores humanos pueden leerlo; con facturación activa, no los usa para mejorar productos; el plazo de conservación lo fijan sus condiciones ([condiciones](https://ai.google.dev/gemini-api/terms), revisadas en la etapa 3.0). |
| Cifrado | En tránsito, HTTPS; la clave va en la cabecera `x-goog-api-key`, nunca en la URL. En reposo, la clave está cifrada (§1); los borradores están en SQLite sin cifrar, como el resto de la base. |
| Retención y eliminación | En Google, según las condiciones del plan de la clave; la app no puede retirar lo enviado. En el dispositivo, cancelar borra el borrador; al confirmarlo queda su fila como comprobante, con el texto de la solicitud, los mensajes y las respuestas, hasta el borrado financiero. Una copia SQLite de la base incluye los borradores. |
| Sin conexión o con fallos | El resto de la app no depende de la IA. Un fallo de red, un tiempo agotado o un error 5xx se reintenta una vez y da un mensaje fijo. El cuerpo de una respuesta de error nunca se muestra. |
| Revocación | Ajustes → «Asistente de IA». Se comprueba en cada solicitud: la siguiente ya no sale. Una solicitud en curso no se cancela y su único reintento puede salir. «Quitar clave de Gemini» borra la clave del dispositivo; para anularla hay que revocarla en la cuenta de Google. |
| Pruebas | `aiConsentPhase3`, `aiConsentScreenPhase3`, `aiDataContract` (contenido exacto de la petición), `geminiKeyKeystorePhase3`, `geminiKeySettingsPhase3` y `geminiCommandService`, siempre con un `fetch` falso. Keystore real en emuladores API 24 y API 35: [campaña 3.4](validacion-fase3-4/README.md). |

**Voz.** El dictado solo funciona con el asistente activo. Usa el reconocedor del sistema sin exigir el modo en el dispositivo, así que el audio puede ir a los servidores de su proveedor (normalmente Google). La app no guarda la grabación, pero la librería de dictado escribe la transcripción en el registro del sistema (logcat), también en release.

Los riesgos abiertos están en el [cierre de la fase 3](cierre-fase3.md).
