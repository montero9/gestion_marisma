import React, { useMemo, useState } from 'react';
import {
  PigganDiffCategory,
  PigganDiffSummary,
} from '../types/marisma';
import { downloadPigganExcel } from '../utils/pigganComparison';
import {
  PlusCircle,
  MinusCircle,
  UserCheck,
  Edit3,
  CheckCircle2,
  Download,
  Search,
  ArrowRight,
  GitCompare,
} from 'lucide-react';

interface PigganDiffPanelProps {
  diff: PigganDiffSummary;
  compact?: boolean;
}

const CATEGORY_META: Record<
  PigganDiffCategory,
  { label: string; badgeClass: string; rowClass: string }
> = {
  ALTA: {
    label: 'Alta (Nuevo)',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    rowClass: 'bg-emerald-50/30 hover:bg-emerald-50/70',
  },
  BAJA: {
    label: 'Baja (Ya no aparece)',
    badgeClass: 'bg-rose-100 text-rose-800 border-rose-300',
    rowClass: 'bg-rose-50/30 hover:bg-rose-50/70',
  },
  CAMBIO_TITULAR: {
    label: 'Cambio de titular',
    badgeClass: 'bg-amber-100 text-amber-950 border-amber-300',
    rowClass: 'bg-amber-50/40 hover:bg-amber-50/80',
  },
  OTRO_CAMBIO: {
    label: 'Modificado',
    badgeClass: 'bg-sky-100 text-sky-900 border-sky-300',
    rowClass: 'bg-sky-50/30 hover:bg-sky-50/70',
  },
};

