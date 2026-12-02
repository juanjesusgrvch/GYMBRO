# GYMPRO

Aplicación de gimnasio para registrar asistencia por QR, inscribir socios, renovar cuotas y llevar el entrenamiento por variante. Usa Next.js 15, App Router, React 19, TypeScript, Tailwind CSS y Firebase Auth/Firestore.

## Arranque local

Requiere Node.js 22 o posterior, npm y Java 21 para los emuladores de Firestore y Storage.

1. Ejecutá `npm ci` con el lockfile o `npm install` si todavía no está disponible.
2. Copiá `.env.example` a `.env.local`. En PowerShell, usá `Copy-Item .env.example .env.local`.
3. Ejecutá `npm run emulators` y dejá esa terminal abierta.
4. En otra terminal, ejecutá `npm run seed` y luego `npm run dev`.
5. Entrá a `http://localhost:3000/admin` con el acceso de Desarrollo de `secrets/gympro-dev.local.json`. Usá **Nuevo gimnasio** para probar el alta en el emulador de Firestore.

`npm run emulators` restaura la última copia local y guarda los cambios al cerrar normalmente. Podés guardar una copia con el emulador activo usando `npm run emulators:save`.

En **QR** podés imprimir el código del gimnasio seleccionado. En el entorno local, un QR con `localhost` apunta al dispositivo que lo escanea. Para probar en teléfonos, usá un entorno Firebase de prueba con la app en un origen HTTPS accesible desde los dispositivos y seteá ese origen en `GYMPRO_PUBLIC_ORIGIN`.

## Accesos e inscripción

- Desarrollo puede registrar gimnasios, cambiar de gimnasio, registrar enlaces a prototipos alojados y crear o rotar las claves del equipo. Cada gimnasio tiene una cuenta de dueño.
- Administración ve indicadores, socios, cuotas, ejercicios, rutinas y la recepción de su gimnasio. El instructor tiene acceso a recepción, consulta de cuotas y asignación de rutinas en su propio gimnasio.
- Desde el QR, el cliente entra con cuatro dígitos o pulsa **No tengo PIN · Solicitar inscripción** y lleva la referencia a recepción. El instructor completa los datos, puede sortear un PIN y dicta el código al cerrar el ticket. Al cerrar el ticket, registrá el importe y la vigencia del primer pago o ingresá el vencimiento de una cuota que el socio ya pagó. En ese caso también podés vincular una cuenta anterior que todavía no tenga PIN para el QR.
- Desde **Entrar desde casa**, el socio consulta su perfil y registra series con un código personal y su PIN. El código se genera en **Mi perfil → Acceso desde casa** después de ingresar. Volver a generarlo invalida el anterior. El equipo abre su panel con cuatro toques en **Acceso del equipo** o entrando directamente a `/admin`.
- Los PIN asignados mediante el flujo nuevo se reservan en toda la base. Los socios anteriores pueden obtener un PIN para el QR mediante una inscripción vinculada o desde su perfil en Administración. Los QR impresos que no incluyan la clave del gimnasio se reemplazan desde el panel.

## Claves del equipo

1. Configurá `FIREBASE_PROJECT_ID`, las credenciales de Firebase Admin, `DEV_EMAIL`, `DEV_PASSWORD` y un `STAFF_KEY_PEPPER` aleatorio de al menos 32 bytes en el entorno autorizado. Ejecutá `npm run staff:dev` para habilitar Desarrollo. Al volver a ejecutar el comando, la clave existente se conserva.
2. Para rotar esa clave, cargá el mismo correo y la nueva clave en el entorno y ejecutá `npm run staff:dev -- --rotate`. El cambio requiere que la cuenta ya tenga el rol Desarrollo.
3. Desde **/admin → Gimnasios**, Desarrollo despliega la tarjeta del gimnasio y abre **Configuración → Claves del equipo** para crear una cuenta por persona. Cada gimnasio tiene un administrador y puede tener varios moderadores. El panel permite asignar el correo real de la persona y una clave de 12 a 128 caracteres, ingresada o generada por Desarrollo.
4. Entregá el correo y la clave por un canal privado. Cada persona entra por **/admin**. Para rotar una clave del equipo, usá **Cambiar clave** junto a esa cuenta. La nueva clave se puede copiar en la confirmación y se descarta al pulsar **Listo**.

Los gimnasios se registran en Firestore al guardar un alta desde Desarrollo. El seed prepara únicamente el acceso local de Desarrollo en un archivo ignorado por Git.

Firebase Auth gestiona las contraseñas. Firestore conserva una huella HMAC privada para reservar cada clave a una sola cuenta, incluso entre gimnasios. Conservá `STAFF_KEY_PEPPER` para que las reservas sigan siendo válidas. Las cuentas creadas antes de este control se incorporan a la reserva cuando cambian su clave desde el panel o con el comando de rotación de Desarrollo.

## Reseñas con NFC

Desde **Indicadores → Reseñas en Google Maps**, el administrador o Desarrollo configura el nombre visible, el fondo vertical y el enlace al Perfil de Negocio. Para llevar al cliente al formulario de reseña, usá el enlace que Google entrega en **Conseguir más reseñas**. La página pública se habilita al guardar.

Copiá el enlace NFC del dashboard y grabalo como URL en el tag del mostrador. Cada gimnasio tiene su propia página en `/resenas/<gimnasio>`. La URL grabada se conserva aunque cambien el fondo o el destino de Google Maps. Para probar desde un celular, la URL debe usar el origen HTTPS accesible que configuraste en `GYMPRO_PUBLIC_ORIGIN`.

## Conectar un proyecto Firebase

Creá una aplicación web, habilitá Email/Password en Firebase Auth y la base de datos Firestore. Cargá las opciones web en `NEXT_PUBLIC_FIREBASE_*`, el proyecto en `FIREBASE_PROJECT_ID` y el origen HTTPS de la app en `GYMPRO_PUBLIC_ORIGIN`. Quitá las variables de emulador y configurá Application Default Credentials en el entorno del servidor y un `PIN_PEPPER` aleatorio de uso exclusivo de la app. Aplicá las reglas de `firestore.rules` a tu proyecto. Para el fondo de reseñas, configurá el bucket de Cloud Storage en `FIREBASE_STORAGE_BUCKET` (también se acepta `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`) y aplicá `storage.rules`. El servicio de Next.js necesita permisos para leer, escribir y borrar objetos del bucket. El navegador carga el fondo publicado a través de la app.

Usá el flujo de **Claves del equipo** para habilitar Desarrollo. Guardá la clave de producción en el gestor de secretos del entorno. La aplicación consulta Firestore desde el servidor.

Las fechas de asistencia y renovación se calculan en Buenos Aires. El día indicado como vencimiento es el primer día fuera de vigencia. Un mes de cuota equivale a 30 días. La asistencia registra una visita por socio y por día exclusivamente cuando se valida el enlace del QR o NFC del gimnasio junto con el PIN. El perfil y el registro de rutinas se pueden usar desde casa sin sumar una visita.

## Verificación

- `npm run typecheck`
- `npm test`
- `npm run test:integration` con los puertos del emulador libres
- `npm run build`
- Abrí el QR en un teléfono y verificá el teclado numérico, la solicitud de inscripción, el paso a Inicio y el cierre del modal al tocar la pantalla.
