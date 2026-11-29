# C3A r11, intento 1 (API 24): diagnóstico del fallo

Evidencia, sin modificar: `android/api24/phasec3a-hotjournal-stage/`, `android/api24/phasec3a-hotjournal-verify/` y `android/api24/hotjournal-twostage/`.

- APK sintético: `087fede19c333bf49194b3ecf0a42753a3fd302033ba29c39dc5e11cbf61677b`.
- Atestación: `8ce460888b361af9e6ff1d552a788c83aaf4dbb24130e18e48036ba2e54f4d08`.
- Workspace: `C:/sf-c3a-r11-20261121`.

## Resultado

**Stage aprobado.** Android SQLite dejó una transacción sin confirmar:
- modo `persist`;
- journal de 62.072 bytes con firma `d9d505f920a163d7`;
- base en modo rollback;
- páginas no confirmadas ya volcadas (SHA-256 de la base `4a4a647f…`, distinto del confirmado `1024eb61…`).

El proceso, con PID 3731, se mató con `am force-stop`.

**Verify, PID 3906, proceso nuevo:**
- `hot-journal-real-after-kill`: **aprobado**. El journal seguía caliente, con los mismos bytes y la base con páginas no confirmadas.
- `native-openers-refuse-pending-without-writing`: **aprobado**. `resolve(NO_RECOVERY)`, `resolve(RECOVERY_OWNER)` sin permiso y el receptor real (`withDatabase`) respondieron `DATABASE_RECOVERY_PENDING` (reintentable, sin recuperación obligatoria). Base y journal quedaron idénticos y el journal siguió caliente.
- `owner-recovers-committed-state`: **fallido** con «Binding changed».

## Causa: defecto de la comprobación del harness, no de producción

- El stage siembra una instalación **nueva**. Su binding JS tiene `fileIdentity: null` (estado `create`).
- Kotlin registró la identidad física al confirmar la instalación: `64512:115811`, guardada en el stage como `identity`.
- Tras la muerte del proceso, la apertura por el dueño JS devolvió la misma generación (`f096f369…`), instalación, dataset, archivo y época, con `fileIdentity: "64512:115811"`, que es exactamente la identidad registrada.
- La comprobación comparaba el binding completo con el del stage y no tenía en cuenta ese cambio legítimo.

Por este fallo **no llegaron a verificarse** el volcado financiero ni el estado posterior de los archivos.

## Corrección y reintento

En `scripts/c3a/r11/phaseC3AHarness.js`, la comprobación exige ahora el binding del stage con `fileIdentity` igual a la identidad registrada. Se rechaza si el binding del stage tenía otra identidad no nula.

El cambio afecta al bundle JS, así que el intento 2 usa un workspace, un APK y una atestación nuevos, y evidencias propias. Este intento 1 se conserva como fallo registrado.
