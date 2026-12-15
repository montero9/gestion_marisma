# Guía de Estilos y Sistema de Diseño ("Institucional Verde & Gestión")

Esta guía documenta el lenguaje visual, los tokens de diseño, la estructura de pantalla y los patrones de componentes extraídos de **Gestión Marisma de Hinojos**, adaptados de forma agnóstica al dominio para que cualquier nueva aplicación mantenga exactamente la misma estética, legibilidad y solidez visual.

---

## 1. Filosofía Estética y Stack Tecnológico

### Personalidad visual
- **Institucional, serena y de alta legibilidad**: diseñada para entornos de gestión administrativa, operativa y técnica donde priman la claridad de datos, la jerarquía inmediata y el contraste accesible.
- **Paleta base**: verde institucional profundo (`#0b5333`) en cabeceras y pantallas de acceso, verde esmeralda vivo (`#008744`) para acciones principales, fondo general gris-salvia suave (`#f0f4f2`) que hace destacar tarjetas blancas (`#ffffff`), y cabeceras de tabla oscuras (`#111827`) para anclar visualmente los listados densos.
- **Indicadores semánticos consistentes**: codificación rápida mediante bordes izquierdos (`border-l-4`) y píldoras suaves con borde (`bg-*-50 text-*-800 border-*-200`).

### Stack recomendado
- **Framework**: React + TypeScript + Vite
- **Estilos**: Tailwind CSS v4 (`@tailwindcss/vite`, `@import "tailwindcss";`)
- **Iconografía**: `lucide-react` (trazo limpio de `1.5px–2.5px`, tamaños `w-3.5 h-3.5` en botones compactos, `w-4 h-4` en navegación/tablas, `w-5 h-5` / `w-6 h-6` en cabeceras).
- **Idioma y formato**: `<html lang="es">`, tipografía `font-sans antialiased` del sistema y `font-mono` para códigos, identificadores, fechas (`dd/mm/yy`) y métricas numéricas clave.

---

## 2. Paleta de Colores y Tokens

### Colores de Marca y Superficies
| Token / Rol | Hex / Clase Tailwind | Uso principal |
|---|---|---|
| **Institucional Oscuro** | `#0b5333` (`bg-[#0b5333]`) | Cabecera principal (`<header>`), cabecera de modales principales, pantalla de carga y fondo de login. |
| **Institucional Secundario** | `emerald-900` / `emerald-800` | Píldora de usuario en header, pestaña activa de navegación (`bg-emerald-800`), estados hover en barra oscura. |
| **Acción Principal (CTA)** | `#008744` (`hover:bg-[#00743a]`) o `bg-emerald-700 hover:bg-emerald-800` | Botones primarios ("Nuevo…", "Guardar", "Iniciar Sesión") y subpestañas activas. |
| **Acento Claro sobre Oscuro** | `emerald-200`, `emerald-300`, `emerald-400` | Subtítulos en cabecera (`text-emerald-200`), focus rings en fondo oscuro (`focus-visible:ring-emerald-300`), flechas de ordenación activa (`text-emerald-400`). |
| **Fondo de Aplicación (Canvas)** | `#f0f4f2` (`bg-[#f0f4f2]`) | Fondo general del `<body>` / wrapper raíz para dar profundidad a las tarjetas blancas. |
| **Superficie Tarjeta / Modal** | `#ffffff` (`bg-white`) | Contenedores principales, tarjetas KPI, tablas y cuerpo de modales. |
| **Superficie Secundaria** | `bg-slate-50` / `bg-gray-50` | Paneles de filtros avanzados, pies de tabla, bloques agrupadores dentro de formularios y cabeceras de pestañas en modales. |
| **Cabecera de Tabla Oscura** | `#111827` (`bg-[#111827] text-white`) | `<thead>` de tablas de datos principales, con separador `border-b border-gray-800` y hover `bg-gray-800`. |

### Escala de Neutros (Texto y Bordes)
- **Títulos principales (`H1`) y énfasis fuerte**: `text-gray-900`
- **Etiquetas de formulario y texto cuerpo**: `text-gray-700` / `text-gray-800`
- **Subtítulos, metadatos, pies de página**: `text-gray-500`
- **Placeholders, iconos inactivos, texto deshabilitado**: `text-gray-400`
- **Bordes estándar de tarjetas/modales**: `border-gray-200`
- **Bordes de inputs/controles**: `border-gray-300`
- **Divisores internos suaves**: `border-gray-100`

### Colores Semánticos y de Estado
Cada estado combina **fondo suave (`-50` / `-100`) + texto oscuro (`-800` / `-900` / `-950`) + borde definido (`-200` / `-300`)**:

