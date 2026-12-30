# Sesión en el Honor: 4.6E, PR 1 a PR 4

**Estado: hecha (2026-12-29); resultados al final.** El propietario autorizó compilar e instalar, confirmó el serial `AXCC6R3919012932` y aceptó el riesgo de la clave de Gemini. APK de `7225cbf3`, SHA-256 `02509D2B…FA57`. Estado inicial: letra 0,85, densidad 480 sin ajuste y tema oscuro. Solo `com.smartfin.prueba`, con datos sintéticos; `com.smartfin` no se toca.

Son unos 10 minutos con el teléfono en la mano; la preparación va aparte.

## Preparación (tras la autorización)

Desde un checkout de la rama `fase-4-6e4-suscripciones` con su propio `node_modules` (`npm ci`). Con `node_modules` enlazado, Metro no empaqueta el JavaScript.

1. `adb devices -l`: el propietario confirma el serial del CRT-NX3. Va en todas las órdenes como `<serial>`.
2. **Clave de Gemini:** la variante `prueba` la deja al alcance de cualquier equipo con ADB autorizado. El propietario la borra en Ajustes o acepta el riesgo. No se usa `clear`: los datos de prueba que ya haya se conservan.
3. Anotar cómo está el teléfono, para dejarlo igual al final:

```powershell
adb -s <serial> shell settings get system font_scale
adb -s <serial> shell wm density
```

4. Compilar, comprobar el paquete e instalar. Si `aapt2` no responde `com.smartfin.prueba`, no se instala.

```powershell
$env:JAVA_HOME = 'C:\Program Files\Java\jdk-17'
cd android; .\gradlew.bat :app:assemblePrueba -PreactNativeArchitectures=arm64-v8a; cd ..
& "$env:ANDROID_HOME\build-tools\36.0.0\aapt2.exe" dump packagename android\app\build\outputs\apk\prueba\app-prueba.apk
adb -s <serial> install -r android\app\build\outputs\apk\prueba\app-prueba.apk
```

5. Abrir la app una vez, cargar los datos y volver a abrirla:

```powershell
node scripts/pruebaData.js --serial <serial> apply docs/fase-4/sesion-honor-4-6e.sql
```

Quedan «Música prueba» (semanal desde hoy, $ 19.900,50), «Gimnasio prueba» (mensual el día 31, con la cuenta «Ahorros cerrada») y un gasto de hoy para vincular.

6. En TalkBack, las sugerencias de uso deben estar activadas: el valor de cada campo y la fecha de «Saltar», «Vincular» y «Editar importe» van en la sugerencia, que se oye tras una pausa.

## Recorrido

### 1. TalkBack, tema oscuro (5 min)

| # | Qué hacer | Qué se debe oír o ver | ¿Bien? |
|---|---|---|---|
| 1 | Más → Suscripciones → «Próximos cobros» → «Próximos 30 días». Recorrer dos cobros seguidos de «Música prueba» | «Saltar» y «Vincular» añaden «Música prueba» y **la fecha de ese cobro**, distinta en cada uno | |
| 2 | En el **segundo** cobro de «Música prueba», «Saltar» y confirmar | «Cambios guardados.» una vez. Ese cobro desaparece y el primero sigue | |
| 3 | En el primero, «Vincular», elegir «Música prueba» y confirmar | Se oye el importe del movimiento y si está elegido. El cobro sale de la lista | |
| 4 | Volver → «Añadir suscripción» → «Crear suscripción» sin escribir nada, dos veces | «El nombre es obligatorio.» en cada intento | |
| 5 | Nombre «Luz prueba», importe «1500,75», cuenta «Banco de prueba», fecha: otro día del calendario, y crear | Cada campo dice su nombre y su valor; los días, «15 de enero de 2027»; el mes nuevo se oye al cambiarlo | |
| 6 | Abrir «Gimnasio prueba» → recorrer su historial | «Editar importe de este cobro» dice la suscripción y la fecha | |
| 7 | «Editar suscripción» → cuenta | «Ahorros cerrada. Está cerrada. Se conserva mientras no elijas otra.» La lista no ofrece esa cuenta | |
| 8 | Cambiar el nombre y guardar | La cuenta sigue siendo «Ahorros cerrada» | |
| 9 | Ajustes → «Crear PIN» (o «Cambiar PIN»), escribir **3** cifras y guardar | «La contraseña o PIN debe tener al menos 4 caracteres.» una vez. El campo conserva lo escrito y no cambia ningún PIN | |

### 2. Letra máxima con el teclado abierto (3 min)

TalkBack apagado. Letra 2,0 y densidad 540, y volver a abrir la app:

```powershell
adb -s <serial> shell settings put system font_scale 2.0
adb -s <serial> shell wm density 540
```

| # | Qué hacer | Qué se debe ver | ¿Bien? |
|---|---|---|---|
| 10 | «Añadir suscripción», tocar el importe y escribir «14356789,50» | El campo queda por encima del teclado y el importe no se corta | |
| 11 | Con el teclado abierto, bajar hasta «Crear suscripción» | El botón se alcanza y se lee entero | |
| 12 | Categoría → «Crear categoría», escribir un nombre con el teclado abierto | El campo y «Guardar categoría o subcategoría» caben a la vez | |
| 13 | Fecha contractual | Los siete días caben a lo ancho; «Usar fecha» queda fijo abajo | |
| 14 | «Saltar» un cobro, tocar la nota | La nota y «Confirmar salto» caben a la vez. Cerrar sin confirmar | |

