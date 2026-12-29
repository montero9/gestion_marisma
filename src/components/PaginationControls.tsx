import React from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';

interface PaginationControlsProps {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  showAll?: boolean;
  onToggleShowAll?: () => void;
  showAllLabel?: string;
  paginateLabel?: string;
}

export const PaginationControls: React.FC<PaginationControlsProps> = ({
  currentPage,
  totalPages,
  onPageChange,
  showAll = false,
  onToggleShowAll,
  showAllLabel = 'Ver todo',
  paginateLabel = 'Paginar',
}) => {
  const safeTotal = Math.max(1, totalPages);
  const safePage = Math.min(Math.max(1, currentPage), safeTotal);
  const atStart = safePage <= 1;
  const atEnd = safePage >= safeTotal;

  const iconBtnClass =
    'p-1.5 border border-gray-300 rounded-lg text-gray-700 bg-white hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed transition inline-flex items-center justify-center cursor-pointer';
  const navBtnClass =
    'px-3 py-1.5 border border-gray-300 rounded-lg text-xs font-bold text-gray-700 bg-white hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed transition inline-flex items-center gap-1 cursor-pointer';

  return (
    <div className="flex flex-wrap items-center justify-center gap-1.5">
      {!showAll && (
        <>
          <button
            type="button"
            onClick={() => onPageChange(1)}
            disabled={atStart}
            title="Primera página"
            aria-label="Primera página"
            className={iconBtnClass}
          >
            <ChevronsLeft className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onPageChange(Math.max(1, safePage - 1))}
            disabled={atStart}
            className={navBtnClass}
          >
            <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Anterior</span>
          </button>

          <span className="px-2 font-semibold text-gray-600 whitespace-nowrap tabular-nums">
            Página {safePage} de {safeTotal}
          </span>

          <button
            type="button"
            onClick={() => onPageChange(Math.min(safeTotal, safePage + 1))}
            disabled={atEnd}
            className={navBtnClass}
          >
            <span>Siguiente</span>
            <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onPageChange(safeTotal)}
            disabled={atEnd}
            title="Última página"
            aria-label="Última página"
            className={iconBtnClass}
          >
            <ChevronsRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </>
      )}

      {onToggleShowAll && (
        <button
          type="button"
          onClick={onToggleShowAll}
          className={`px-3 py-1.5 border rounded-lg text-xs font-bold transition cursor-pointer ${
            showAll
              ? 'border-emerald-600 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
              : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
          }`}
        >
          {showAll ? paginateLabel : showAllLabel}
        </button>
      )}
    </div>
  );
};
