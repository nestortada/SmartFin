# Investigación B: política de finales de línea (`.gitattributes`) (2026-11-16)

Solo es una investigación: no se aplicó `.gitattributes` y no se cambió `core.autocrlf`, ninguna evidencia, hash, APK ni atestación. No se ejecutó `git add --renormalize`. Las pruebas se hicieron en repositorios desechables en `C:/sf-eol-20261116` con configuración local. La propuesta está en `gitattributes.propuesto`.

## 1. Causa confirmada

El repositorio no tiene `.gitattributes`. Este checkout usa `core.autocrlf=true`. El índice está todo en LF (`git ls-files --eol`: ningún `i/crlf`; los binarios aparecen como `-text`). De ahí salen dos problemas distintos:

1. **Checkout CRLF (Windows).** Git extrae en CRLF todo el texto, también las evidencias y los archivos fuente cuyos hashes fijan las pruebas, que son los bytes LF confirmados. Por eso fallan 17 controles en 7 suites del worktree. En CI (LF) no fallan.
2. **Evidencias nuevas aún sin commit (r9 y r10).** Las herramientas las escribieron con bytes CRLF o mixtos:
   - r10: 389 JSON y 193 TXT en CRLF, y 67 TXT mixtos;
   - r9: 7 JSON y 4 TXT en CRLF, y 1 TXT mixto.

   Con `autocrlf=true` y sin atributos, `git add` las normaliza a LF. Sus SHA-256 dejan de coincidir con los registrados (veredictos, `tools.sha256.txt`, `reevaluation-attempt1.json`, etc.).

## 2. Evidencia reproducible (`evidencia/`)

`simulate.sh` construye una base con los bytes de referencia: `git archive HEAD`, más el diff del worktree, más los archivos sin seguimiento tal como se produjeron. A partir de ella hace un commit con `autocrlf=true` local, sin y con la propuesta, y saca un clon LF (`autocrlf=false`, equivalente a la CI) y otro CRLF (`autocrlf=true`). `compare.cjs` compara el SHA-256 de los 20.842 archivos con la base (`comparison.json`).

| Archivos que cambian frente a los bytes originales | Sin atributos, clon LF | Sin atributos, clon CRLF | Propuesta, clon LF | Propuesta, clon CRLF |
|---|---|---|---|---|
| Evidencias C3A r1–r8 (1.701) | 0 | 1.479 | 0 | 0 |
| Evidencias C3A r9 (66) | **12** | 19 | 0 | 0 |
| Evidencias C3A r10 (943) | **649** | 235 | 0 | 0 |
| Otras evidencias de `docs/` (16.851) | 4 | 14.068 | 0 | 0 |
| `scripts/`, `src/`, `__tests__/` (927) | 0 | 840 | 0 | 0 |
| `android/` (46) | 0 | 30 | 1* | 1* |

\* `android/gradlew.bat`, que se extrae en CRLF a propósito por la regla de `*.bat`.

- **Hashes registrados de r10** (`reevaluation-attempt1.json`, `sourceEvidence`, 18 archivos): sin atributos, el clon LF coincide en 5 y falla en 13. Con la propuesta coinciden los 18 en los clones LF y CRLF.
- **Las 13 suites con hashes fijados más las corregidas** (`T-*`): sin atributos, el clon CRLF tiene 7 suites y 17 pruebas fallidas, exactamente los fallos del worktree. Con la propuesta aprueban las 232 pruebas en LF y en CRLF.
- **Jest completo en paralelo con caché fría, con la propuesta** (`F-*`): en los clones CRLF y LF, 116 suites aprobadas, 7 omitidas y 0 fallidas; 1.929 pruebas aprobadas, 14 omitidas y 0 fallidas.
- **Migración de un checkout CRLF existente**, probada en un clon desechable: se reescribieron desde el índice todos los archivos con seguimiento salvo los que tenían cambios reales. El cambio real se conservó, todo lo demás quedó en LF y las 13 suites aprobaron (`T-clone-none-crlf-migrated-targeted.txt`).

## 3. Clasificación de archivos

| Clase | Ejemplos | Política |
|---|---|---|
| Código y texto de trabajo | `src/`, `scripts/`, `__tests__/`, `android/` (`*.kt`, `*.gradle`, `*.xml`), configuración y `*.md` de raíz | se guardan en LF y se extraen en LF (`text=auto eol=lf`) |
| Scripts solo de Windows | `android/gradlew.bat` | `text eol=crlf` |
| Binarios | `*.db`, `*.apk`, `*.dex`, `*.jar`, `*.keystore`, `*.png`, `*.ttf`, `*.zip`, `*.bundle` | `binary` |
| Evidencias (identidad por bytes) | todo `docs/<carpeta>/**`: JSON, TXT, logs, CSV, manifiestos, veredictos y hashes, incluidas C3A r1–r10 | `-text`: bytes exactos, sin conversión ni al guardar ni al extraer |
| Prosa de documentación | `docs/*.md` de primer nivel | `text eol=lf` |

## 4. Propuesta (`gitattributes.propuesto`, no aplicada)

```gitattributes
* text=auto eol=lf
*.bat text eol=crlf
*.cmd text eol=crlf
*.apk binary
*.aab binary
*.dex binary
*.jar binary
*.keystore binary
*.jks binary
*.so binary
*.db binary
*.db-wal binary
*.db-shm binary
*.sqlite binary
*.sqlite3 binary
*.png binary
*.jpg binary
*.jpeg binary
*.webp binary
*.ttf binary
*.otf binary
*.zip binary
*.bundle binary
docs/** -text
docs/*.md text eol=lf
```

