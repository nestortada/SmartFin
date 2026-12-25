---
name: smartfin-design-validation
description: Protocolo para validar el diseño de una pantalla de SmartFin en el emulador con datos sintéticos, con capturas en claro y oscuro, letra al máximo, TalkBack, contraste y frames de gfxinfo. Úsala para tomar la línea base visual, comparar antes y después de un cambio de UI o preparar las capturas de /smartfin-design; no concede permiso para usar dispositivos ni compilar, y no sustituye a smartfin-android-campaign.
---

# Validación de diseño en pantalla

Produce evidencia de cómo se ve y se comporta una pantalla. Las reglas que se comprueban están en `smartfin-design-system`.

**Estado a 2026-12-23:** ejecutado por primera vez en la etapa 4.1 (emulador API 35, claro y oscuro, letra 2,0): [línea base](../../../docs/fase-4/LINEA_BASE.md). TalkBack sigue sin hacerse.

## Antes de empezar

1. **Autorización.** Compilar, instalar o usar un emulador requiere aprobación explícita del propietario para esta ronda. Sin ella, entrega el protocolo como «preparado, no ejecutado».
2. **Destino.** Solo emulador, siempre con su serial explícito (`emulator-5554`). El teléfono solo si el propietario lo autoriza en esa tarea. Comprueba con `adb devices` qué hay conectado: el guard no ve las herramientas MCP, que podrían actuar sobre el teléfono.
3. **App.** Solo `com.smartfin.prueba` con datos sintéticos. Nunca `com.smartfin`. Si una pantalla muestra datos que no reconoces como sintéticos, detente, no guardes la captura y avisa.
4. **Datos.** Para crear, leer, cambiar o borrar datos de `com.smartfin.prueba`, usa solo `scripts/pruebaData.js` ([comandos](references/commands.md)). Es una excepción del propietario (2026-12-25) limitada a esa app, en un emulador o en su Honor; `com.smartfin` y los datos reales siguen prohibidos. En el Honor, muestra antes `adb devices` y espera a que confirme el serial. La excepción cubre solo los datos: instalar o capturar en el teléfono sigue el punto 2.
5. **Red.** Define `AGENT_DEVICE_NO_UPDATE_NOTIFIER=1`. No uses Maestro `run_on_cloud` ni otro servicio que suba capturas.

## Protocolo

Los comandos exactos están en [comandos](references/commands.md). Repite por pantalla:

| # | Comprobación | Aceptación |
|---|---|---|
| 1 | Captura en claro y en oscuro | Jerarquía clara, una acción primaria, nada tapado por la barra |
| 2 | Letra y tamaño de pantalla al máximo | Ninguna acción cortada, tapada o inalcanzable |
| 3 | Teclado abierto, si hay formulario | Campo activo y acción primaria visibles |
| 4 | Estados vacío, carga y error alcanzables con datos sintéticos | Cada uno dice qué hacer |
| 5 | Contraste | ≥ 4,5:1 en texto; ≥ 3:1 en texto grande e iconos |
| 6 | Árbol de accesibilidad | Cada control tiene rol y etiqueta |
| 7 | TalkBack, a mano | Orden lógico, importes con su significado, sin trampas de foco |
| 8 | Frames al hacer scroll | Frente a la línea base: `p95` ≤ +2 ms y janky frames ≤ +2 puntos (en el emulador, ver «Frames») |

- **Contraste:** calcula con los colores del código y `contrastRatio` de `__tests__/helpers/contrast.ts`. Un color tomado de un PNG incluye suavizado: sirve para localizar, no para aprobar.
- **TalkBack** lo hace una persona. El árbol de accesibilidad no demuestra el orden de lectura ni lo que se oye.
- **Frames:** solo valen en build release (nunca en la variante debuggable `prueba`), con la misma lista sintética y el mismo recorrido que la línea base. Un número suelto o de debug no acepta ni rechaza nada. En el emulador de la 4.1, tres repeticiones seguidas ya variaban 8 ms en `p95` y 9 puntos en janky frames: ahí una diferencia menor que esa no demuestra nada; el umbral de +2 exige un dispositivo físico autorizado.

## Al terminar

1. Restaura tema, tamaño de letra y densidad con los valores que anotaste al empezar.
2. Deja las capturas fuera de `docs/`, en `artifacts/design/<fecha>-<pantalla>/` (ignorado por Git), con nombres `<pantalla>-<claro|oscuro>-<normal|max>.png`.
3. Pasa esas rutas a `/smartfin-design audit` si quieres la revisión con agentes.
4. Informa por separado de lo ejecutado, lo que falló y lo no ejecutado, con dispositivo, API, build y escala de letra. Una captura no demuestra accesibilidad ni rendimiento.