| Estado / Categoría | Fondo | Texto | Borde | Uso típico |
|---|---|---|---|---|
| **Activo / Correcto / Dentro** | `bg-emerald-50` / `bg-emerald-100` | `text-emerald-800` / `text-emerald-950` | `border-emerald-200` / `border-emerald-300` | Registros activos, éxito, confirmaciones, botón de movimiento/acción positiva. |
| **Aviso / Pendiente / Temporal** | `bg-amber-50` / `bg-amber-100` | `text-amber-800` / `text-amber-950` | `border-amber-200` / `border-amber-300` | Borradores, ausencias temporales, avisos de validación, etiquetas destacadas. |
| **Error / Vacante / Destructivo** | `bg-rose-50` / `bg-rose-100` | `text-rose-700` / `text-rose-950` | `border-rose-200` / `border-rose-300` | Errores, elementos vacantes/libres, botón de eliminar (`hover:bg-rose-50`), botón "Salir" (`bg-rose-900/80`). |
| **Informativo / En Proceso / Categoría A** | `bg-blue-50` / `bg-blue-100` | `text-blue-700` / `text-blue-900` | `border-blue-200` / `border-blue-300` | Etiquetas de agrupación/asociación, acciones de edición (`text-blue-600 hover:bg-blue-50`), envíos en curso. |
| **Especial / Permutas / Documentos** | `bg-indigo-50` | `text-indigo-700` / `text-indigo-950` | `border-indigo-200` | Acciones especiales de gestión, contadores de documentos adjuntos. |
| **Secundario / Pregunta / Etiqueta** | `bg-purple-50` / `bg-teal-100` | `text-purple-700` / `text-teal-700` | `border-purple-200` / `border-teal-300` | Clasificaciones secundarias o diálogos de confirmación (`question`). |

---

## 3. Tipografía y Escala Visual

- **Base**: `font-sans antialiased text-gray-900`
- **Títulos de vista (`h1`)**: `text-2xl sm:text-3xl font-black text-gray-900 tracking-tight` (habitualmente en mayúsculas para títulos de módulo, p. ej. `PANEL DE AJUSTES`, o en formato título para módulos documentales).
- **Títulos de modal / sección (`h2`)**: `text-lg font-bold` (en cabecera de modal sobre verde oscuro) o `text-base sm:text-lg font-bold text-gray-900` (en tarjetas).
- **Subtítulos de bloque (`h3`)**: `text-sm font-black text-gray-900 uppercase tracking-wide`.
- **Etiquetas de formulario (`label`)**: `block text-xs font-bold text-gray-700 mb-1` (en login o formularios compactos se añade `uppercase tracking-wider`).
- **Cabeceras de tabla (`th`)**: `text-[11px] font-bold tracking-wider uppercase leading-tight`.
- **Píldoras y badges**: `text-[10px] font-black uppercase` o `text-[11px] font-bold`.
- **Códigos, matrículas, IDs y fechas**: `font-mono` (p. ej. `font-mono font-bold text-xs` para números de plaza, códigos o fechas `dd/mm/yy`).

---

## 4. Arquitectura de Layout (App Shell)

1. **Skip Link accesible**:
   - Enlace oculto (`sr-only focus:not-sr-only`) al inicio del documento que salta a `#main-content`.
2. **Cabecera Sticky (`<header>`)**:
   - Clases: `bg-[#0b5333] text-white shadow-md sticky top-0 z-40 print:hidden`
   - Contenedor interior: `max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8`
   - Fila principal (`h-20 flex items-center justify-between gap-4`):
     - **Izquierda**: Logotipo SVG + Nombre de la organización (`font-bold text-lg md:text-xl tracking-tight`) + subtítulo de la app (`text-xs text-emerald-200 tracking-wider font-medium uppercase`).
     - **Centro**: Navegación principal horizontal (`hidden xl:flex items-center space-x-1 lg:space-x-2`). Cada ítem usa `rounded-lg px-3 py-2 text-sm font-medium`; el activo usa `bg-emerald-800 text-white shadow-inner font-semibold` y los inactivos `text-emerald-100 hover:bg-emerald-800/60 hover:text-white`.
     - **Derecha**: Píldora informativa de usuario (`bg-emerald-900/90 px-3 py-1.5 rounded-lg border border-emerald-700/60`) con nombre, rol (`text-[10px] uppercase font-bold text-emerald-300`), avatar circular (`w-8 h-8 rounded-full bg-emerald-600 border border-emerald-400`) y botón independiente **Salir** (`bg-rose-900/80 hover:bg-rose-800 border border-rose-600/60`).
   - **Barra móvil/tablet (`xl:hidden`)**: Rejilla en `border-t border-emerald-700/60 py-2 gap-1` con botones compactos (`text-xs font-medium text-center truncate`).