**Procedimiento de adopción** (requiere autorización):

1. Hacer commit de `.gitattributes` **antes** o **en el mismo commit** que las evidencias r9/r10. Si se añaden antes sin la política, se normalizan.
2. No usar `--renormalize`: el índice ya está en LF y no hay nada que renormalizar.
3. En cada checkout CRLF existente, después de recibir la política:
   - anotar los cambios reales (`git diff --name-only` **antes** de que los atributos entren);
   - borrar y volver a extraer el resto de archivos con seguimiento (`git checkout-index`). Sin borrar, git no los reescribe.
   - Alternativa más simple: un worktree o clon nuevo.
4. Hasta hacer `git add` de esos archivos, `git status` puede mostrar falsos «modificados» sin diff. Solo se refresca la caché de metadatos; el contenido no cambia.

## 5. Riesgos

- **`docs/** -text` deja sin normalizar cualquier texto nuevo bajo `docs/<carpeta>/`**, también la prosa de esas carpetas: se guarda tal como se escribe. Es intencionado, porque en ellas no hay forma segura de distinguir prosa de evidencia por la ruta.
- **Archivos mixtos** (67 en r10 y 1 en r9): se conservan exactamente. Cualquier conversión sería irreversible.
- **`gradlew.bat`** pasa a extraerse en CRLF en todas las plataformas. En Linux no se usa.
- **Migración de los checkouts Windows existentes:** si se hace mal, se pueden pisar cambios reales. Hay que seguir el procedimiento o usar un clon nuevo.
- **Huellas históricas basadas en CRLF.** Algunos manifiestos antiguos registran huellas de las fuentes tal como estaban en un checkout CRLF, por ejemplo `3e48…` de `phase6b/probes.ts`. Son registros históricos: ninguna prueba vigente los exige byte a byte (la CI LF está en verde) y la política no los altera.

## 6. Pruebas necesarias al aplicar

- Repetir `simulate.sh` y `compare.cjs` con el `.gitattributes` real: los clones LF y CRLF deben ser idénticos a los bytes originales (salvo `gradlew.bat`).
- Verificar los hashes registrados de r9/r10 (manifiestos, `reevaluation-attempt1.json` y `tools.sha256.txt`) en un clon LF.
- Ejecutar las 13 suites con hashes fijados y Jest completo en un clon CRLF y en un clon LF.
- Comprobar `git ls-files --eol` tras el commit: las evidencias deben aparecer como `-text` con sus bytes originales.

## 7. Criterios de aceptación

- Las evidencias C3A r1–r10 y el resto de `docs/` conservan su SHA-256 original en clones LF y CRLF.
- El código se extrae en LF en todas las plataformas.
- Jest completo aprueba en clones LF y CRLF.
- No cambia ningún blob ya confirmado: el diff del commit de adopción es solo `.gitattributes`.

## 8. Recomendación técnica

Adoptar la propuesta en un commit propio, antes de hacer commit de las evidencias r9/r10, y migrar este worktree con el procedimiento del punto 4 o con un clon nuevo. Sin esa política, hacer commit de r9/r10 con la configuración actual corrompería sus hashes.

## 9. Implementación (2026-11-17, autorizada; sin commit)

**Qué se hizo:**
- Se añadió `.gitattributes` en la raíz, con las reglas de `gitattributes.propuesto` y comentarios. Es el único archivo nuevo de esta parte.
- No se usó `--renormalize`, no se restauró el worktree y no se cambió `core.autocrlf`.
- El índice no tiene ningún archivo `i/crlf` ni `i/mixed`, así que no había nada que renormalizar.

**`git check-attr` sobre rutas reales:**

| Rutas | Atributos resultantes |
|---|---|
| Evidencias de r7, r9 y r10, incluido su README | `text: unset` |
| `.db` y `.keystore` | `text` y `diff` en `unset` |
| `docs/*.md` de primer nivel | `text: set`, `eol: lf` |
| Código | `text: auto`, `eol: lf` |
| `gradlew.bat` | `text: set`, `eol: crlf` |

En los archivos con `text` desactivado, el `eol: lf` heredado no tiene efecto.

**Simulación con el archivo real** (`implementacion/`, en `C:/sf-eol2-20261116`):
- Los clones LF y CRLF son idénticos byte a byte a los originales en 20.856 archivos. La única excepción es `gradlew.bat`, en CRLF por diseño.
- Las 18 huellas del reinicio del HONOR coinciden en los dos clones.
- Ninguno de los 950 archivos de código tiene CRLF.
- Las evidencias r9/r10 se guardan tal cual: 593 `i/crlf`, 68 `i/mixed`, 186 `i/lf`, 128 `i/none` y 34 binarias, todas con `-text`.
- Los cambios reales se detectan (CRLF→LF, LF→CRLF y un byte), y la restauración devuelve bytes idénticos con el árbol limpio.

**Jest completo en el checkout CRLF de estado final:** 117 suites y 1.943 pruebas aprobadas, 0 fallos (ver el diagnóstico A, sección 9).

**Riesgo de migración en este worktree:**
- Sus archivos históricos de `docs/` están en CRLF en disco, porque se extrajeron con `autocrlf` antes de la política.
- `git status` no los marca porque su caché de metadatos no ha cambiado. Pero si se tocan y se hace `git add`, se guardarían en CRLF y cambiarían sus hashes.
- **No hacer `git add` masivo de `docs/` desde este worktree.** Integrar desde un clon o worktree nuevo, o seguir el procedimiento de la sección 4.
