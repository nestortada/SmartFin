---
paths:
  - "src/modules/*/ui/**/*.{ts,tsx}"
  - "src/modules/*/hooks/**/*.{ts,tsx}"
  - "src/shared/components/**/*.{ts,tsx}"
  - "src/shared/theme/**/*.{ts,tsx}"
  - "src/shared/hooks/**/*.{ts,tsx}"
  - "src/app/**/*.{ts,tsx}"
  - "src/navigation/**/*.{ts,tsx}"
---

# Interfaz React Native: estados y confirmación

Al cambiar pantallas, componentes, hooks o navegación:

- Cubre los estados de carga, vacío, éxito, error y recuperación de cada flujo que toques.
- Bloquea los envíos duplicados mientras una operación está en curso.
- Presenta como hecho solo el resultado que el caso de uso confirmó después del COMMIT; no anticipes el éxito.
- Da a cada elemento interactivo rol, etiqueta y estado accesibles.
- Sigue el sistema de diseño único de `src/shared/` con la skill `smartfin-design-system`: Material 3 Expressive en el contenido, glass solo en la capa flotante, importes y formularios sobre superficie opaca.
- Reutiliza los componentes y patrones visuales existentes antes de crear otros. No añadas temas por módulo ni colores literales: `__tests__/designTokens.test.ts` falla y su lista de excepciones solo decrece.
- Consulta la skill `react-native-best-practices` solo ante un problema de renderizado, listas o memoria.

No impongas `useMemo`/`useCallback`, bibliotecas nuevas, UI kits ni un segundo sistema de diseño. Migra una pantalla al sistema solo dentro de su etapa o cuando la tarea lo pida.