### 3. Tema claro (2 min)

Letra y densidad anotadas. Ajustes → «Claro».

| # | Qué hacer | Qué se debe ver | ¿Bien? |
|---|---|---|---|
| 15 | Lista, próximos cobros, detalle y formulario | Se leen los textos secundarios, el aviso de cuenta cerrada y los campos | |
| 16 | Recordatorios encendido y apagado, y el día elegido del calendario | Se distingue el estado de un vistazo | |

## Al terminar

Restaurar la letra y la densidad anotadas y el tema. `wm density reset` solo si al empezar no había `Override density`.

```powershell
adb -s <serial> shell settings put system font_scale <anotada>
adb -s <serial> shell wm density reset
```

Comprobar en la base que solo cambió lo que se hizo:

```powershell
node scripts/pruebaData.js --serial <serial> query "SELECT s.name, s.amount, s.account_id, s.billing_day, o.expected_date, o.status, o.transaction_id FROM subscription_occurrences o JOIN recurring_subscriptions s ON s.id = o.subscription_id WHERE s.name LIKE '%prueba%' ORDER BY s.name, o.expected_date LIMIT 40"
```

Lo esperado: un cobro de «Música prueba» pagado con `honor46e-movement` y el siguiente saltado, los demás pendientes; el gimnasio con `honor46e-closed`; «Luz prueba» con 1500.75. El resultado se anota en `PLAN.md`. La sesión no mide frames.

## Resultados (2026-12-29)

Honor CRT-NX3, Android 15, TalkBack 17.2. El propietario saltó un cobro; el resto se hizo por ADB. Lo que dice TalkBack se leyó en pantalla con su opción «Mostrar respuesta hablada», moviendo el foco con el tabulador: nadie lo escuchó con gestos reales.

| Pasos | Resultado |
|---|---|
| 1 | Bien. «Saltar. Botón. Música prueba, 19 de enero de 2027», y 26 de enero en el siguiente; igual «Vincular» |
| 2, 3 | Bien. Se saltó el cobro del 29 de diciembre y se vinculó el del 5 de enero (al revés que en la guía). No se leyó el anuncio de «Cambios guardados.» |
| 4 | Bien. «El nombre es obligatorio.» en los dos intentos |
| 5, 8 | Bien. «Luz prueba» con 1500,75 y día 15; el gimnasio cambió de nombre y conserva la cuenta cerrada y el día 31. No se leyó el calendario con TalkBack |
| 6, 7 | Bien. «Editar importe de este cobro. Botón. Gimnasio prueba 2, 28 de febrero de 2027» y «Cuenta (opcional). Botón. Ahorros cerrada. Está cerrada. Se conserva mientras no elijas otra.» La lista no ofrece esa cuenta |
| 9 | Bien. El error se dice una vez, el campo conserva lo escrito y el PIN sigue desactivado |
| 10, 11, 13, 14 | Bien, con letra 2,0 y densidad 540 |
| 12 | Se puede usar, pero la hoja tapa el borde inferior del campo y su etiqueta |
| 15, 16 | Bien, a la vista; el contraste no se midió |

**Defectos menores, sin corregir:**
- Con letra máxima se parten palabras: «Suscripcion/es», «Nueva su/scripción», «Recordatorio/s» y el nombre junto al importe («Gimn/asio»).
- Hoja «Nueva categoría de gasto» con letra máxima y teclado: paso 12.
- Días del calendario con densidad 540: 42 × 48 dp.
- Ajustes (fuera de estos PR): TalkBack lee el botón de volver como un símbolo, sin nombre.

**Para el PR 5:** un gasto registrado desde «Vincular» con otra cuenta no se ofrece después, porque solo son compatibles los de la cuenta del cobro, y la del gimnasio está cerrada.

Al terminar se restauraron letra, densidad, tema y TalkBack. Los datos sintéticos siguen en la app de prueba.

## Próxima sesión

Pendiente de autorización y de confirmar el serial. Solo `com.smartfin.prueba`, con datos sintéticos.

1. Hoja «Nueva categoría de gasto» con letra máxima y teclado: el campo y su etiqueta se ven enteros, y el botón se alcanza desplazando (PR #73).
2. Un aviso real de un día antes: llega y dice «se cobra en 1 día» (PR #73).
3. «Vincular» → «Registrar nuevo gasto»: al volver, la hoja propone el gasto recién guardado y «Vincular este gasto» lo vincula (PR #72).
4. «Próximos cobros» → «Personalizado»: una fecha a medio escribir muestra el error y no cierra la pantalla (PR #71).
5. Hoja «Vincular»: «Más movimientos», pulsado nada más abrirla, no vuelve a la primera página (PR #71).
6. Pantalla de acceso (PR 6), con un PIN sintético y la huella del teléfono:
   - Huella aceptada, rechazada y cancelada; pulsar «Usar huella» con el aviso ya abierto.
   - Salir de la app con el aviso de huella abierto y con un PIN a medias: al volver, campo vacío y oculto.
   - Letra máxima y teclado: «Entrar con PIN» y el error se alcanzan desplazando.
   - TalkBack anuncia cada error, también tras cerrar el aviso de huella. Atrás no abre la app.
