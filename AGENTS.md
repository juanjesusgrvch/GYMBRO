# GYMPRO

- Para futuras integraciones con Firebase, consultá `.env.firebase.local` para los valores del SDK web. El archivo queda fuera de Git y Next.js no lo carga automáticamente. Usá `.env.local` para el emulador y `.env.example` para valores de ejemplo.
- Antes de un commit o push, revisá los archivos preparados para evitar publicar credenciales, claves privadas, tokens, archivos de cuentas de servicio, backups de Firestore o datos de socios. Guardá los secretos de producción en el gestor de secretos del entorno de despliegue. Reservá `NEXT_PUBLIC_` para valores que puede recibir el navegador.
- Conservá Firestore sin acceso directo desde clientes. Verificá la identidad y los permisos en cada operación de servidor que acceda a sus datos. Probá los cambios con los emuladores y verificá las reglas efectivas del proyecto antes de usar datos reales.
