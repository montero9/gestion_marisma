import React, { useMemo } from 'react';
import { AnimalType, PigganAnimalRecord } from '../types/marisma';
import { computePigganPdfStats, CountBucket } from '../utils/pigganComparison';
import {
  Users,
  ShieldCheck,
  AlertTriangle,
  Sparkles,
  FileWarning,
  Syringe,
  MapPin,
  Calendar,
  Tag,
} from 'lucide-react';

interface PigganStatsPanelProps {
  especie: AnimalType;
  records: PigganAnimalRecord[];
  explotacionCodigo?: string;
}

const BucketBarList: React.FC<{
  title: string;
  icon: React.ReactNode;
  buckets: CountBucket[];
  barColorClass?: string;
}> = ({ title, icon, buckets, barColorClass = 'bg-[#008744]' }) => (
  <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm">
    <div className="flex items-center gap-2 mb-4">
      {icon}
      <h4 className="text-sm font-bold text-gray-800">{title}</h4>
    </div>
    {buckets.length === 0 ? (
      <p className="text-xs text-gray-400 italic">Sin datos registrados en este campo.</p>
    ) : (
      <div className="space-y-2.5">
        {buckets.map((b) => (
          <div key={b.label}>
            <div className="flex items-center justify-between text-xs mb-1 gap-2">
              <span className="font-semibold text-gray-700 truncate" title={b.label}>
                {b.label}
              </span>
              <span className="font-bold text-gray-900 shrink-0">
                {b.count} <span className="text-gray-400 font-normal">({b.percentage}%)</span>
              </span>
            </div>
            <div className="w-full h-2 bg-gray-100 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full ${barColorClass}`}
                style={{ width: `${Math.min(100, Math.max(3, b.percentage))}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    )}
  </div>
);

export const PigganStatsPanel: React.FC<PigganStatsPanelProps> = ({
  especie,
  records,
  explotacionCodigo,
}) => {
  const stats = useMemo(
    () => computePigganPdfStats(especie, records, explotacionCodigo),
    [especie, records, explotacionCodigo]
  );

  if (records.length === 0) {
    return (
      <div className="bg-white rounded-xl border border-dashed border-gray-300 p-10 text-center text-gray-500">
        No hay datos cargados para {especie}. Sube un PDF de PIGGAN arriba para ver sus estadísticas detalladas.
      </div>
    );
  }

  const pctFem = stats.total > 0 ? Math.round((stats.hembras / stats.total) * 1000) / 10 : 0;
  const pctMach = stats.total > 0 ? Math.round((stats.machos / stats.total) * 1000) / 10 : 0;

  return (
    <div className="space-y-6">
      {/* KPIs principales del PDF */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
          <div className="text-xs font-bold uppercase text-gray-500">Total Animales PDF</div>
          <div className="mt-1 text-2xl font-extrabold text-gray-900">{stats.total}</div>
          <div className="mt-1 text-[11px] text-gray-500">
            {stats.withChipOrCrotal} con ID principal · {stats.withoutPrimaryId} sin ID
          </div>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
          <div className="text-xs font-bold uppercase text-gray-500">Distribución por Sexo</div>
          <div className="mt-1 flex items-baseline gap-3">
            <span className="text-xl font-extrabold text-pink-700">{stats.hembras} H</span>
            <span className="text-sm font-bold text-blue-700">{stats.machos} M</span>
          </div>
          <div className="mt-1 text-[11px] text-gray-500">
            {pctFem}% hembras · {pctMach}% machos
            {stats.sexoSinEspecificar > 0 ? ` · ${stats.sexoSinEspecificar} s/e` : ''}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
          <div className="text-xs font-bold uppercase text-gray-500">Titulares / Propietarios</div>
          <div className="mt-1 text-2xl font-extrabold text-[#008744]">{stats.uniqueOwners}</div>
          <div className="mt-1 text-[11px] text-gray-500">Titulares distintos en el PDF</div>
        </div>

        {especie === 'EQUINO' ? (
          <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
            <div className="text-xs font-bold uppercase text-gray-500">Estado Localización</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-extrabold text-emerald-700">{stats.localizados}</span>
              <span className="text-xs font-semibold text-gray-500">Loc.</span>
              <span className="text-sm font-extrabold text-amber-600">{stats.supuestamenteLocalizados}</span>
              <span className="text-xs font-semibold text-gray-500">Sup.</span>
            </div>
            <div className="mt-1 text-[11px] text-gray-500">
              {stats.withWarnings > 0
                ? `${stats.withWarnings} registros con alertas de lectura`
                : 'Lectura sin alertas'}
            </div>
          </div>
        ) : (
          <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
            <div className="text-xs font-bold uppercase text-gray-500">Lengua Azul (PDF)</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-extrabold text-emerald-700">{stats.vacunadosLenguaAzul}</span>
              <span className="text-xs text-gray-500">vacunados</span>
            </div>
            <div className="mt-1 text-[11px] text-gray-500">
              {stats.sinLenguaAzul} sin fecha de vacuna · {stats.conBajaMarcada} con baja marcada
            </div>
          </div>
        )}
      </div>

      {/* Bloques detallados específicos por especie */}
      {especie === 'EQUINO' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          <BucketBarList
            title="Morfotipos / Razas"
            icon={<Tag className="w-4 h-4 text-[#008744]" />}
            buckets={stats.morfotipos}
          />
          <BucketBarList
            title="Capas"
            icon={<Sparkles className="w-4 h-4 text-amber-600" />}
            buckets={stats.capas}
            barColorClass="bg-amber-500"
          />
          <BucketBarList
            title="Origen y Tramos de Edad"
            icon={<MapPin className="w-4 h-4 text-blue-600" />}
            buckets={stats.origenes}
            barColorClass="bg-blue-600"
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm space-y-4">
            <div className="flex items-center gap-2">
              <Syringe className="w-4 h-4 text-[#008744]" />
              <h4 className="text-sm font-bold text-gray-800">Sanidad y Origen en Explotación</h4>
            </div>
            <div className="space-y-3 text-xs">
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-between">
                <span className="font-semibold text-emerald-900">Vacunados Lengua Azul</span>
                <span className="font-extrabold text-emerald-700 text-sm">
                  {stats.vacunadosLenguaAzul} ({Math.round((stats.vacunadosLenguaAzul / stats.total) * 1000) / 10}%)
                </span>
              </div>
              <div className="p-3 rounded-lg bg-gray-50 border border-gray-200 flex items-center justify-between">
                <span className="font-semibold text-gray-700">Sin constancia de Lengua Azul</span>
                <span className="font-bold text-gray-900 text-sm">{stats.sinLenguaAzul}</span>
              </div>
              <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-between">
                <span className="font-semibold text-blue-900">Nacidos en la explotación</span>
                <span className="font-bold text-blue-800 text-sm">{stats.nacidosEnExplotacion}</span>
              </div>
              <div className="p-3 rounded-lg bg-indigo-50 border border-indigo-200 flex items-center justify-between">
                <span className="font-semibold text-indigo-900">Incorporados de otras explotaciones</span>
                <span className="font-bold text-indigo-800 text-sm">{stats.incorporadosExternos}</span>
              </div>
              {stats.conBajaMarcada > 0 && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 flex items-center justify-between">
                  <span className="font-semibold text-red-900">Con marca en Baja Animal</span>
                  <span className="font-extrabold text-red-700 text-sm">{stats.conBajaMarcada}</span>
                </div>
              )}
            </div>
          </div>

          <BucketBarList
            title="Años de Incorporación a Explotación"
            icon={<Calendar className="w-4 h-4 text-blue-600" />}
            buckets={stats.aniosIncorporacion}
            barColorClass="bg-blue-600"
          />

          <BucketBarList
            title="Distribución por Tramos de Edad"
            icon={<Calendar className="w-4 h-4 text-emerald-600" />}
            buckets={stats.tramosEdad}
          />
        </div>
      )}

      {/* Tramos de edad en equino + Ranking de propietarios */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {especie === 'EQUINO' && (
          <BucketBarList
            title="Distribución por Tramos de Edad"
            icon={<Calendar className="w-4 h-4 text-emerald-600" />}
            buckets={stats.tramosEdad}
          />
        )}

        <div
          className={`bg-white rounded-xl border border-gray-200 p-5 shadow-sm ${
            especie === 'EQUINO' ? 'lg:col-span-2' : 'lg:col-span-3'
          }`}
        >
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#008744]" />
              <h4 className="text-sm font-bold text-gray-800">
                Ranking de Titulares en el PDF PIGGAN ({stats.uniqueOwners})
              </h4>
            </div>
          </div>
          <div className="overflow-x-auto max-h-80 overflow-y-auto border border-gray-100 rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-gray-50 sticky top-0 text-gray-600 uppercase text-[11px]">
                <tr>
                  <th className="py-2 px-3 border-b">#</th>
                  <th className="py-2 px-3 border-b">DNI / CIF</th>
                  <th className="py-2 px-3 border-b">Titular en PDF</th>
                  <th className="py-2 px-3 border-b text-right">Animales</th>
                  <th className="py-2 px-3 border-b text-right">% Censo PDF</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {stats.topPropietarios.map((owner, idx) => (
                  <tr key={`${owner.dniCif}_${idx}`} className="hover:bg-gray-50">
                    <td className="py-2 px-3 text-gray-400 font-semibold">{idx + 1}</td>
                    <td className="py-2 px-3 font-mono font-semibold text-gray-800">
                      {owner.dniCif || <span className="text-amber-600">Sin DNI</span>}
                    </td>
                    <td className="py-2 px-3 font-medium text-gray-800">{owner.nombre}</td>
                    <td className="py-2 px-3 text-right font-bold text-[#008744]">{owner.count}</td>
                    <td className="py-2 px-3 text-right text-gray-500">{owner.percentage}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Alertas de lectura detectadas por la IA */}
      {stats.withWarnings > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
          <FileWarning className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="text-xs text-amber-900">
            <p className="font-bold">
              Se detectaron {stats.withWarnings} registros con advertencias de lectura (ej. sin microchip/crotal o datos incompletos en el PDF).
            </p>
            <p className="mt-0.5 text-amber-800">
              Puedes revisarlos en la pestaña «Listado completo PIGGAN» filtrando o buscando las alertas.
            </p>
          </div>
        </div>
      )}

      {stats.withWarnings === 0 && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 flex items-center gap-2 text-xs text-emerald-800 font-medium">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>Todos los registros del PDF tienen identificador y datos principales extraídos sin incidencias.</span>
        </div>
      )}

      {especie === 'EQUINO' && stats.supuestamenteLocalizados > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 flex items-center gap-2 text-xs text-amber-900">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            Nota SIGGAN: <strong>{stats.supuestamenteLocalizados}</strong> equinos figuran en estado{' '}
            <strong>SUPUESTAMENTE LOCALIZADO</strong> en el documento oficial.
          </span>
        </div>
      )}
    </div>
  );
};
