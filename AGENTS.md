# GYMPRO

## Instrucciones para Codex
- Al iniciar una sesión, leer siempre `.codex/base_rules.md` antes de editar código.
- Si la tarea involucra acceso o asistencia, leer `.codex/skills/attendance_access.md` antes de escribir código.
- Si la tarea involucra permisos, roles o secretos, leer `.codex/skills/security_secrets.md` antes de escribir código.
- Al finalizar una tarea que prepare o implique un despliegue, ejecutar `.codex/workflows/pre_deploy.md` en el orden indicado y resolver los fallos antes de cerrar.
- Preservar las reglas de negocio y la arquitectura existentes; integrar acciones API en `src/app/api/[action]/route.ts`.

## Reglas del proyecto
- Para futuras integraciones con Firebase, consultar `.env.firebase.local` para los valores del SDK web. El archivo queda fuera de Git y Next.js no lo carga automáticamente. Usar `.env.local` para el emulador y `.env.example` para valores de ejemplo.
- Antes de un commit o push, revisar los archivos preparados para evitar publicar credenciales, claves privadas, tokens, archivos de cuentas de servicio, backups de Firestore o datos de socios. Guardar secretos de producción en el gestor de secretos del entorno de despliegue. Reservar `NEXT_PUBLIC_` para valores que puede recibir el navegador.
- Conservar Firestore sin acceso directo desde clientes. Verificar identidad y permisos en cada operación de servidor que acceda a sus datos. Probar cambios con emuladores y verificar las reglas efectivas del proyecto antes de usar datos reales.