3. **Área Principal (`<main>`)**:
   - `flex-1 max-w-[1440px] w-full mx-auto px-3 sm:px-6 lg:px-8 py-6 sm:py-8`
   - Separación vertical estándar entre bloques de una vista: `space-y-4`, `space-y-5` o `space-y-6`.
4. **Pie de Página (`<footer>`)**:
   - `bg-white border-t border-gray-200 py-3.5 px-4 sm:px-6 lg:px-8 text-xs text-gray-500 shadow-sm mt-auto print:hidden`
   - Contenedor `max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2`.
5. **Pantallas de Carga (Splash) y Acceso (Login)**:
   - Fondo completo `min-h-screen flex flex-col items-center justify-center bg-[#0b5333] text-white p-6`.
   - En carga: logo con `animate-pulse`, título institucional y píldora `bg-emerald-900/80 border border-emerald-700/60 px-5 py-3 rounded-xl shadow-lg` con `Loader2 animate-spin`.
   - En login: modal centrado `max-w-md w-full bg-white rounded-2xl shadow-2xl border border-gray-200` con cabecera `#0b5333` y formulario limpio con iconos dentro de los inputs.

---

## 5. Recetas de Componentes Clave

### A. Tarjeta de Cabecera de Módulo + Filtros
Cada pantalla principal arranca con una tarjeta blanca (`bg-white rounded-xl shadow-sm border border-gray-200 p-5 sm:p-6`):
- **Fila superior**: Título `H1` + píldora de conteo opcional a la izquierda; barra de botones de acción a la derecha (filtros secundarios en blanco/borde gris, acciones secundarias en tintes suaves `-50`/`-100`, y CTA principal en `bg-[#008744] hover:bg-[#00743a] text-white font-bold rounded-lg shadow-sm active:scale-95`).
- **Fila inferior (separada por `mt-4 pt-3 border-t border-gray-100`)**:
  - Píldora de contexto activo (ej. periodo/campaña) en `bg-emerald-50 border border-emerald-300 rounded-lg px-3 py-1.5`.
  - Input buscador compacto con icono `Search` a la izquierda y botón limpiar `X` a la derecha.
  - Botones de filtro por estado con contador interno en píldora `rounded-full` (activo en color sólido oscuro, inactivo en `-50` o `bg-gray-100`).
- **Panel de filtros avanzados desplegable**: caja `mt-4 pt-4 border-t border-gray-200 bg-slate-50 p-4 rounded-xl` con rejilla responsiva (`grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-8 gap-2.5`).

### B. Tarjetas KPI y Paneles de Resumen
- Grid: `grid grid-cols-1 sm:grid-cols-3 gap-4`
- Tarjeta: `bg-white rounded-xl p-4 sm:p-5 border border-gray-200 shadow-xs`
  - Cabecera: `text-xs font-bold uppercase tracking-wider text-gray-500` + icono/badge.
  - Valor principal: `text-2xl sm:text-3xl font-black text-gray-900` (o `text-emerald-800` / `text-amber-900`).
  - Pie desglose: `mt-3 pt-2 border-t border-gray-100 flex items-center justify-between text-xs font-semibold`.

### C. Tablas de Datos Densas
- Contenedor: `bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden` -> `<div className="overflow-x-auto">`.
- `<thead>`: fila `bg-[#111827] text-white border-b border-gray-800 text-[11px] font-bold tracking-wider uppercase leading-tight`.
- Columnas ordenables: botón interno `w-full py-1.5 px-2 rounded hover:bg-gray-800/80` con estado activo `bg-gray-800 text-emerald-400 font-black` e iconos `ArrowUp` / `ArrowDown` / `ArrowUpDown`.
- `<tbody>`: `divide-y divide-gray-200 bg-white`.
  - **Marca visual de estado en fila**: `border-l-4 border-l-emerald-600` (activo), `border-l-4 border-l-amber-500` (aviso/temporal), `border-l-4 border-l-rose-500` (vacante/alerta).
  - **Separación por grupos** (cuando se agrupa por propietario/categoría): `border-t-2 border-t-slate-400` al cambiar de grupo.
  - **Botones de acción en fila**: compactos `p-1.5 rounded transition-colors` usando solo icono (`Eye` en verde/gris, `Edit2` en azul, `ArrowLeftRight` en esmeralda, `Trash2` en rosa).
