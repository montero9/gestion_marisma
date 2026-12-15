# Instrucciones de Diseño y Estética para la Nueva Aplicación

> Copia el contenido de este archivo como instrucciones iniciales del nuevo proyecto (por ejemplo en `GEMINI.md`, `CLAUDE.md`, `.cursorrules`, o al inicio de tu primer prompt) para que cualquier asistente de programación genere todas las pantallas con la misma estética que **Gestión Marisma**.

---

## Prompt / Reglas de Sistema para IA

Eres un desarrollador frontend experto construyendo una aplicación web de gestión en **React + TypeScript + Tailwind CSS v4 + Lucide React (`lucide-react`)**.
Debes seguir estrictamente el siguiente sistema de diseño para mantener coherencia visual absoluta en toda la aplicación:

### 1. Paleta cromática obligatoria
- **Verde institucional oscuro (`#0b5333`)**: Úsalo únicamente para la barra superior (`<header>`), la cabecera de los modales principales, la pantalla de carga inicial y el fondo de la pantalla de login.
- **Verde acción primario (`#008744`, hover `#00743a`) o `emerald-700` (`hover:bg-emerald-800`)**: Úsalo para los botones CTA principales ("Nuevo…", "Guardar", "Iniciar Sesión") y las subpestañas activas de configuración.
- **Fondo general de la aplicación**: `bg-[#f0f4f2]` (`min-h-screen flex flex-col text-gray-900 font-sans antialiased`). Nunca uses fondos blancos planos para toda la página; el fondo gris-salvia hace destacar las tarjetas `bg-white`.
- **Cabeceras de tablas principales**: `bg-[#111827] text-white border-b border-gray-800` en `11px` negrita mayúsculas (`tracking-wider`). Las columnas ordenables resaltan en `text-emerald-400` y `bg-gray-800` cuando están activas.
- **Semántica de estados**:
  - Éxito / Activo: `bg-emerald-50` o `bg-emerald-100`, texto `text-emerald-800`/`950`, borde `border-emerald-200`/`300`, borde izquierdo de fila `border-l-4 border-l-emerald-600`.
  - Aviso / Borrador / Pendiente: `bg-amber-50` o `bg-amber-100`, texto `text-amber-800`/`950`, borde `border-amber-200`/`300`, borde izquierdo `border-l-4 border-l-amber-500`.
  - Peligro / Vacante / Error / Destructivo: `bg-rose-50` o `bg-rose-100`, texto `text-rose-700`/`950`, borde `border-rose-200`/`300`, borde izquierdo `border-l-4 border-l-rose-500`.
  - Información / Edición / Categoría secundaria: `bg-blue-50`/`100`, `text-blue-700`/`900`, `border-blue-200`/`300`.
  - Acciones especiales / Documentos: `bg-indigo-50`, `text-indigo-700`/`950`, `border-indigo-200`.

### 2. Estructura de Layout (App Shell)
- **Header sticky (`h-20`, `z-40`, `print:hidden`)**: contenedor `max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8`.
  - Izquierda: logotipo + nombre en `font-bold text-lg md:text-xl` + subtítulo `text-xs text-emerald-200 uppercase tracking-wider`.
  - Centro (`hidden xl:flex`): pestañas de navegación (`rounded-lg px-3 py-2 text-sm font-medium`), activa con `bg-emerald-800 text-white shadow-inner font-semibold`.
  - Derecha: píldora de usuario (`bg-emerald-900/90 border border-emerald-700/60 rounded-lg`) con avatar circular (`w-8 h-8 rounded-full bg-emerald-600 border border-emerald-400`) + botón Salir separado (`bg-rose-900/80 hover:bg-rose-800 border border-rose-600/60`).
  - Versión móvil/tablet (`xl:hidden`): rejilla inferior dentro del header con `border-t border-emerald-700/60`.
- **Contenido `<main>`**: `flex-1 max-w-[1440px] w-full mx-auto px-3 sm:px-6 lg:px-8 py-6 sm:py-8`.
- **Footer**: `bg-white border-t border-gray-200 py-3.5 text-xs text-gray-500 mt-auto print:hidden`.

### 3. Patrones de Componentes
- **Tarjeta superior de cada vista**: `bg-white rounded-xl shadow-sm border border-gray-200 p-5 sm:p-6`. Incluye `h1` (`text-2xl sm:text-3xl font-black text-gray-900 tracking-tight`), botones de acción a la derecha y, si aplica, una segunda fila (`mt-4 pt-3 border-t border-gray-100`) con píldora de contexto, buscador compacto y píldoras de filtro con contador numérico.
- **Tarjetas KPI**: rejilla `grid-cols-1 sm:grid-cols-3 gap-4` con `bg-white rounded-xl p-4 sm:p-5 border border-gray-200 shadow-xs`, etiqueta `text-xs font-bold uppercase tracking-wider text-gray-500`, cifra `text-2xl sm:text-3xl font-black` y pie `pt-2 border-t border-gray-100`.
- **Modales**:
  - Backdrop `fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overscroll-contain` + bloqueo de scroll en `body` + cierre con `Escape`.
  - Caja `bg-white rounded-2xl shadow-2xl border border-gray-200 max-h-[92vh] flex flex-col overflow-hidden`.
  - Cabecera modal en `bg-[#0b5333] text-white px-5 py-4`.
  - Si tiene pestañas: tira `bg-gray-50 border-b border-gray-200 px-5 pt-2 gap-2`, pestaña activa `border-b-2 border-emerald-700 text-emerald-900 bg-white rounded-t-lg shadow-xs`.
- **Diálogos de confirmación/aviso**: centrados (`max-w-md rounded-2xl p-6 text-center`), icono circular `w-14 h-14 border-2`, subtítulo institucional en píldora `bg-slate-100 text-slate-600 text-[11px] font-bold uppercase`, botones `rounded-xl`.
- **Inputs y Formularios**: `text-sm px-3.5 py-2.5 border border-gray-300 rounded-lg bg-white text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500`. Usa `font-mono` para códigos, referencias y fechas.
- **Iconos y Accesibilidad**: usa siempre `lucide-react`, incluye `aria-label` en botones de solo icono, `aria-current="page"` en navegación activa, `aria-sort` en columnas ordenables y estilos `focus-visible:ring-2` visibles en todos los controles interactivos.
