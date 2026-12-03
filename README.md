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

En **Ingreso**, Desarrollo puede copiar la URL de asistencia, generar e imprimir el QR del gimnasio seleccionado y regenerarlo si necesita invalidar el anterior. La URL apunta por defecto a Firebase App Hosting. Para probar con otro despliegue, configurá `GYMPRO_PUBLIC_ORIGIN` con su origen.

## Accesos e inscripción

- Desarrollo puede registrar gimnasios, cambiar de gimnasio, gestionar el inventario de prototipos NFC y QR y crear o rotar las claves del equipo. Cada gimnasio tiene una cuenta de dueño.
- Administración ve indicadores, socios, cuotas, ejercicios, rutinas y la recepción de su gimnasio. El instructor tiene acceso a recepción, consulta de cuotas y asignación de rutinas en su propio gimnasio.
- Desde el QR, el cliente ingresa con su PIN. Para un alta, el equipo abre **Agregar inscripción** desde Recepción o Socios, carga los datos y puede sortear el PIN. Ambos modos crean un socio y registran el plan y el importe. En **El socio ya pagó**, la vigencia se calcula desde la fecha de pago informada. Si falla el cierre, **Inscripciones pendientes de cierre** en Recepción permite retomar los campos guardados.
- **Socios** muestra diez registros por página y permite buscar por nombre o PIN exacto y filtrar por cuota, género o último plan registrado. Administración y Desarrollo pueden dar de baja a un socio desde su ficha. La baja bloquea su acceso y conserva el historial del gimnasio.
- Desde **Entrar desde casa**, el socio consulta su perfil y registra series con un código personal y su PIN. El código se genera en **Mi perfil → Acceso desde casa** después de ingresar. Volver a generarlo invalida el anterior. El equipo abre su panel con cuatro toques en **Acceso del equipo** o entrando directamente a `/admin`.
- Cada gimnasio asigna y reserva sus propios PIN de cuatro dígitos. El QR y el código personal de acceso desde casa identifican el gimnasio al validar el PIN. Los PIN ya indexados siguen funcionando. Los socios anteriores pueden obtener un PIN desde su perfil en Administración. En **Renovar cuota**, el equipo puede buscar por nombre o PIN y consultar el último pago.
- Cada alta tiene un ID de socio estable que referencia las cuotas, asistencias y entrenamientos de ese gimnasio. El campo `personId` permite vincular más adelante varias altas de una misma persona mediante un flujo de verificación explícito.

## Claves del equipo

1. Para usar una cuenta existente, ubicá su UID y correo en **Firebase Authentication → Usuarios**. Con `FIREBASE_PROJECT_ID` y las credenciales de Firebase Admin del entorno elegido, ejecutá `npm run staff:dev -- --existing UID CORREO`. El comando asigna el rol Desarrollo a esa cuenta y conserva sus métodos de ingreso.
2. Entrá a **/admin** con el correo y la clave de esa cuenta de Firebase Authentication.
3. Creá el gimnasio con **Nuevo gimnasio** o abrí uno existente y elegí **Cuentas del equipo**. Seleccioná **Administrador**, ingresá el correo de la persona, pulsá **Generar clave** o escribí una de 12 a 128 caracteres y guardá con **Crear acceso**. Cada gimnasio tiene un administrador y puede tener varios moderadores. El servidor requiere `STAFF_KEY_PEPPER` de al menos 32 bytes para crear accesos fuera de los emuladores.
4. Entregá el correo y la clave por un canal privado. Cada persona entra por **/admin**. Para rotar una clave del equipo, usá **Cambiar clave** junto a esa cuenta. La nueva clave se puede copiar en la confirmación y se descarta al pulsar **Listo**.

Para crear una cuenta independiente de Desarrollo con correo y clave, configurá `DEV_EMAIL` y `DEV_PASSWORD` y ejecutá `npm run staff:dev`. Para rotar esa clave, configurá el mismo correo y la nueva clave y ejecutá `npm run staff:dev -- --rotate`.

Los gimnasios se registran en Firestore al guardar un alta desde Desarrollo. El seed prepara únicamente el acceso local de Desarrollo en un archivo ignorado por Git.

Firebase Auth gestiona las contraseñas. Firestore conserva una huella HMAC privada para reservar cada clave a una sola cuenta, incluso entre gimnasios. Conservá `STAFF_KEY_PEPPER` para que las reservas sigan siendo válidas. Las cuentas creadas antes de este control se incorporan a la reserva cuando cambian su clave desde el panel o con el comando de rotación de Desarrollo.

## Prototipos NFC y QR

En **/admin → Gimnasios → Configuración → Prototipos NFC y QR**, Desarrollo registra cada dispositivo con un nombre y tipo. Usá **Copiar enlace fijo** para grabar la URL en NFC Tools o pegarla en el generador de QR. El enlace usa el dominio de App Hosting `gymbro--gympro-ce7eb.us-east4.hosted.app` y la ruta `/p/<gimnasio>/<prototipo>`. Publicá la ruta en App Hosting y comprobá el enlace antes de grabar los dispositivos.

Al escanear, se muestra por defecto la pantalla `/resenas/<gimnasio>` con el enlace de Google Maps del gimnasio. Desarrollo puede editar ese enlace desde **Configuración → Prototipos NFC y QR** o desde **Indicadores → Editar página de reseñas**. Para un prototipo particular, **Abrir otra URL en lugar de la página de reseñas** habilita una redirección HTTPS sin cambiar la dirección grabada. Al eliminar un prototipo se desactiva su enlace fijo. Si un dispositivo lleva grabada una URL directa, reemplazala una vez por el enlace fijo.

