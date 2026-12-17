# Identidad y convenciones de GYMPRO

## Propósito de este documento

Este archivo resume la identidad de GYMPRO y las preferencias de interfaz que deben conservarse al crear o modificar pantallas, modales y componentes. Debe leerse junto con `CONTEXTO_GYMPRO.md`, `cambios.md` y las reglas de `.codex/`.

La prioridad es mantener una aplicación de gimnasio premium, clara y operable: la interfaz puede evolucionar, pero no debe perder su jerarquía visual, su densidad controlada ni las reglas de negocio existentes.

## Identidad del producto

GYMPRO es una aplicación de gestión de gimnasios y entrenamiento. Sus áreas principales incluyen administración, recepción, socios, pagos, rutinas, ejercicios, entrenamiento en vivo y vistas específicas para el socio.

La experiencia debe sentirse:

- Premium, oscura y tecnológica, sin parecer una consola técnica fría.
- Compacta y eficiente para el uso diario del personal del gimnasio.
- Clara en estados, permisos, acciones peligrosas y sesiones activas.
- Consistente entre escritorio y móvil.
- En español correcto y natural en todo texto visible para usuarios.

## Lenguaje visual

La dirección visual se denomina internamente `crystal-liquid`:

- Fondos negros o carbón, con superficies oscuras ligeramente diferenciadas.
- Cards de vidrio oscuro, bordes internos suaves, blur y sombras profundas.
- Acento principal verde ácido para acciones positivas, actividad y estados activos.
- Acento dorado para cuotas, membresías, pagos y datos de valor económico.
- Rojo sobrio para peligro, bloqueo, baneo o eliminación; no usarlo como decoración.
- Gradientes y brillos controlados. El glow debe reforzar la jerarquía, no competir con el contenido.
- La estrella de favoritos y otros indicadores deben brillar dentro de su propia forma, sin desbordar el borde ni crear manchas alrededor.

Las variables y tokens ya existentes en `src/app/globals.css` tienen prioridad. Antes de agregar colores o sombras nuevas, buscar si existe un token o clase equivalente.

## Reglas generales de composición

- Reutilizar los componentes y patrones existentes antes de crear un componente paralelo.
- Respetar el padding, los bordes y el ancho disponible de cada contenedor.
- Usar `min-width: 0`, `minmax(0, 1fr)`, `overflow-wrap: anywhere` o `word-break` cuando un nombre, correo, código o etiqueta pueda ser largo.
- No permitir que los textos se deformen, se superpongan o se reduzcan hasta volverse ilegibles.
- En desktop se prefieren grids compactas de dos o tres columnas; en móvil deben pasar a una columna sin overflow horizontal.
- Mantener acciones relacionadas juntas y separar visualmente las acciones destructivas.
- Los identificadores internos (`member`, `week`, etc.) no deben mostrarse si existe un nombre legible para el usuario.
- Corregir siempre los acentos y la codificación UTF-8. Nunca introducir mojibake como `SesiÃ³n`.

## Convención para modales

### Contenedor

El modal estándar es `DashboardDialog`, definido en `src/components/dashboard-fields.tsx`. No crear otro cascarón modal salvo que exista una necesidad demostrable y compatible con la arquitectura.

Para los modales nuevos o rediseñados de la línea crystal:

```tsx
<DashboardDialog
  variant="crystal"
  contentClassName="feature-crystal-modal"
  title="Título visible"
  close={onClose}
>
  {/* contenido */}
</DashboardDialog>
```

`variant="crystal"` evita que las clases heredadas de los paneles antiguos (`editor`, `admin-panel`) pisen los estilos nuevos. `contentClassName` debe tener un namespace propio de la funcionalidad.

### Estructura recomendada

Un modal de detalle normalmente sigue esta jerarquía:

1. Encabezado con título, contexto visual opcional —foto, avatar, icono o estado— y botón de cerrar.
2. Resumen principal con la información que determina la decisión del usuario.
3. Cards o subcards de datos relacionados, con una separación visual clara.
4. Tabs o segmentos cuando hay grupos de información que no deben amontonarse.
5. Acciones principales visibles y agrupadas.
6. Acciones destructivas al final, separadas y con tratamiento visual de peligro.

En espacios estrechos, el botón de editar puede ser solo un icono, pero debe conservar `aria-label` y `title`. Los botones importantes no deben desaparecer ni quedar escondidos por el título.

### Dimensiones y responsive

- El encabezado debe aprovechar el ancho disponible y permitir que el título ocupe el espacio restante.
- Las filas de nombre, categoría, estado y acciones deben usar grids flexibles, no anchos fijos que colapsen el texto.
- Los controles 50/50 son preferibles para acciones equivalentes, siempre que tengan espacio suficiente.
- En móvil, convertir grids de dos o tres columnas en una columna y mantener los controles táctiles utilizables.
- Evitar modales con contenido que quede cortado detrás del viewport; el cuerpo debe poder desplazarse.
- No usar posicionamiento sticky si puede tapar botones, tabs o el encabezado del modal.

### Estado y acciones

- Mostrar estados activos con el punto verde y el glow ya existente, por ejemplo `.routine-live-dot`.
- Una sesión cerrada debe limpiar de inmediato el resaltado local y sus indicadores, no esperar a un refresco visual posterior.
- Deshabilitar botones mientras una operación está pendiente y mantener una señal clara de carga.
- Las acciones peligrosas deben pedir confirmación cuando el patrón existente lo haga y nunca mezclarse visualmente con una acción primaria.
- El botón primario suele usar el acento verde ácido; las acciones secundarias pueden usar estilo glass/neumorphic.