export const PigganDiffPanel: React.FC<PigganDiffPanelProps> = ({ diff, compact = false }) => {
  const [filter, setFilter] = useState<'TODOS' | PigganDiffCategory>('TODOS');
  const [search, setSearch] = useState('');

  const totalChanged =
    diff.counts.altas +
    diff.counts.bajas +
    diff.counts.cambiosTitular +
    diff.counts.otrosCambios;

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return diff.items.filter((it) => {
      if (filter !== 'TODOS' && it.category !== filter) return false;
      if (!q) return true;
      return (
        (it.identificadorPrincipal || '').toLowerCase().includes(q) ||
        (it.identificadorSecundario || '').toLowerCase().includes(q) ||
        (it.nombre || '').toLowerCase().includes(q) ||
        (it.propietarioNombre || '').toLowerCase().includes(q) ||
        (it.propietarioDniCif || '').toLowerCase().includes(q) ||
        it.changes.some(
          (c) =>
            c.label.toLowerCase().includes(q) ||
            c.before.toLowerCase().includes(q) ||
            c.after.toLowerCase().includes(q)
        )
      );
    });
  }, [diff.items, filter, search]);

  const handleExportCsv = () => {
    const headers = [
      'Tipo cambio',
      'ID Principal (Chip/Crotal)',
      'ID Secundario',
      ...(diff.especie === 'EQUINO' ? ['Nombre'] : []),
      'Sexo',
      'F. Nacimiento',
      'DNI/CIF Titular',
      'Titular',
      'Campos modificados (antes -> ahora)',
    ];
    const rows = filteredItems.map((it) => [
      CATEGORY_META[it.category].label,
      it.identificadorPrincipal,
      it.identificadorSecundario || '',
      ...(diff.especie === 'EQUINO' ? [it.nombre || ''] : []),
      it.sexo || '',
      it.fechaNacimiento || '',
      it.propietarioDniCif || '',
      it.propietarioNombre || '',
      it.changes.map((c) => `${c.label}: ${c.before} -> ${c.after}`).join(' | '),
    ]);
    void downloadPigganExcel(
      `cambios_piggan_${diff.especie.toLowerCase()}_${new Date().toISOString().slice(0, 10)}.xlsx`,
      headers,
      rows,
      `Cambios ${diff.especie}`
    );
  };

  if (diff.esPrimeraCarga) {
    return (
      <div className="bg-white rounded-xl border border-gray-200 p-4 text-xs text-gray-700 flex items-center gap-2.5">
        <GitCompare className="w-5 h-5 text-sky-600 shrink-0" />
        <div>
          <p className="font-bold text-gray-900">Primera carga de {diff.especie}</p>
          <p className="text-gray-600">
            No había un PDF anterior guardado con el que comparar. Los <strong>{diff.totalNuevo}</strong> registros se guardarán como referencia inicial.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3 shadow-xs">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div className="space-y-0.5 min-w-0">
          <h4 className="text-xs sm:text-sm font-extrabold text-gray-900 flex items-center gap-1.5">
            <GitCompare className="w-4 h-4 text-[#008744] shrink-0" />
            <span>Cambios respecto al último PDF subido</span>
          </h4>
          <p className="text-[11px] text-gray-500 flex flex-wrap items-center gap-1">
            <span className="font-semibold text-gray-700 truncate max-w-[260px]">
              {diff.archivoAnterior || 'PDF anterior'}
              {diff.fechaDocumentoAnterior ? ` (${diff.fechaDocumentoAnterior})` : ''}
            </span>
            <ArrowRight className="w-3 h-3 text-gray-400 shrink-0" />
            <span className="font-semibold text-gray-700 truncate max-w-[260px]">
              {diff.archivoNuevo || 'Nuevo PDF'}
              {diff.fechaDocumentoNuevo ? ` (${diff.fechaDocumentoNuevo})` : ''}
            </span>
            <span className="text-gray-400">
              · ({diff.totalAnterior} → {diff.totalNuevo} registros)
            </span>
          </p>
        </div>

        {diff.items.length > 0 && (
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-800 hover:bg-emerald-100 text-xs font-bold transition shrink-0 cursor-pointer self-start sm:self-center"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exportar cambios (Excel)</span>
          </button>
        )}
      </div>

      {/* KPI Filter Pills */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        <button
          type="button"
          onClick={() => setFilter('TODOS')}
          className={`p-2 rounded-lg border text-left transition cursor-pointer ${
            filter === 'TODOS'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-gray-50 text-gray-800 border-gray-200 hover:bg-gray-100'
          }`}
        >
          <div className={`text-[10px] font-bold uppercase ${filter === 'TODOS' ? 'text-slate-300' : 'text-gray-500'}`}>
            Cambios totales
          </div>
          <div className="text-lg font-extrabold leading-tight mt-0.5">{totalChanged}</div>
        </button>

        <button
          type="button"
          onClick={() => setFilter('ALTA')}
          className={`p-2 rounded-lg border text-left transition cursor-pointer ${
            filter === 'ALTA'
              ? 'bg-emerald-700 text-white border-emerald-700'
              : 'bg-emerald-50 text-emerald-900 border-emerald-200 hover:bg-emerald-100'
          }`}
        >
          <div className="text-[10px] font-bold uppercase flex items-center gap-1">
            <PlusCircle className="w-3 h-3" /> Altas
          </div>
          <div className="text-lg font-extrabold leading-tight mt-0.5">+{diff.counts.altas}</div>
        </button>

        <button
          type="button"
          onClick={() => setFilter('BAJA')}
          className={`p-2 rounded-lg border text-left transition cursor-pointer ${
            filter === 'BAJA'
              ? 'bg-rose-700 text-white border-rose-700'
              : 'bg-rose-50 text-rose-900 border-rose-200 hover:bg-rose-100'
          }`}
        >
          <div className="text-[10px] font-bold uppercase flex items-center gap-1">
            <MinusCircle className="w-3 h-3" /> Bajas
          </div>
          <div className="text-lg font-extrabold leading-tight mt-0.5">-{diff.counts.bajas}</div>
        </button>

        <button
          type="button"
          onClick={() => setFilter('CAMBIO_TITULAR')}
          className={`p-2 rounded-lg border text-left transition cursor-pointer ${
            filter === 'CAMBIO_TITULAR'
              ? 'bg-amber-600 text-white border-amber-600'
              : 'bg-amber-50 text-amber-950 border-amber-200 hover:bg-amber-100'
          }`}
        >
          <div className="text-[10px] font-bold uppercase flex items-center gap-1">
            <UserCheck className="w-3 h-3" /> Titular
          </div>
          <div className="text-lg font-extrabold leading-tight mt-0.5">{diff.counts.cambiosTitular}</div>
        </button>

        <button
          type="button"
          onClick={() => setFilter('OTRO_CAMBIO')}
          className={`p-2 rounded-lg border text-left transition cursor-pointer ${
            filter === 'OTRO_CAMBIO'
              ? 'bg-sky-700 text-white border-sky-700'
              : 'bg-sky-50 text-sky-900 border-sky-200 hover:bg-sky-100'
          }`}
        >
          <div className="text-[10px] font-bold uppercase flex items-center gap-1">
            <Edit3 className="w-3 h-3" /> Otros campos
          </div>
          <div className="text-lg font-extrabold leading-tight mt-0.5">{diff.counts.otrosCambios}</div>
        </button>

        <div className="p-2 rounded-lg border bg-gray-50 border-gray-200 text-gray-700">
          <div className="text-[10px] font-bold uppercase text-gray-500 flex items-center gap-1">
            <CheckCircle2 className="w-3 h-3 text-gray-400" /> Sin cambios
          </div>
          <div className="text-lg font-extrabold leading-tight mt-0.5 text-gray-700">
            {diff.counts.sinCambios}
          </div>
        </div>
      </div>

      {/* Zero changes message */}
      {totalChanged === 0 ? (
        <div className="py-4 px-3 rounded-lg bg-emerald-50/70 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-center gap-2 font-semibold">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>No se detectan diferencias: todos los animales y campos coinciden con el último PDF subido.</span>
        </div>
      ) : (
        <>
          {/* Search */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filtrar por chip/crotal, titular, DNI o campo..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#008744] outline-none"
              />
            </div>
            <span className="text-[11px] text-gray-500 font-semibold">
              Mostrando {filteredItems.length} de {diff.items.length} registros con cambios
            </span>
          </div>

          {diff.truncated && (
            <div className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5">
              Se muestran los primeros {diff.items.length} cambios guardados; los contadores superiores reflejan el total real.
            </div>
          )}

          {/* Diff Table */}
          <div
            className={`rounded-lg border border-gray-200 overflow-x-auto ${
              compact ? 'max-h-64' : 'max-h-[55vh]'
            } overflow-y-auto`}
          >
            <table className="w-full text-left border-collapse text-[11px]">
              <thead className="bg-gray-100 sticky top-0 text-gray-600 uppercase text-[10px] z-10">
                <tr>
                  <th className="py-1.5 px-2.5 whitespace-nowrap">Cambio</th>
                  <th className="py-1.5 px-2.5 whitespace-nowrap">
                    {diff.especie === 'BOVINO' ? 'Crotal' : 'Chip / ID Sec.'}
                  </th>
                  {diff.especie === 'EQUINO' && (
                    <th className="py-1.5 px-2.5 whitespace-nowrap">Nombre</th>
                  )}
                  <th className="py-1.5 px-2.5 whitespace-nowrap">Titular</th>
                  <th className="py-1.5 px-2.5">Detalle (Antes → Ahora)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredItems.length === 0 ? (
                  <tr>
                    <td
                      colSpan={diff.especie === 'EQUINO' ? 5 : 4}
                      className="py-6 text-center text-gray-400"
                    >
                      No hay cambios que coincidan con el filtro actual.
                    </td>
                  </tr>
                ) : (
                  filteredItems.map((it, idx) => {
                    const meta = CATEGORY_META[it.category];
                    return (
                      <tr key={`${it.category}-${it.identificadorPrincipal}-${idx}`} className={meta.rowClass}>
                        <td className="py-2 px-2.5 align-top whitespace-nowrap">
                          <span className={`inline-block px-2 py-0.5 rounded-full border text-[10px] font-bold ${meta.badgeClass}`}>
                            {meta.label}
                          </span>
                        </td>
                        <td className="py-2 px-2.5 align-top font-mono font-semibold text-gray-900 whitespace-nowrap">
                          <div>{it.identificadorPrincipal || '—'}</div>
                          {diff.especie === 'EQUINO' && it.identificadorSecundario && (
                            <div className="text-[10px] font-normal text-gray-500">
                              {it.identificadorSecundario}
                            </div>
                          )}
                        </td>
                        {diff.especie === 'EQUINO' && (
                          <td className="py-2 px-2.5 align-top font-medium text-gray-800 whitespace-nowrap">
                            {it.nombre || '—'}
                          </td>
                        )}
                        <td className="py-2 px-2.5 align-top">
                          <div className="font-semibold text-gray-800">{it.propietarioNombre || '—'}</div>
                          {it.propietarioDniCif && (
                            <div className="text-[10px] font-mono text-gray-500">{it.propietarioDniCif}</div>
                          )}
                        </td>
                        <td className="py-2 px-2.5 align-top">
                          {it.category === 'ALTA' ? (
                            <span className="text-emerald-800 font-medium">
                              Nuevo registro en PDF
                              {it.fechaNacimiento ? ` · FN ${it.fechaNacimiento}` : ''}
                              {it.sexo ? ` · ${it.sexo}` : ''}
                            </span>
                          ) : it.category === 'BAJA' ? (
                            <span className="text-rose-800 font-medium">
                              Dejó de aparecer en el nuevo PDF
                              {it.fechaNacimiento ? ` · FN ${it.fechaNacimiento}` : ''}
                              {it.sexo ? ` · ${it.sexo}` : ''}
                            </span>
                          ) : (
                            <div className="flex flex-wrap gap-1.5">
                              {it.changes.map((c, cIdx) => (
                                <span
                                  key={`${c.field}-${cIdx}`}
                                  className="inline-flex flex-wrap items-center gap-1 px-2 py-0.5 rounded bg-white border border-gray-200 text-[10px]"
                                >
                                  <strong className="text-gray-700">{c.label}:</strong>
                                  <span className="text-rose-700 line-through">{c.before}</span>
                                  <ArrowRight className="w-2.5 h-2.5 text-gray-400 shrink-0" />
                                  <span className="text-emerald-800 font-bold">{c.after}</span>
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};
