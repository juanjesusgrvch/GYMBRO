# Seguridad, roles y secretos

## Identidad y autorización
- Los roles de personal (`dev`, `admin`, `instructor`) se transportan como Firebase Authentication Custom Claims. En el código actual, Desarrollo también puede aparecer normalizado como `developer`; respetar la compatibilidad existente y la función `staffRole`.
- La sesión se verifica en servidor con Firebase Admin (`verifyIdToken(..., true)`). Revalidar identidad, rol, gimnasio asociado y permiso específico en cada operación de servidor que acceda o modifique datos.
- No confiar en claims copiados por el cliente, campos de perfil de Firestore ni parámetros de request como fuente de autorización.
- Los claims de socio (`member`, `qr`, `homeAccess`) distinguen los flujos actuales; no convertir `homeAccess` en permiso para mutar datos o registrar asistencia.

## Secretos
- Prohibido quemar secretos o credenciales en el código, historial, logs o artefactos publicados.
- Consumir secretos del servidor mediante `process.env` y validarlos al usarlos. Ejemplos actuales: `PIN_PEPPER`, `STAFF_KEY_PEPPER` y `GYMPRO_PIN_VIEW_KEY`.
- En Firebase App Hosting, configurar secretos de producción en Google Secret Manager y referenciarlos como variables de entorno de runtime. No poner secretos en `apphosting.yaml`, en variables `NEXT_PUBLIC_`, ni en archivos versionados.
- `NEXT_PUBLIC_` solo es para valores deliberadamente públicos que el navegador necesita (por ejemplo, configuración web de Firebase), nunca para peppers, claves privadas o tokens.
- `.env.example` puede llevar valores demostrativos no válidos para producción; `.env.local` se reserva para emuladores y `.env.firebase.local` contiene la configuración web local indicada por las reglas del proyecto.
- No imprimir valores secretos en errores o logs. Si falta un secreto requerido, fallar de forma segura.
