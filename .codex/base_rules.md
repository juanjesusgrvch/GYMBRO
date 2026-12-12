# Reglas base de GYMPRO

## Stack confirmado
- Next.js 15 con App Router y TypeScript.
- React 19.
- Firebase Admin SDK para operaciones de servidor; Firebase Client SDK para las funciones de cliente que correspondan.
- Zod valida los datos de entrada del servidor.
- Firestore y Storage se consumen desde el servidor. Las reglas actuales deniegan todo acceso directo desde clientes.

## API y arquitectura
- La API se concentra en `src/app/api/[action]/route.ts`. Es un único endpoint dinámico que despacha por `action` y usa `POST` para procesar operaciones.
- No crear endpoints nuevos ni rutas API paralelas. Integrar cada operación nueva en el dispatcher existente, definir su esquema Zod y aplicar allí los controles de identidad, rol y gimnasio que correspondan.
- Mantener la lógica de datos en módulos `src/server/`; no trasladar acceso Admin/Firestore al cliente.
- Las acciones que acceden a datos deben verificar identidad y permisos en servidor. No confiar en rol, UID, gimnasio ni otros permisos enviados por el cliente.
- Preservar la semántica de errores `RequestError`, el manejo de `ZodError` y las respuestas sin caché del dispatcher.

## Firebase y configuración
- Mantener las reglas de Firestore y Storage cerradas al acceso directo desde clientes; usar Firebase Admin en servidor.
- Para futuras integraciones, consultar `.env.firebase.local` para valores del SDK web. Next.js no carga ese archivo automáticamente. Usar `.env.local` para emuladores y `.env.example` para ejemplos.
- Los valores `NEXT_PUBLIC_` son públicos y solo deben contener configuración apta para el navegador.
- Probar cambios de Firebase con emuladores y verificar las reglas efectivas del proyecto antes de usar datos reales.

## Seguridad y repositorio
- Nunca incluir secretos, credenciales, claves privadas, tokens, archivos de cuentas de servicio, backups de Firestore ni datos de socios en el código o en commits.
- Antes de un commit o push, revisar los archivos preparados. Guardar secretos de producción en el gestor de secretos del entorno de despliegue.
- Leer siempre `GYMPRO\cambios.md` antes de cada iteración para modificar y revisar prioridades. verificar si la petición fue solucionada anteriormente, descartar y borrar automaticamente. 
- Consultar `.codex/skills/security_secrets.md` al trabajar con permisos, roles o secretos.
- Consultar `.codex/skills/attendance_access.md` antes de cambiar acceso o asistencia.