## Reseñas con NFC

Desde **Indicadores → Editar página de reseñas**, Desarrollo configura el nombre visible, el fondo vertical y el enlace al Perfil de Negocio. El botón **Reseñas en Google Maps** abre ese destino. Para llevar al cliente al formulario de reseña, usá el enlace que Google entrega en **Conseguir más reseñas**. La página pública se habilita al guardar.

Copiá el enlace NFC del dashboard y grabalo como URL en el tag del mostrador. Cada gimnasio tiene su propia página en `/resenas/<gimnasio>` con el dominio de App Hosting, incluso cuando se copia desde una vista local. La URL grabada se conserva aunque cambien el fondo o el destino de Google Maps. Las imágenes se guardan por gimnasio en el bucket de Firebase Storage `gympro-ce7eb.firebasestorage.app` para el proyecto de App Hosting, salvo que se configure otro bucket.

## Conectar un proyecto Firebase

Creá una aplicación web, habilitá Email/Password en Firebase Auth y la base de datos Firestore. Cargá las opciones web en `NEXT_PUBLIC_FIREBASE_*`, el proyecto en `FIREBASE_PROJECT_ID` y el origen HTTPS de la app en `GYMPRO_PUBLIC_ORIGIN`. Quitá las variables de emulador y configurá Application Default Credentials en el entorno del servidor y un `PIN_PEPPER` aleatorio de uso exclusivo de la app. Aplicá las reglas de `firestore.rules` a tu proyecto. Para el fondo de reseñas, configurá el bucket de Cloud Storage en `FIREBASE_STORAGE_BUCKET` (también se acepta `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`) y aplicá `storage.rules`. El servicio de Next.js necesita permisos para leer, escribir y borrar objetos del bucket. El navegador carga el fondo publicado a través de la app.

Usá el flujo de **Claves del equipo** para habilitar Desarrollo. Guardá la clave de producción en el gestor de secretos del entorno. La aplicación consulta Firestore desde el servidor.

Publicá los índices de `firestore.indexes.json` para el historial de Socios. Configurá `GYMPRO_PIN_VIEW_KEY` con 32 bytes aleatorios codificados en Base64 en el gestor de secretos antes de activar nuevas altas o cambios de PIN. Conservá esa clave para consultar los PIN cifrados. Los PIN anteriores continúan sirviendo para ingresar y se pueden consultar después de asignar uno nuevo desde Socios.

Las fechas de asistencia y renovación se calculan en Buenos Aires. El día indicado como vencimiento es el primer día fuera de vigencia. Un mes de cuota equivale a 30 días. La asistencia registra una visita por socio y por día exclusivamente cuando se valida el enlace del QR o NFC del gimnasio junto con el PIN. El perfil y el registro de rutinas se pueden usar desde casa sin sumar una visita.

### Habilitar el ingreso en Firebase App Hosting

1. En **Firebase → App Hosting → gymbro → Settings → Environment**, configurá `FIREBASE_PROJECT_ID=gympro-ce7eb`. Confirmá que las variables web `NEXT_PUBLIC_FIREBASE_*` apuntan al mismo proyecto y que no hay variables de emulador. App Hosting usa la cuenta de servicio del backend mediante Application Default Credentials. Quitá cualquier referencia a un archivo local en `GOOGLE_APPLICATION_CREDENTIALS`.
2. Vinculá desde Secret Manager `PIN_PEPPER` y `STAFF_KEY_PEPPER` con los mismos valores que se usaron para crear los PIN y las reservas de claves existentes. Configurá también `GYMPRO_PIN_VIEW_KEY` antes de dar altas o cambiar PIN. Si ya existe una clave de consulta, conservála. Si es la primera, debe contener 32 bytes aleatorios codificados en Base64. Estos valores son secretos del servidor.
3. Si los logs indican falta de permisos de Auth, verificá que la cuenta de servicio de ejecución pueda consultar y administrar Firebase Authentication. Si indican `iam.serviceAccounts.signBlob`, habilitá IAM Service Account Credentials API y otorgá **Service Account Token Creator** a la cuenta de ejecución sobre la cuenta firmante. Con la detección predeterminada son la misma cuenta. Limitá ese permiso a la cuenta de servicio.
4. Seleccioná **Save and deploy** y esperá a que el rollout quede activo. Verificá primero el acceso de Desarrollo en `/admin`. Desde **Gimnasios → Configuración → Claves del equipo** podés gestionar las cuentas de Administrador e Instructor. Elegí un gimnasio y usá **Recepción → Agregar inscripción** para dar de alta un socio y asignarle un PIN.
5. Probá el PIN con el enlace vigente en **Ingreso** cuando haya una asistencia real que registrar. El perfil del socio ya existe en Firestore y su usuario de Firebase Auth aparece después de su primer ingreso exitoso. Para acceso desde casa, el socio genera el código en **Mi perfil → Acceso desde casa** tras ingresar.

## Verificación

- `npm run typecheck`
- `npm test`
- `npm run test:integration` con los puertos del emulador libres
- `npm run build`
- Abrí el QR en un teléfono y verificá el teclado numérico, el paso a Inicio y el cierre del modal al tocar la pantalla. Probá **Agregar inscripción** desde Recepción y Socios.