## Componentes que se deben preferir

| Componente o patrón | Uso recomendado |
| --- | --- |
| `DashboardDialog` | Modal estándar de dashboard y modales crystal. |
| `CompactDialog` | Confirmaciones o diálogos pequeños ya existentes. |
| `CosmicButton` | Acción primaria con el tratamiento visual del proyecto. |
| `NeumorphButton` | Acción secundaria o control compacto con superficie elevada. |
| `HaloTabs` y sus variantes | Secciones relacionadas dentro de un modal o panel. |
| `CopyButton` | Copiar códigos, UID, PIN u otros valores sin duplicar lógica. |
| `HaloSelectField` | Selectores con apariencia consistente. Mostrar etiquetas legibles, no IDs. |
| `Notice`, `Loading` y toasts existentes | Feedback, carga y errores sin inventar notificaciones paralelas. |
| `ExerciseMediaImage` | Thumbnail o GIF de ejercicios. Mantener fallback si no existe media. |
| `RoutineIconDisplay` | Iconografía de rutinas y estados relacionados. |
| `MemberFields` | Campos de socio, cuando el flujo ya los utiliza. |

Los nombres exactos y las props disponibles deben verificarse en el archivo del componente antes de usarlo. No asumir una API distinta para ahorrar una inspección.

## Convenciones de CSS

- Nombrar las clases por funcionalidad y variante: `.member-crystal-*`, `.routine-crystal-*`, `.exercise-detail-crystal`, etc.
- Evitar nombres genéricos como `.modal-title`, `.card`, `.button` si pueden afectar otras pantallas.
- Mantener los estilos de una funcionalidad agrupados y usar media queries cercanas a sus reglas.
- No sobrescribir globalmente clases legacy para arreglar un modal nuevo.
- Si el componente usa `data-ui`, conservarlo: facilita identificar la variante real durante revisión y depuración.
- Los bordes y glows deben permanecer dentro del componente. No crear sombras que se corten por `overflow: hidden` sin comprobar el resultado.
- La estrella de favoritos debe usar el color y glow sobre el elemento de la estrella, con clipping o límites adecuados para que el brillo no abandone su silueta.

## Accesibilidad y calidad de interacción

- Usar elementos `<button type="button">` para acciones.
- Todo control solo-icono debe tener `aria-label` y, cuando corresponda, `title`.
- Conservar `aria-expanded`, `aria-modal`, roles y estados existentes.
- Los textos visibles deben explicar la acción; un icono no reemplaza una etiqueta en una acción ambigua.
- Mantener foco y cierre coherentes en modales.
- No ocultar errores de API ni mostrar secretos al usuario.

## Reglas de arquitectura que la UI debe respetar

- Las operaciones de datos pasan por `src/app/api/[action]/route.ts`.
- El acceso administrativo a Firestore y Storage permanece en servidor, principalmente en `src/server/`.
- Toda operación debe conservar verificación de identidad, rol, gimnasio y permisos.
- No mover lógica de servidor al cliente para resolver un problema visual.
- No agregar endpoints paralelos ni acceso directo de Firestore desde componentes cliente.
- No incluir secretos, tokens, claves privadas, datos reales de socios ni archivos de credenciales.

## Qué evitar

- Rediseñar pantallas o agregar funcionalidades cuando la petición solo solicita una corrección puntual.
- Duplicar modales existentes con pequeñas variaciones.
- Mezclar clases legacy (`editor`, `admin-panel`) con un modal crystal sin comprobar sus efectos.
- Usar IDs internos como texto de presentación cuando hay un nombre disponible.
- Encajar demasiados botones en una sola fila hasta provocar colapso o overflow.
- Resolver un problema de responsive con anchos fijos, truncados agresivos o texto ilegible.
- Agregar glows excesivos, animaciones innecesarias o colores fuera de la paleta.
- Cambiar reglas de negocio, permisos o flujos de guardado como parte de un ajuste meramente visual.

## Checklist antes de cerrar un cambio de modal o componente

- [ ] Leí `CONTEXTO_GYMPRO.md`, `cambios.md` y las reglas aplicables de `.codex/`.
- [ ] Busqué un componente o patrón existente antes de crear uno nuevo.
- [ ] El modal usa `DashboardDialog` y `variant="crystal"` cuando corresponde.
- [ ] El `contentClassName` tiene namespace específico y no pisa otras vistas.
- [ ] El encabezado, título, botones y textos sobreviven en móvil sin colapsar.
- [ ] Los botones solo-icono tienen etiqueta accesible.
- [ ] Los estados activos, cargando, error y cerrado se reflejan inmediatamente.
- [ ] Los IDs internos no aparecen como etiquetas de usuario si existe un nombre.
- [ ] No hay mojibake ni strings sin acentos.
- [ ] No se tocaron permisos, API o reglas de negocio sin que la tarea lo pidiera.
- [ ] Ejecuté las verificaciones apropiadas, al menos `npm run typecheck` y `git diff --check` cuando el cambio afecta código.

## Para futuras sesiones de Codex

Antes de implementar, leer en este orden:

1. `.codex/base_rules.md`.
2. La skill aplicable dentro de `.codex/skills/`, si la tarea involucra acceso, asistencia, permisos o secretos.
3. `CONTEXTO_GYMPRO.md` para el contexto funcional y técnico.
4. `cambios.md` para prioridades y pendientes actuales.
5. Este archivo para identidad visual y convenciones de interfaz.

Si una petición contradice una regla existente, conservar la arquitectura y pedir aclaración cuando el cambio afecte permisos, datos, seguridad o reglas de negocio.
