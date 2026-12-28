import React, { useState, useEffect, useMemo } from 'react';
import { AuditLog } from '../types/marisma';
import { ApiService } from '../services/apiService';
import {
  ShieldCheck,
  Search,
  RefreshCw,
  Calendar,
  User,
  Filter,
  FileDown,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Clock,
  ChevronDown,
  ChevronUp,
  FileText,
} from 'lucide-react';

export const AuditLogsView: React.FC = () => {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [filterCategory, setFilterCategory] = useState<string>('TODAS');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);

  const ITEMS_PER_PAGE = 10;

  const loadLogs = async () => {
    setIsLoading(true);
    try {
      const res: any = await ApiService.getAuditLogs({ limit: 30 });
      const rawLogs = Array.isArray(res) ? res : res?.logs || [];
      setLogs(rawLogs);
    } catch (err) {
      console.error('Error al cargar logs de auditoría:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadLogs();
  }, []);

  // Formato de acción legible en español con colores semánticos
  const getActionBadge = (accion: string) => {
    const act = (accion || '').toUpperCase();
    if (act.includes('ENVIO_PERMISOS') || act.includes('ENVIADO')) {
      return {
        label: 'Envío a Doñana',
        bg: 'bg-emerald-100 text-emerald-800 border-emerald-300',
        pdfStyle: 'background: #d1fae5; color: #065f46; border: 1px solid #6ee7b7;',
      };
    }
    if (act.includes('ALTA') || act.includes('CREAR') || act.includes('IMPORTAR_PIGGAN')) {
      return {
        label: act.includes('IMPORTAR_PIGGAN') ? 'Importación PIGGAN' : 'Alta / Creación',
        bg: 'bg-teal-100 text-teal-800 border-teal-300',
        pdfStyle: 'background: #ccfbf1; color: #115e59; border: 1px solid #5eead4;',
      };
    }
    if (act === 'CAMBIO_PROPIETARIO') {
      return {
        label: 'Cambio Propietario',
        bg: 'bg-indigo-100 text-indigo-800 border-indigo-300',
        pdfStyle: 'background: #e0e7ff; color: #3730a3; border: 1px solid #a5b4fc;',
      };
    }
    if (act === 'EDICION_MOVIMIENTO') {
      return {
        label: 'Edición Movimiento',
        bg: 'bg-amber-100 text-amber-800 border-amber-300',
        pdfStyle: 'background: #fef3c7; color: #92400e; border: 1px solid #fcd34d;',
      };
    }
    if (act === 'ELIMINACION_MOVIMIENTO') {
      return {
        label: 'Eliminación Movimiento',
        bg: 'bg-rose-100 text-rose-800 border-rose-300',
        pdfStyle: 'background: #ffe4e6; color: #9f1239; border: 1px solid #fda4af;',
      };
    }
    if (act.includes('BAJA') || act.includes('ELIMINAR')) {
      return {
        label: 'Eliminación',
        bg: 'bg-rose-100 text-rose-800 border-rose-300',
        pdfStyle: 'background: #ffe4e6; color: #9f1239; border: 1px solid #fda4af;',
      };
    }
    if (act.includes('LOGIN_FALLIDO')) {
      return {
        label: 'Acceso Denegado',
        bg: 'bg-rose-100 text-rose-900 border-rose-400',
        pdfStyle: 'background: #ffe4e6; color: #881337; border: 1px solid #fb7185;',
      };
    }
    if (act.includes('MODIFICACION') || act.includes('MODIFICAR') || act.includes('EDITAR') || act.includes('CONFIGURAR_IA')) {
      return {
        label: act.includes('CONFIGURAR_IA') ? 'Configuración IA' : 'Modificación',
        bg: 'bg-blue-100 text-blue-800 border-blue-300',
        pdfStyle: 'background: #dbeafe; color: #1e40af; border: 1px solid #93c5fd;',
      };
    }
    if (act.includes('INICIO_SESION') || act.includes('CAMBIO_USUARIO')) {
      return {
        label: 'Acceso al Sistema',
        bg: 'bg-indigo-100 text-indigo-800 border-indigo-300',
        pdfStyle: 'background: #e0e7ff; color: #3730a3; border: 1px solid #a5b4fc;',
      };
    }
    if (act.includes('CIERRE_SESION')) {
      return {
        label: 'Cierre de Sesión',
        bg: 'bg-gray-100 text-gray-700 border-gray-300',
        pdfStyle: 'background: #f3f4f6; color: #374151; border: 1px solid #d1d5db;',
      };
    }
    if (act.includes('MOVIMIENTO') || act.includes('PERMUTA')) {
      return {
        label: 'Movimiento Ganado',
        bg: 'bg-amber-100 text-amber-800 border-amber-300',
        pdfStyle: 'background: #fef3c7; color: #92400e; border: 1px solid #fcd34d;',
      };
    }
    if (act.includes('BACKUP') || act.includes('COPIA')) {
      return {
        label: 'Copia / Respaldo',
        bg: 'bg-purple-100 text-purple-800 border-purple-300',
        pdfStyle: 'background: #f3e8ff; color: #6b21a8; border: 1px solid #d8b4fe;',
      };
    }
    if (act === 'PRUEBA_SMTP') {
      return {
        label: 'Prueba SMTP',
        bg: 'bg-cyan-100 text-cyan-800 border-cyan-300',
        pdfStyle: 'background: #cffafe; color: #155e75; border: 1px solid #67e8f9;',
      };
    }
    if (act === 'PRUEBA_IA_PIGGAN') {
      return {
        label: 'Prueba IA PIGGAN',
        bg: 'bg-cyan-100 text-cyan-800 border-cyan-300',
        pdfStyle: 'background: #cffafe; color: #155e75; border: 1px solid #67e8f9;',
      };
    }
    if (act === 'DESCARGA_ODS_ENTRADA') {
      return {
        label: 'Descarga XLSX',
        bg: 'bg-cyan-100 text-cyan-800 border-cyan-300',
        pdfStyle: 'background: #cffafe; color: #155e75; border: 1px solid #67e8f9;',
      };
    }
    if (act.includes('ODS')) {
      return {
        label: 'Descarga ODS',
        bg: 'bg-cyan-100 text-cyan-800 border-cyan-300',
        pdfStyle: 'background: #cffafe; color: #155e75; border: 1px solid #67e8f9;',
      };
    }
    return {
      label: act.replace(/_/g, ' '),
      bg: 'bg-gray-100 text-gray-800 border-gray-200',
      pdfStyle: 'background: #f3f4f6; color: #374151; border: 1px solid #d1d5db;',
    };
  };

  // Formato amigable de fecha y hora
  const formatDateTime = (isoDate: string) => {
    try {
      const d = new Date(isoDate);
      if (isNaN(d.getTime())) return isoDate;
      return d.toLocaleString('es-ES', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      return isoDate;
    }
  };

  // Obtener nombre amigable y entendible del elemento afectado (SIN IDs técnicos como owner-1795...)
  const getFriendlyElement = (log: AuditLog): { principal: string; secundario?: string } => {
    let details: Record<string, any> = {};
    try {
      if (log.detallesJson) details = JSON.parse(log.detallesJson);
    } catch {}

    const ent = (log.entidad || '').toUpperCase();
    const act = (log.accion || '').toUpperCase();

    if (ent.includes('GANADERO') || ent.includes('OWNER') || act.includes('GANADERO')) {
      return {
        principal: 'Ganadero',
        secundario: details.nombre || details.titular || 'Ficha municipal de ganadero',
      };
    }

    if (ent.includes('ENTRADA') || act.includes('ENTRADA') || act.includes('DONANA')) {
      return {
        principal: 'Permiso de Entrada',
        secundario: details.titulo || 'Solicitud de acceso a Doñana',
      };
    }

    if (ent.includes('ANIMAL') || act.includes('ANIMAL')) {
      const plaza = details.plaza || (log.entidadId && !log.entidadId.includes('-') ? log.entidadId : null);
      return {
        principal: plaza ? `Animal (Plaza ${plaza})` : 'Animal Censado',
        secundario: details.titular ? `Ganadero: ${details.titular}` : details.nombre || undefined,
      };
    }

    if (ent.includes('USUARIO') || act.includes('USUARIO') || act.includes('LOGIN') || act.includes('SESION')) {
      return {
        principal: 'Usuario del Sistema',
        secundario: details.username ? `@${details.username}` : details.aUsuario ? `@${details.aUsuario}` : undefined,
      };
    }

    if (ent.includes('SISTEMA') || act.includes('BACKUP') || act.includes('COPIA')) {
      return {
        principal: 'Copia de Seguridad',
        secundario: details.fechaCopia ? `Fecha copia: ${details.fechaCopia}` : 'Base de datos municipal',
      };
    }

    if (ent.includes('CAMPANA') || act.includes('CAMPANA')) {
      return {
        principal: 'Campaña Anual',
        secundario: details.nombre ? `Campaña ${details.nombre}` : undefined,
      };
    }

    return {
      principal: log.entidad ? log.entidad.charAt(0).toUpperCase() + log.entidad.slice(1).toLowerCase() : 'Registro',
    };
  };

  // Parsear y resumir detalles en texto entendible para usuarios sin conocimientos
  const parseDetailsSummary = (log: AuditLog): { summary: string; full: Record<string, any> | null } => {
    if (!log.detallesJson) return { summary: 'Operación registrada correctamente', full: null };
    try {
      const obj = JSON.parse(log.detallesJson);
      const parts: string[] = [];

      if (obj.titulo) parts.push(`"${obj.titulo}"`);
      if (obj.nombre) parts.push(`Nombre: ${obj.nombre}`);
      if (obj.titular) parts.push(`Ganadero: ${obj.titular}`);
      if (obj.plaza) parts.push(`Plaza: ${obj.plaza}`);
      if (obj.crotal) parts.push(`Crotal: ${obj.crotal}`);
      if (obj.destinatarios) {
        const dest = Array.isArray(obj.destinatarios) ? obj.destinatarios.join(', ') : obj.destinatarios;
        parts.push(`Enviado a: ${dest}`);
      }
      if (obj.motivo) parts.push(`Motivo: ${obj.motivo}`);
      if (obj.username) parts.push(`Usuario: @${obj.username}`);
      if (obj.aUsuario) parts.push(`Cambio a: @${obj.aUsuario}`);

      const summary = parts.length > 0 ? parts.join(' · ') : 'Información registrada en el evento';
      return { summary, full: obj };
    } catch {
      return { summary: 'Detalles registrados', full: null };
    }
  };

  // Filtrado de eventos
  const filteredLogs = useMemo(() => {
    return logs.filter((log) => {
      // Filtro por categoría
      if (filterCategory !== 'TODAS') {
        const ent = (log.entidad || '').toUpperCase();
        const acc = (log.accion || '').toUpperCase();
        if (filterCategory === 'ENTRADAS' && !ent.includes('ENTRADA') && !acc.includes('ENTRADA') && !acc.includes('DONANA')) return false;
        if (filterCategory === 'CENSO' && !ent.includes('ANIMAL') && !acc.includes('ALTA') && !acc.includes('BAJA') && !acc.includes('MOVIMIENTO')) return false;
        if (filterCategory === 'GANADEROS' && !ent.includes('GANADERO') && !ent.includes('OWNER')) return false;
        if (filterCategory === 'SEGURIDAD' && !acc.includes('LOGIN') && !acc.includes('SESION') && !ent.includes('USUARIO')) return false;
        if (filterCategory === 'COPIAS' && !acc.includes('BACKUP') && !acc.includes('COPIA')) return false;
      }

      // Buscador general
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase().trim();
        const matchesUser = (log.usuarioNombre || '').toLowerCase().includes(q);
        const matchesAccion = (log.accion || '').toLowerCase().includes(q);
        const matchesEntidad = (log.entidad || '').toLowerCase().includes(q);
        const matchesDetalles = (log.detallesJson || '').toLowerCase().includes(q);

        if (!matchesUser && !matchesAccion && !matchesEntidad && !matchesDetalles) {
          return false;
        }
      }
      return true;
    });
  }, [logs, filterCategory, searchTerm]);

  // Paginación
  const [showAll, setShowAll] = useState<boolean>(false);
  const totalPages = Math.ceil(filteredLogs.length / ITEMS_PER_PAGE) || 1;
  const currentLogs = useMemo(() => {
    if (showAll) return filteredLogs;
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return filteredLogs.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredLogs, currentPage, showAll]);

  useEffect(() => {
    setCurrentPage(1);
  }, [filterCategory, searchTerm]);

  // Generar y descargar informe de auditoría en formato PDF oficial mediante DOM seguro (sin document.write)
  const handleExportPdf = () => {
    const existingIframe = document.getElementById('audit-pdf-print-iframe');
    if (existingIframe) {
      existingIframe.remove();
    }

    const iframe = document.createElement('iframe');
    iframe.id = 'audit-pdf-print-iframe';
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.visibility = 'hidden';
    document.body.appendChild(iframe);

    const printWindow = iframe.contentWindow;
    const printDoc = printWindow?.document;
    if (!printWindow || !printDoc) {
      iframe.remove();
      return;
    }

    printDoc.documentElement.lang = 'es';
    printDoc.title = 'Informe Oficial de Auditoría - Marisma de Hinojos';

    const styleEl = printDoc.createElement('style');
    styleEl.textContent = `
      @page { size: A4 landscape; margin: 15mm; }
      body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #111827; margin: 0; padding: 20px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      span { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #047857; padding-bottom: 12px; margin-bottom: 15px; }
      .title-area h1 { margin: 0; font-size: 18px; color: #047857; text-transform: uppercase; }
      .title-area p { margin: 3px 0 0; font-size: 12px; color: #4b5563; }
      .meta-area { text-align: right; font-size: 11px; color: #6b7280; }
      table { width: 100%; border-collapse: collapse; margin-top: 10px; }
      th { background: #f3f4f6; color: #374151; text-align: left; padding: 8px 10px; font-size: 11px; font-weight: bold; text-transform: uppercase; border-bottom: 2px solid #d1d5db; }
      td { padding: 8px 10px; border-bottom: 1px solid #e5e7eb; font-size: 11px; }
      .footer { margin-top: 25px; padding-top: 10px; border-top: 1px solid #e5e7eb; font-size: 10px; color: #9ca3af; display: flex; justify-content: space-between; }
    `;
    printDoc.head.replaceChildren(styleEl);

    const header = printDoc.createElement('div');
    header.className = 'header';
    const titleArea = printDoc.createElement('div');
    titleArea.className = 'title-area';
    const h1 = printDoc.createElement('h1');
    h1.textContent = 'Ayuntamiento de Hinojos · Control Ganadero';
    const subtitle = printDoc.createElement('p');
    subtitle.textContent = 'Informe Oficial de Registro de Actividad y Auditoría · Marisma de Hinojos (Doñana)';
    titleArea.append(h1, subtitle);

    const metaArea = printDoc.createElement('div');
    metaArea.className = 'meta-area';
    const metaDate = printDoc.createElement('div');
    const metaDateStrong = printDoc.createElement('strong');
    metaDateStrong.textContent = 'Fecha de emisión: ';
    metaDate.append(metaDateStrong, printDoc.createTextNode(`${new Date().toLocaleDateString('es-ES')} ${new Date().toLocaleTimeString('es-ES')}`));
    const metaCount = printDoc.createElement('div');
    const metaCountStrong = printDoc.createElement('strong');
    metaCountStrong.textContent = 'Total eventos registrados: ';
    metaCount.append(metaCountStrong, printDoc.createTextNode(String(filteredLogs.length)));
    metaArea.append(metaDate, metaCount);
    header.append(titleArea, metaArea);

    const table = printDoc.createElement('table');
    const thead = printDoc.createElement('thead');
    const headRow = printDoc.createElement('tr');
    const columns: Array<{ label: string; width?: string }> = [
      { label: 'Fecha y Hora', width: '140px' },
      { label: 'Responsable', width: '120px' },
      { label: 'Acción', width: '130px' },
      { label: 'Elemento', width: '180px' },
      { label: 'Descripción y Detalles' },
    ];
    for (const col of columns) {
      const th = printDoc.createElement('th');
      th.textContent = col.label;
      if (col.width) th.style.width = col.width;
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);

    const tbody = printDoc.createElement('tbody');
    for (const log of filteredLogs) {
      const badge = getActionBadge(log.accion);
      const elem = getFriendlyElement(log);
      const { summary } = parseDetailsSummary(log);

      const tr = printDoc.createElement('tr');

      const tdFecha = printDoc.createElement('td');
      tdFecha.style.whiteSpace = 'nowrap';
      tdFecha.style.fontFamily = 'monospace';
      tdFecha.textContent = formatDateTime(log.fecha);

      const tdUser = printDoc.createElement('td');
      tdUser.style.fontWeight = 'bold';
      tdUser.textContent = log.usuarioNombre || 'Sistema';

      const tdAccion = printDoc.createElement('td');
      const badgeSpan = printDoc.createElement('span');
      badgeSpan.style.cssText = `display: inline-block; padding: 2px 8px; border-radius: 9999px; font-size: 10px; font-weight: bold; ${badge.pdfStyle}`;
      badgeSpan.textContent = badge.label;
      tdAccion.appendChild(badgeSpan);

      const tdElem = printDoc.createElement('td');
      const elemMain = printDoc.createElement('div');
      elemMain.style.fontWeight = 'bold';
      elemMain.style.color = '#111827';
      elemMain.textContent = elem.principal;
      tdElem.appendChild(elemMain);
      if (elem.secundario) {
        const elemSub = printDoc.createElement('div');
        elemSub.style.color = '#6b7280';
        elemSub.style.fontSize = '10px';
        elemSub.textContent = elem.secundario;
        tdElem.appendChild(elemSub);
      }

      const tdDesc = printDoc.createElement('td');
      tdDesc.style.color = '#374151';
      tdDesc.textContent = summary;

      tr.append(tdFecha, tdUser, tdAccion, tdElem, tdDesc);
      tbody.appendChild(tr);
    }
    table.append(thead, tbody);

    const footer = printDoc.createElement('div');
    footer.className = 'footer';
    const footLeft = printDoc.createElement('div');
    footLeft.textContent = 'Documento emitido por el Sistema de Gestión Municipal de la Marisma de Hinojos.';
    const footRight = printDoc.createElement('div');
    footRight.textContent = 'Página 1 de 1';
    footer.append(footLeft, footRight);

    printDoc.body.replaceChildren(header, table, footer);

    printWindow.onafterprint = () => {
      iframe.remove();
    };

    setTimeout(() => {
      printWindow.focus();
      printWindow.print();
    }, 250);
  };

  return (
    <div className="space-y-5">
      {/* Encabezado */}
      <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="p-3 bg-emerald-50 text-emerald-800 rounded-xl border border-emerald-200 shrink-0">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-gray-900">
                Registro de Actividad y Auditoría
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start md:self-auto">
            <button
              onClick={handleExportPdf}
              disabled={filteredLogs.length === 0}
              className="flex items-center gap-1.5 px-3.5 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-xl transition shadow-2xs disabled:opacity-50 cursor-pointer"
              title="Descargar informe oficial en PDF"
            >
              <FileDown className="w-3.5 h-3.5 text-white" />
              <span>Exportar Informe PDF</span>
            </button>

            <button
              onClick={loadLogs}
              disabled={isLoading}
              className="flex items-center gap-1.5 px-3.5 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold rounded-xl transition disabled:opacity-50 cursor-pointer"
              title="Actualizar registro de eventos"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Actualizar</span>
            </button>
          </div>
        </div>

        {/* Filtros y Buscador */}
        <div className="mt-5 pt-4 border-t border-gray-100 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          {/* Categorías */}
          <div className="flex flex-wrap items-center gap-1 bg-gray-100 p-1 rounded-lg">
            {[
              { id: 'TODAS', label: `Todos (${logs.length})` },
              { id: 'ENTRADAS', label: 'Entradas Doñana' },
              { id: 'CENSO', label: 'Censo y Ganado' },
              { id: 'GANADEROS', label: 'Ganaderos' },
              { id: 'SEGURIDAD', label: 'Seguridad y Usuarios' },
              { id: 'COPIAS', label: 'Copias de Seguridad' },
            ].map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setFilterCategory(cat.id)}
                className={`px-2.5 py-1.5 rounded-md text-xs font-bold transition cursor-pointer ${
                  filterCategory === cat.id
                    ? 'bg-white text-emerald-900 shadow-xs'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          {/* Buscador */}
          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" aria-hidden="true" />
            <input
              type="text"
              aria-label="Buscar eventos de auditoría por usuario, acción o detalles"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar por usuario, acción o detalles…"
              className="w-full text-xs pl-9 pr-3 py-2 bg-gray-50 border border-gray-300 rounded-lg focus-visible:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:border-emerald-500 transition-colors"
            />
          </div>
        </div>
      </div>

      {/* Tabla de Auditoría */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
        {isLoading ? (
          <div className="p-12 text-center text-gray-500 flex flex-col items-center justify-center gap-3">
            <RefreshCw className="w-8 h-8 animate-spin text-emerald-700" />
            <p className="text-sm font-semibold">Cargando eventos de auditoría...</p>
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="p-12 text-center text-gray-500 space-y-2">
            <ShieldCheck className="w-10 h-10 text-gray-300 mx-auto" />
            <p className="text-sm font-bold text-gray-700">No se encontraron eventos registrados</p>
            <p className="text-xs text-gray-400">Prueba a cambiar los filtros o el término de búsqueda</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200 text-gray-600 font-bold uppercase tracking-wider text-[11px]">
                  <th className="py-3 px-4 whitespace-nowrap">Fecha y Hora</th>
                  <th className="py-3 px-3 whitespace-nowrap">Responsable</th>
                  <th className="py-3 px-3 whitespace-nowrap">Acción</th>
                  <th className="py-3 px-3 whitespace-nowrap">Elemento</th>
                  <th className="py-3 px-4">Descripción de la Operación</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {currentLogs.map((log) => {
                  const badge = getActionBadge(log.accion);
                  const isExpanded = expandedLogId === log.id;
                  const elem = getFriendlyElement(log);
                  const { summary, full } = parseDetailsSummary(log);

                  return (
                    <React.Fragment key={log.id}>
                      <tr
                        className={`hover:bg-gray-50/80 transition ${
                          isExpanded ? 'bg-emerald-50/20' : ''
                        }`}
                      >
                        {/* Fecha */}
                        <td className="py-3 px-4 whitespace-nowrap font-mono text-gray-700 font-medium">
                          {formatDateTime(log.fecha)}
                        </td>

                        {/* Usuario */}
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-gray-900">{log.usuarioNombre || 'Sistema'}</span>
                            {log.usuarioRol && (
                              <span className="text-[10px] px-1.5 py-0.2 rounded bg-gray-100 text-gray-600 font-semibold uppercase">
                                {log.usuarioRol === 'ADMINISTRADOR' ? 'Admin' : 'Consulta'}
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Acción */}
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold border ${badge.bg}`}
                          >
                            {badge.label}
                          </span>
                        </td>

                        {/* Elemento amigable (SIN IDs TÉCNICOS) */}
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span className="font-bold text-gray-800 block">{elem.principal}</span>
                          {elem.secundario && (
                            <span className="text-[11px] text-gray-500 font-normal truncate max-w-[200px] block">
                              {elem.secundario}
                            </span>
                          )}
                        </td>

                        {/* Descripción clara y amigable */}
                        <td className="py-3 px-4 text-gray-700">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate max-w-lg block font-medium" title={summary}>
                              {summary}
                            </span>
                            {full && Object.keys(full).length > 0 && (
                              <button
                                type="button"
                                onClick={() => setExpandedLogId(isExpanded ? null : log.id)}
                                className="text-emerald-700 hover:text-emerald-900 text-[11px] font-bold shrink-0 flex items-center gap-0.5 cursor-pointer bg-emerald-50 hover:bg-emerald-100 px-2 py-1 rounded transition"
                              >
                                {isExpanded ? (
                                  <>
                                    <span>Cerrar</span>
                                    <ChevronUp className="w-3 h-3" />
                                  </>
                                ) : (
                                  <>
                                    <span>Ver detalles</span>
                                    <ChevronDown className="w-3 h-3" />
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>

                      {/* Fila expandible con el desglose en lenguaje natural (NO JSON CRUDO) */}
                      {isExpanded && full && (
                        <tr className="bg-slate-50/80 border-y border-emerald-200">
                          <td colSpan={5} className="p-4">
                            <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-2xs space-y-3">
                              <div className="flex items-center justify-between border-b border-gray-100 pb-2">
                                <span className="text-xs font-bold text-emerald-950 flex items-center gap-1.5">
                                  <FileText className="w-3.5 h-3.5 text-emerald-700" />
                                  Detalles completos de la operación:
                                </span>
                                <span className="text-[11px] text-gray-400 font-mono">
                                  {log.ip ? `Conexión desde IP: ${log.ip}` : ''}
                                </span>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 text-xs">
                                {full.titulo && (
                                  <div className="p-2 bg-gray-50 rounded-lg border border-gray-100">
                                    <span className="text-[11px] text-gray-500 font-bold block uppercase">Título de la Solicitud</span>
                                    <span className="font-bold text-gray-900 mt-0.5 block">{full.titulo}</span>
                                  </div>
                                )}

                                {full.destinatarios && (
                                  <div className="p-2 bg-gray-50 rounded-lg border border-gray-100 col-span-1 sm:col-span-2">
                                    <span className="text-[11px] text-gray-500 font-bold block uppercase">Destinatarios Enviados</span>
                                    <span className="font-mono text-emerald-800 font-semibold mt-0.5 block break-all">
                                      {Array.isArray(full.destinatarios) ? full.destinatarios.join(', ') : full.destinatarios}
                                    </span>
                                  </div>
                                )}

                                {full.bcc && (
                                  <div className="p-2 bg-gray-50 rounded-lg border border-gray-100 col-span-1 sm:col-span-2">
                                    <span className="text-[11px] text-gray-500 font-bold block uppercase">Copia Oculta (BCC)</span>
                                    <span className="font-mono text-gray-700 text-xs mt-0.5 block break-all">
                                      {Array.isArray(full.bcc) ? full.bcc.join(', ') : full.bcc}
                                    </span>
                                  </div>
                                )}

                                {full.nombre && (
                                  <div className="p-2 bg-gray-50 rounded-lg border border-gray-100">
                                    <span className="text-[11px] text-gray-500 font-bold block uppercase">Nombre Completo</span>
                                    <span className="font-bold text-gray-900 mt-0.5 block">{full.nombre}</span>
                                  </div>
                                )}

                                {full.titular && (
                                  <div className="p-2 bg-gray-50 rounded-lg border border-gray-100">
                                    <span className="text-[11px] text-gray-500 font-bold block uppercase">Ganadero Titular</span>
                                    <span className="font-bold text-gray-900 mt-0.5 block">{full.titular}</span>
                                  </div>
                                )}

                                {full.dni && (
                                  <div className="p-2 bg-gray-50 rounded-lg border border-gray-100">
                                    <span className="text-[11px] text-gray-500 font-bold block uppercase">DNI / CIF</span>
                                    <span className="font-mono font-bold text-gray-900 mt-0.5 block">{full.dni}</span>
                                  </div>
                                )}

                                {full.plaza && (
                                  <div className="p-2 bg-gray-50 rounded-lg border border-gray-100">
                                    <span className="text-[11px] text-gray-500 font-bold block uppercase">Número de Plaza</span>
                                    <span className="font-bold text-emerald-800 mt-0.5 block">{full.plaza}</span>
                                  </div>
                                )}

                                {full.crotal && (
                                  <div className="p-2 bg-gray-50 rounded-lg border border-gray-100">
                                    <span className="text-[11px] text-gray-500 font-bold block uppercase">Crotal / Microchip</span>
                                    <span className="font-mono font-bold text-gray-800 mt-0.5 block">{full.crotal}</span>
                                  </div>
                                )}

                                {full.tipo && (
                                  <div className="p-2 bg-gray-50 rounded-lg border border-gray-100">
                                    <span className="text-[11px] text-gray-500 font-bold block uppercase">Tipo / Especie</span>
                                    <span className="font-semibold text-gray-800 mt-0.5 block">{full.tipo}</span>
                                  </div>
                                )}

                                {full.motivo && (
                                  <div className="p-2 bg-gray-50 rounded-lg border border-gray-100">
                                    <span className="text-[11px] text-gray-500 font-bold block uppercase">Motivo</span>
                                    <span className="font-medium text-gray-800 mt-0.5 block">{full.motivo}</span>
                                  </div>
                                )}

                                {full.totalPersonas !== undefined && (
                                  <div className="p-2 bg-gray-50 rounded-lg border border-gray-100">
                                    <span className="text-[11px] text-gray-500 font-bold block uppercase">Personas Autorizadas</span>
                                    <span className="font-bold text-gray-800 mt-0.5 block">{full.totalPersonas} personas</span>
                                  </div>
                                )}

                                {full.username && (
                                  <div className="p-2 bg-gray-50 rounded-lg border border-gray-100">
                                    <span className="text-[11px] text-gray-500 font-bold block uppercase">Usuario Municipal</span>
                                    <span className="font-mono font-bold text-gray-900 mt-0.5 block">@{full.username}</span>
                                  </div>
                                )}

                                {full.rol && (
                                  <div className="p-2 bg-gray-50 rounded-lg border border-gray-100">
                                    <span className="text-[11px] text-gray-500 font-bold block uppercase">Rol Asignado</span>
                                    <span className="font-bold text-gray-800 mt-0.5 block">{full.rol}</span>
                                  </div>
                                )}

                                {full.aUsuario && (
                                  <div className="p-2 bg-gray-50 rounded-lg border border-gray-100">
                                    <span className="text-[11px] text-gray-500 font-bold block uppercase">Cambio de Sesión</span>
                                    <span className="font-mono font-bold text-emerald-800 mt-0.5 block">Acceso como @{full.aUsuario}</span>
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Paginador */}
        {!isLoading && filteredLogs.length > ITEMS_PER_PAGE && (
          <div className="px-4 py-3 bg-gray-50 border-t border-gray-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
            <span className="text-gray-500 font-medium">
              {showAll ? (
                <>
                  Mostrando todos los <span className="font-bold text-gray-800">{filteredLogs.length}</span> eventos
                </>
              ) : (
                <>
                  Mostrando <span className="font-bold text-gray-800">{(currentPage - 1) * ITEMS_PER_PAGE + 1}</span> a{' '}
                  <span className="font-bold text-gray-800">{Math.min(currentPage * ITEMS_PER_PAGE, filteredLogs.length)}</span> de{' '}
                  <span className="font-bold text-gray-800">{filteredLogs.length}</span> eventos
                </>
              )}
            </span>

            <div className="flex items-center gap-1.5">
              {!showAll && (
                <>
                  <button
                    type="button"
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={currentPage === 1}
                    className="px-3 py-1.5 border border-gray-300 rounded-lg text-xs font-bold text-gray-700 bg-white hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center gap-1 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>Anterior</span>
                  </button>
                  <span className="px-2 font-semibold text-gray-600">
                    Página {currentPage} de {totalPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    disabled={currentPage === totalPages}
                    className="px-3 py-1.5 border border-gray-300 rounded-lg text-xs font-bold text-gray-700 bg-white hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center gap-1 cursor-pointer"
                  >
                    <span>Siguiente</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setShowAll((prev) => !prev)}
                className={`px-3 py-1.5 border rounded-lg text-xs font-bold transition cursor-pointer ${
                  showAll
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                    : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
                }`}
              >
                {showAll ? 'Paginar' : 'Ver todos'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