- **Pie de tabla**: `bg-gray-50 px-4 py-3 border-t border-gray-200 flex flex-col sm:flex-row items-center justify-between text-xs text-gray-500 gap-2`, mostrando conteo ("Mostrando X de Y") y leyenda de puntos de color o paginador.

### D. Ventanas Modales y Diálogos del Sistema
1. **Modal de Formulario / Detalle**:
   - Overlay: `fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto overscroll-contain`
   - Ventana: `bg-white rounded-2xl shadow-2xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden border border-gray-200 animate-in fade-in zoom-in-95 duration-150`
   - Cabecera modal: `bg-[#0b5333] text-white px-5 py-4 flex items-center justify-between`
   - Barra de pestañas interna (opcional): `flex border-b border-gray-200 bg-gray-50 px-5 pt-2 gap-2 overflow-x-auto text-xs sm:text-sm font-semibold` (pestaña activa: `border-b-2 border-emerald-700 text-emerald-900 bg-white rounded-t-lg shadow-xs`).
   - Cuerpo con scroll independiente: `flex-1 overflow-y-auto p-5 sm:p-6 space-y-6`.
2. **Diálogo Global de Confirmación / Aviso (`MunicipalModal`)**:
   - Centrado `max-w-md w-full p-6 text-center rounded-2xl shadow-2xl border border-gray-200` sobre `bg-slate-900/60 backdrop-blur-xs z-[999999]`.
   - Icono circular superior `w-14 h-14 rounded-full border-2 flex items-center justify-center mx-auto mb-3`.
   - Etiqueta institucional `px-2.5 py-0.5 bg-slate-100 text-slate-600 text-[11px] font-bold rounded-md tracking-wider uppercase`.
   - Botones en fila `flex gap-3`: secundario `bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl` y confirmación `bg-emerald-700 hover:bg-emerald-800` (o `bg-rose-700` si es destructivo).

### E. Formularios, Inputs y Banners de Feedback
- **Input estándar**: `w-full text-sm px-3.5 py-2.5 border border-gray-300 rounded-lg bg-white text-gray-900 placeholder:text-gray-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 transition-colors`
- **Input deshabilitado**: `disabled:bg-gray-100 disabled:text-gray-400 disabled:opacity-60 disabled:cursor-not-allowed`
- **Bloque destacado dentro de formulario** (ej. paso 1 obligatorio): `p-4 bg-slate-50 border-2 border-emerald-500/30 rounded-xl shadow-xs`
- **Banners de feedback / error inline**: `p-3 sm:p-4 rounded-lg border flex items-center gap-2 text-xs sm:text-sm font-semibold` en `emerald-50`/`amber-50`/`rose-50`.

---

## 6. Radios, Sombras y Transiciones

- **Tarjetas principales y tablas**: `rounded-xl` (o `rounded-2xl` en cabeceras destacadas y modales), `shadow-sm` o `shadow-xs`, `border border-gray-200`.
- **Modales**: `rounded-2xl shadow-2xl border border-gray-200`.
- **Botones e Inputs**: `rounded-lg` (o `rounded-xl` en botones grandes de diálogo/cabecera documental).
- **Badges / Estados**: `rounded-full` para estados y contadores; `rounded` o `rounded-md` para códigos mono y etiquetas cuadradas.
- **Animaciones suaves**: `transition-colors`, `animate-pulse` en puntos de estado "en vivo", `animate-spin` en `Loader2`, `active:scale-95` en botones CTA primarios.

---

## 7. Accesibilidad, Scroll Lock e Impresión

1. **Foco visible obligatorio**:
   - Sobre fondos claros: `focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500`
   - Sobre fondos oscuros (`#0b5333` / `#111827`): `focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300` (o `ring-emerald-400`).
2. **Atributos ARIA**: `role="dialog" aria-modal="true"`, `aria-current="page"` en la pestaña activa, `aria-sort` en cabeceras de tabla ordenables, `aria-expanded` en acordeones/desplegables, `aria-label` en botones de solo icono.
3. **Bloqueo de scroll en modales**: usar contador de referencias (`acquireBodyScrollLock`) + `overscroll-behavior: contain` en overlays y `[role="dialog"]` para evitar scroll encadenado.
4. **Impresión oficial (`@media print`)**: ocultar `header, footer, nav, .print\:hidden`, forzar fondo blanco y tamaño A4 vertical (`12mm 15mm`), evitar cortes dentro de `.border`, `.rounded-xl`, `table` y `tr` (`break-inside: avoid`).
