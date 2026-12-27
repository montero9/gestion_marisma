import React from 'react';
import { EntradaPersona, EntradaRemesa, Owner } from '../../types/marisma';
import {
  formatFaenaXlsx,
  formatPlazasXlsx,
  formatChipsXlsx,
} from '../../utils/entradaFormatting';

interface EntradaPreviewTableProps {
  formData: EntradaRemesa;
  activeDays: Array<{ fecha: string; diaSemana: string }>;
  cleanedPersonasForPreview: EntradaPersona[];
  owners: Owner[];
}

export const EntradaPreviewTable: React.FC<EntradaPreviewTableProps> = ({
  formData,
  activeDays,
  cleanedPersonasForPreview,
  owners,
}) => {
  return (
    <div className="border-2 border-gray-800 rounded-xl overflow-hidden shadow-xs bg-white">
      {/* Cabecera del Documento */}
      <div className="pt-2.5 pb-1 text-center bg-white">
        <span className="font-bold underline text-xs sm:text-sm text-gray-900 tracking-wide uppercase">
          AYUNTAMIENTO DE HINOJOS
        </span>
      </div>
      <div className="bg-[#FF8000] px-3 py-1.5 text-center border-y border-gray-800 mx-4 mb-2">
        <span className="font-bold text-xs sm:text-sm text-gray-900 tracking-wide uppercase">
          {formData.tituloOficial || 'PERMISOS DE ENTRADA DE GANADEROS A LA MARISMA DE HINOJOS'}
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs text-center border-collapse">
          <thead className="bg-[#FF8000] text-gray-900 font-bold border-y-2 border-gray-800 text-[11px]">
            <tr>
              <th className="p-2 border-r-2 border-gray-800 underline">DIA ENTRADA</th>
              <th className="p-2 border-r-2 border-gray-800 underline">DNI</th>
              <th className="p-2 border-r-2 border-gray-800 underline">NOMBRE Y APELLIDOS</th>
              <th className="p-2 border-r-2 border-gray-800 underline">FAENA</th>
              <th className="p-2 border-r-2 border-gray-800 underline">PLAZA/S</th>
              <th className="p-2 border-r-2 border-gray-800 underline">MICROCHIP/CROTAL</th>
              <th className="p-2 border-r-2 border-gray-800 underline">FINCA</th>
              <th className="p-2 underline">OBSERVACIONES</th>
            </tr>
          </thead>
          <tbody>
            {(() => {
              const dayGroups =
                activeDays.length > 0
                  ? activeDays.map((d) => ({
                      key: d.fecha,
                      diaLabel: d.diaSemana,
                      personas: cleanedPersonasForPreview.filter((p) => p.fecha === d.fecha),
                    }))
                  : [{ key: 'ALL', diaLabel: '', personas: cleanedPersonasForPreview }];

              const rows: React.ReactNode[] = [];
              dayGroups.forEach((group, gIdx) => {
                const totalSlots = Math.max(7, group.personas.length);
                for (let i = 0; i < totalSlots; i++) {
                  const p = group.personas[i];
                  const isDayDivider = gIdx > 0 && i === 0;
                  const ownerDni = p?.ownerId
                    ? owners.find((o) => o.id === p.ownerId)?.dniCif || ''
                    : '';
                  const dniStr = p ? (p.dni || ownerDni).toUpperCase() : '';
                  const nombreStr = p ? (p.nombreApellidos || '').toUpperCase() : '';
                  const faenaStr = p ? formatFaenaXlsx(p) : '';
                  const plazasStr = p ? formatPlazasXlsx(p) : '';
                  const chipsStr = p ? formatChipsXlsx(p) : '';
                  const rawMat = p ? (p.matriculas || '').trim().toUpperCase() : '';
                  const matFormatted = rawMat
                    ? rawMat.startsWith('MATRICULA')
                      ? rawMat
                      : `MATRICULAS: ${rawMat}`
                    : '';
                  const obsStr =
                    p && p.esTitular
                      ? [matFormatted, (p.observacionesRaw || '').trim().toUpperCase()]
                          .filter(Boolean)
                          .join(' · ')
                      : '';

                  rows.push(
                    <tr
                      key={`${group.key}-${i}`}
                      className={`hover:bg-gray-50/80 ${isDayDivider ? 'border-t-2 border-gray-500' : 'border-t border-gray-200'}`}
                    >
                      <td className="p-2 border-r-2 border-gray-800">{group.diaLabel}</td>
                      <td className="p-2 border-r-2 border-gray-800 font-mono text-[11px]">{dniStr}</td>
                      <td className="p-2 border-r-2 border-gray-800 font-medium">{nombreStr}</td>
                      <td className="p-2 border-r-2 border-gray-800 font-medium whitespace-pre-line align-middle">{faenaStr}</td>
                      <td className="p-2 border-r-2 border-gray-800 font-mono text-[11px] whitespace-pre-line align-middle">{plazasStr}</td>
                      <td className="p-2 border-r-2 border-gray-800 font-mono text-[11px] whitespace-pre-line align-middle">{chipsStr}</td>
                      <td className="p-2 border-r-2 border-gray-800">MARISMA DE HINOJOS</td>
                      <td className="p-2 text-center font-bold text-[11px] text-gray-800">{obsStr}</td>
                    </tr>
                  );
                }
              });
              return rows;
            })()}
          </tbody>
        </table>
      </div>
    </div>
  );
};
