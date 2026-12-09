# Acceso y asistencia

## Regla de negocio
- Registrar una asistencia únicamente después de una verificación física en el gimnasio: escaneo del QR vigente del gimnasio o, si se implementa el flujo, lectura física de un tag NFC instalado allí.
- El ingreso con PIN desde casa (`home-login`) es de lectura. No registra asistencia ni puede invocar una operación de check-in.
- Las consultas de estado (`home`, `member-attendance`, `qr-entry-status`) son de lectura y no crean registros.
- No añadir una acción que permita registrar asistencia desde el dashboard, con un PIN remoto, ni mediante una llamada del cliente que no demuestre el acceso físico.

## Implementación existente
- El flujo actual de registro está en `pin-login` dentro de `src/app/api/[action]/route.ts`: valida `gymId`, `qrKey` y PIN con Zod, resuelve la identidad mediante `qrToken` y llama a `checkIn` con la clave QR.
- `requireQr`/`validateQr` comprueban que la clave corresponda al QR vigente. NFC figura como tipo de prototipo/enlace, pero no existe un dispatcher independiente de check-in NFC; cualquier integración futura debe verificar el acceso físico de forma equivalente.
- `src/server/members.ts` crea un registro idempotente por socio y día (`uid_YYYY-MM-DD`) en una transacción. No permitir más de una entrada diaria por socio.

## Zona horaria y fecha
- Calcular siempre el día de asistencia con `gymDate()` de `src/lib/rules.ts`, cuya zona horaria es `America/Argentina/Buenos_Aires`.
- No usar la zona horaria del navegador, la zona del servidor ni `toISOString().slice(0, 10)` para decidir el día local de asistencia.
- Si una operación acepta un instante, derivar de ese instante el día con `gymDate(now)` para que la clave de idempotencia y los reportes coincidan.
