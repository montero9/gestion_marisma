import React, { useEffect, useMemo, useState } from 'react';
import { Animal, AnimalType, Owner, PigganAnimalRecord, PigganImportMeta } from '../types/marisma';
import { normalizeDni, normalizeIdentifier, normalizeName } from '../utils/pigganComparison';
import { findMatchingOwnerForPiggan, normalizePigganCapa } from '../utils/pigganAutofill';
import { Search, X, FileSpreadsheet, AlertTriangle, CheckCircle2, History, Loader2 } from 'lucide-react';

interface PigganSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  tipo: AnimalType;
  campana: string;
  meta: Pick<PigganImportMeta, 'especie' | 'archivoNombre' | 'fechaImportacion' | 'fechaDocumento' | 'totalRegistros'> | null;
  records: PigganAnimalRecord[];
  isLoading: boolean;
  loadError?: string;
  existingAnimals: Animal[];
  campaignOwners: Owner[];
  allOwners: Owner[];
  initialSearch?: string;
  onSelectRecord: (record: PigganAnimalRecord) => void;
}

const PAGE_SIZE = 50;

export const PigganSearchModal: React.FC<PigganSearchModalProps> = ({
  isOpen,
  onClose,
  tipo,
  campana,
  meta,
  records,
  isLoading,
  loadError,
  existingAnimals,
  campaignOwners,
  allOwners,
  initialSearch = '',
  onSelectRecord,
}) => {
  const [search, setSearch] = useState('');
  const [onlyWithoutPlaza, setOnlyWithoutPlaza] = useState(true);
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (!isOpen) return;
    setSearch((initialSearch || '').trim());
    setPage(1);
    setOnlyWithoutPlaza(true);
  }, [isOpen, initialSearch]);

  useEffect(() => {
    setPage(1);
  }, [search, onlyWithoutPlaza]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, onClose]);

  const currentCampaignByChip = useMemo(() => {
    const map = new Map<string, Animal>();
    for (const a of existingAnimals) {
      if (a.esPlazaVacante || a.campana !== campana) continue;
      const chip = normalizeIdentifier(a.identificacion1);
      if (chip) map.set(chip, a);
    }
    return map;
  }, [existingAnimals, campana]);

  const historicalByChip = useMemo(() => {
    const map = new Map<string, Animal>();
    for (const a of existingAnimals) {
      if (a.esPlazaVacante || a.campana === campana) continue;
      const chip = normalizeIdentifier(a.identificacion1);
      if (chip && !map.has(chip)) map.set(chip, a);
    }
    return map;
  }, [existingAnimals, campana]);

  const otherCampaignOwners = useMemo(
    () => allOwners.filter((o) => o.campana && o.campana !== campana),
    [allOwners, campana]
  );

  // Cachear resultado de búsqueda de titular por combinación DNI|Nombre para evitar recalcular en cada render
  const ownerStatusMap = useMemo(() => {
    const map = new Map<string, { inCampaign: Owner | null; historical: Owner | null }>();
    for (const r of records) {
      const key = `${normalizeDni(r.propietarioDniCif)}|${normalizeName(r.propietarioNombre)}`;
      if (map.has(key)) continue;
      const inCampaign = findMatchingOwnerForPiggan(r, campaignOwners);
      const historical = inCampaign ? null : findMatchingOwnerForPiggan(r, otherCampaignOwners);
      map.set(key, { inCampaign, historical });
    }
    return map;
  }, [records, campaignOwners, otherCampaignOwners]);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qNormId = normalizeIdentifier(search);
    const qNormDni = normalizeDni(search);

    return records.filter((r) => {
      const normId1 = normalizeIdentifier(r.identificadorPrincipal);
      const existingInCurrent = normId1 ? currentCampaignByChip.get(normId1) : undefined;
      if (onlyWithoutPlaza && existingInCurrent) return false;

      if (!q) return true;
      return (
        (qNormId && normId1.includes(qNormId)) ||
        (qNormId && normalizeIdentifier(r.identificadorSecundario).includes(qNormId)) ||
        (r.nombre || '').toLowerCase().includes(q) ||
        (r.propietarioNombre || '').toLowerCase().includes(q) ||
        (qNormDni && normalizeDni(r.propietarioDniCif).includes(qNormDni))
      );
    });
  }, [records, search, onlyWithoutPlaza, currentCampaignByChip]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedRecords = filteredRecords.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-5 bg-black/55 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-gray-200 max-w-4xl w-full max-h-[86vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="bg-sky-900 text-white px-5 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileSpreadsheet className="w-5 h-5 text-sky-200 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold truncate">
                Importar datos desde PIGGAN ({tipo === 'BOVINO' ? 'Bovino' : 'Equino'})
              </h3>
              <p className="text-[11px] text-sky-200 truncate">
                {meta
                  ? `${meta.archivoNombre} · ${records.length} registros${
                      meta.fechaDocumento ? ` · Doc. ${meta.fechaDocumento}` : ''
                    }`
                  : `Sin PDF de ${tipo === 'BOVINO' ? 'bovino' : 'equino'} cargado`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-sky-200 hover:text-white hover:bg-sky-800 transition cursor-pointer shrink-0"
            title="Cerrar buscador PIGGAN"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search & Filters */}
        <div className="px-4 sm:px-5 py-3 bg-slate-50 border-b border-gray-200 flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                tipo === 'BOVINO'
                  ? 'Buscar por crotal, nombre o DNI/CIF del titular...'
                  : 'Buscar por microchip, UELN, nombre o DNI/CIF del titular...'
              }
              className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm bg-white border border-gray-300 rounded-lg focus:ring-2 focus:ring-sky-500 focus:border-sky-500 outline-none"
            />
          </div>

          <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-white border border-gray-300 text-xs font-semibold text-gray-700 cursor-pointer hover:bg-gray-50 shrink-0">
            <input
              type="checkbox"
              checked={onlyWithoutPlaza}
              onChange={(e) => setOnlyWithoutPlaza(e.target.checked)}
              className="rounded text-sky-700 focus:ring-sky-500"
            />
            <span>Solo sin plaza en {campana}</span>
          </label>
        </div>

        {/* Info strip */}
        <div className="px-4 sm:px-5 py-1.5 bg-sky-50/70 border-b border-sky-100 text-[11px] text-sky-900 flex flex-wrap items-center justify-between gap-2">
          <span>
            Solo se autorrellenan los campos básicos del animal. Si ya existe en una campaña anterior, se cargarán los datos de esa campaña.
          </span>
          {!isLoading && !loadError && (
            <span className="font-bold shrink-0">
              {filteredRecords.length} de {records.length}
            </span>
          )}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto">
          {isLoading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2.5 text-gray-500">
              <Loader2 className="w-6 h-6 animate-spin text-sky-700" />
              <span className="text-xs font-semibold">Cargando listado PIGGAN...</span>
            </div>
          ) : loadError ? (
            <div className="p-8 text-center text-rose-700 space-y-2">
              <AlertTriangle className="w-7 h-7 mx-auto text-rose-500" />
              <p className="text-sm font-bold">No se pudo cargar el listado de PIGGAN</p>
              <p className="text-xs text-rose-600">{loadError}</p>
            </div>
          ) : records.length === 0 ? (
            <div className="p-10 text-center text-gray-500 space-y-1">
              <FileSpreadsheet className="w-8 h-8 mx-auto text-gray-300" />
              <p className="text-sm font-bold text-gray-700">
                No hay registros de PIGGAN para {tipo === 'BOVINO' ? 'Bovino' : 'Equino'}
              </p>
              <p className="text-xs">Sube primero el documento PDF desde la pestaña PIGGAN.</p>
            </div>
          ) : paginatedRecords.length === 0 ? (
            <div className="p-10 text-center text-gray-500 space-y-1">
              <p className="text-sm font-bold text-gray-700">Sin coincidencias</p>
              <p className="text-xs">
                {onlyWithoutPlaza
                  ? 'Prueba a cambiar la búsqueda o desmarcar "Solo sin plaza" para ver animales ya registrados.'
                  : 'Prueba con otro crotal, nombre, titular o DNI/CIF.'}
              </p>
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-gray-50 sticky top-0 z-10 text-gray-600 uppercase text-[10px] border-b border-gray-200">
                <tr>
                  <th className="py-2 px-3">
                    {tipo === 'BOVINO' ? 'Crotal' : 'Microchip / UELN'}
                  </th>
                  {tipo === 'EQUINO' && <th className="py-2 px-3">Nombre</th>}
                  <th className="py-2 px-3">Datos</th>
                  <th className="py-2 px-3">Titular en PIGGAN</th>
                  <th className="py-2 px-3">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {paginatedRecords.map((r) => {
                  const normId1 = normalizeIdentifier(r.identificadorPrincipal);
                  const existingInCurrent = normId1 ? currentCampaignByChip.get(normId1) : undefined;
                  const existingHistorical = !existingInCurrent && normId1 ? historicalByChip.get(normId1) : undefined;
                  const ownerKey = `${normalizeDni(r.propietarioDniCif)}|${normalizeName(r.propietarioNombre)}`;
                  const ownerStatus = ownerStatusMap.get(ownerKey);
                  const normalizedCapa = tipo === 'EQUINO' ? normalizePigganCapa(r.capa) : '';
                  const isDisabled = Boolean(existingInCurrent);

                  return (
                    <tr
                      key={r.id}
                      onClick={() => {
                        if (!isDisabled) onSelectRecord(r);
                      }}
                      className={`transition ${
                        isDisabled
                          ? 'bg-gray-50/70 text-gray-400 cursor-not-allowed'
                          : 'hover:bg-sky-50/80 cursor-pointer'
                      }`}
                    >
                      <td className="py-2.5 px-3 align-top">
                        <div className={`font-mono font-bold ${isDisabled ? 'text-gray-500' : 'text-gray-900'}`}>
                          {r.identificadorPrincipal || '—'}
                        </div>
                        {tipo === 'EQUINO' && r.identificadorSecundario && (
                          <div className="font-mono text-[10px] text-gray-500">
                            {r.identificadorSecundario}
                          </div>
                        )}
                      </td>

                      {tipo === 'EQUINO' && (
                        <td className="py-2.5 px-3 align-top font-bold uppercase text-gray-800">
                          {r.nombre || '—'}
                        </td>
                      )}

                      <td className="py-2.5 px-3 align-top whitespace-nowrap">
                        <div className="text-gray-800 font-medium">
                          {r.sexo === 'H' ? 'Hembra' : r.sexo === 'M' ? 'Macho' : 'Sexo N/D'}
                          {r.fechaNacimiento ? ` · ${r.fechaNacimiento}` : ''}
                        </div>
                        {tipo === 'EQUINO' && normalizedCapa && (
                          <div className="text-[10px] text-gray-500 uppercase">{normalizedCapa}</div>
                        )}
                      </td>

                      <td className="py-2.5 px-3 align-top">
                        <div className="font-semibold text-gray-800 truncate max-w-[230px]">
                          {r.propietarioNombre || '—'}
                        </div>
                        <div className="font-mono text-[10px] text-gray-500">
                          {r.propietarioDniCif || 'Sin DNI/CIF'}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 align-top">
                        <div className="flex flex-col gap-1 items-start">
                          {existingInCurrent ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200 whitespace-nowrap">
                              Ya en {existingInCurrent.plazaNumero}
                            </span>
                          ) : existingHistorical ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 whitespace-nowrap">
                              <History className="w-3 h-3" />
                              Histórico {existingHistorical.campana}
                            </span>
                          ) : ownerStatus?.inCampaign ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 text-sky-800 border border-sky-200 whitespace-nowrap">
                              <CheckCircle2 className="w-3 h-3" />
                              Listo para cargar
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 whitespace-nowrap">
                              <AlertTriangle className="w-3 h-3" />
                              {ownerStatus?.historical
                                ? `Titular en ${ownerStatus.historical.campana}`
                                : 'Titular sin alta'}
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer / Pagination */}
        <div className="px-4 sm:px-5 py-2.5 bg-gray-50 border-t border-gray-200 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600">
          <div className="flex items-center gap-2">
            {filteredRecords.length > PAGE_SIZE && (
              <>
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded border border-gray-300 bg-white hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed font-semibold cursor-pointer"
                >
                  Anterior
                </button>
                <span className="font-bold text-gray-800">
                  Página {safePage} de {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-2.5 py-1 rounded border border-gray-300 bg-white hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed font-semibold cursor-pointer"
                >
                  Siguiente
                </button>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-gray-700 hover:bg-gray-200 transition cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
