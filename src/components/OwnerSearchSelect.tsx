import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Owner } from '../types/marisma';
import { Search, ChevronDown, Check, X } from 'lucide-react';

function normalizeSearchText(str: string): string {
  return (str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

interface OwnerSearchSelectProps {
  owners: Owner[];
  value: string;
  campana: string;
  disabled?: boolean;
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  onSelect: (ownerName: string) => void;
  onTabOut?: (shiftKey: boolean) => void;
  placeholder?: string;
}

export const OwnerSearchSelect: React.FC<OwnerSearchSelectProps> = ({
  owners,
  value,
  campana,
  disabled = false,
  isOpen: controlledIsOpen,
  onOpenChange,
  onSelect,
  onTabOut,
  placeholder,
}) => {
  const autofillNonce = useMemo(() => Math.random().toString(36).slice(2, 8), []);
  const [internalIsOpen, setInternalIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedIdx, setHighlightedIdx] = useState(0);

  const pickerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const isOpen = controlledIsOpen !== undefined ? controlledIsOpen : internalIsOpen;
  const setOpen = (next: boolean) => {
    if (controlledIsOpen === undefined) {
      setInternalIsOpen(next);
    }
    onOpenChange?.(next);
  };

  useEffect(() => {
    if (disabled && isOpen) {
      setOpen(false);
    }
  }, [disabled]);

  const filteredOwners = useMemo(() => {
    const terms = normalizeSearchText(searchQuery).trim().split(/\s+/).filter(Boolean);
    if (terms.length === 0) return owners;
    return owners.filter((o) => {
      const haystack = normalizeSearchText(
        `${o.nombreCompleto} ${o.dniCif || ''} ${o.codigoRega || ''} ${o.asociacion || ''}`
      );
      return terms.every((term) => haystack.includes(term));
    });
  }, [owners, searchQuery]);

  const selectedOwnerRecord = useMemo(() => {
    const cleanProp = value.trim().toUpperCase();
    if (!cleanProp) return null;
    return owners.find((o) => o.nombreCompleto.trim().toUpperCase() === cleanProp) || null;
  }, [owners, value]);

  useEffect(() => {
    if (!isOpen) return;
    const focusTimer = setTimeout(() => {
      searchInputRef.current?.focus();
    }, 20);
    const handleClickOutside = (event: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      clearTimeout(focusTimer);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    if (!searchQuery.trim() && selectedOwnerRecord) {
      const idx = filteredOwners.findIndex((o) => o.id === selectedOwnerRecord.id);
      setHighlightedIdx(idx >= 0 ? idx : 0);
    } else {
      setHighlightedIdx(0);
    }
  }, [isOpen, searchQuery]);

  useEffect(() => {
    if (!isOpen || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(
      `[data-owner-idx="${highlightedIdx}"]`
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [highlightedIdx, isOpen, filteredOwners.length]);

  const handleSelectOption = (ownerName: string) => {
    if (!ownerName) return;
    setOpen(false);
    setSearchQuery('');
    onSelect(ownerName);
  };

  return (
    <div ref={pickerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          setOpen(!isOpen);
        }}
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        className={`w-full text-left text-xs sm:text-sm px-3 py-2.5 border rounded-lg bg-white flex items-center justify-between gap-2 transition focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
          disabled
            ? 'border-gray-200 bg-gray-100 text-gray-400 cursor-not-allowed'
            : isOpen
            ? 'border-emerald-500 ring-2 ring-emerald-500/20 cursor-pointer'
            : 'border-gray-300 hover:border-emerald-400 cursor-pointer'
        }`}
      >
        <span className="truncate min-w-0">
          {selectedOwnerRecord ? (
            <span className="text-gray-900 font-semibold">
              {selectedOwnerRecord.nombreCompleto}{' '}
              <span className="font-mono text-gray-500 font-normal">
                ({selectedOwnerRecord.dniCif})
              </span>
              {selectedOwnerRecord.codigoRega ? (
                <span className="text-gray-500 font-normal">
                  {' '}· REGA: {selectedOwnerRecord.codigoRega}
                </span>
              ) : null}
            </span>
          ) : value ? (
            <span className="text-gray-900 font-semibold">{value} (Actual)</span>
          ) : (
            <span className="text-gray-400 font-normal">
              {placeholder || `-- Seleccione un ganadero dado de alta en la campaña (${campana}) --`}
            </span>
          )}
        </span>
        <ChevronDown
          className={`w-4 h-4 text-gray-400 shrink-0 transition-transform ${
            isOpen ? 'rotate-180 text-emerald-600' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {isOpen && !disabled && (
        <div
          role="listbox"
          className="absolute z-40 left-0 right-0 mt-1.5 bg-white border border-emerald-200 rounded-xl shadow-2xl overflow-hidden flex flex-col"
        >
          <div className="p-2.5 bg-emerald-50/70 border-b border-emerald-100">
            <div className="relative flex items-center">
              <Search
                className="w-4 h-4 text-emerald-600 absolute left-3 pointer-events-none"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                id={`fld-${autofillNonce}-owner-search`}
                name={`fld-${autofillNonce}-owner-search`}
                type="text"
                autoComplete="one-time-code"
                aria-autocomplete="list"
                aria-activedescendant={
                  filteredOwners[highlightedIdx]
                    ? `fld-${autofillNonce}-owner-opt-${highlightedIdx}`
                    : undefined
                }
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value.toUpperCase());
                  setHighlightedIdx(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    setOpen(false);
                  } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    if (filteredOwners.length > 0) {
                      setHighlightedIdx((prev) =>
                        prev + 1 < filteredOwners.length ? prev + 1 : 0
                      );
                    }
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    if (filteredOwners.length > 0) {
                      setHighlightedIdx((prev) =>
                        prev > 0 ? prev - 1 : filteredOwners.length - 1
                      );
                    }
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    const targetOwner = filteredOwners[highlightedIdx] || filteredOwners[0];
                    if (targetOwner) {
                      handleSelectOption(targetOwner.nombreCompleto);
                    }
                  } else if (e.key === 'Tab') {
                    setOpen(false);
                    if (onTabOut) {
                      e.preventDefault();
                      onTabOut(e.shiftKey);
                    } else {
                      triggerRef.current?.focus();
                    }
                  }
                }}
                placeholder="Buscar por nombre, apellidos, DNI/CIF o REGA..."
                className="w-full text-xs sm:text-sm pl-9 pr-8 py-2 border border-emerald-300 rounded-lg bg-white text-gray-900 uppercase placeholder:normal-case placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => {
                    setSearchQuery('');
                    setHighlightedIdx(0);
                    searchInputRef.current?.focus();
                  }}
                  className="absolute right-2 p-1 text-gray-400 hover:text-gray-700 rounded cursor-pointer"
                  title="Limpiar búsqueda"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[11px] text-emerald-800/80 px-0.5">
              <span>
                Mostrando {filteredOwners.length} de {owners.length} ganaderos
              </span>
              {filteredOwners.length > 0 && (
                <span className="hidden sm:inline font-medium">
                  ↑ ↓ para navegar · Intro para elegir
                </span>
              )}
            </div>
          </div>

          <div ref={listRef} className="max-h-60 overflow-y-auto divide-y divide-gray-100">
            {filteredOwners.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-gray-500">
                No se encontraron ganaderos con &quot;{searchQuery.trim()}&quot; en la campaña {campana}.
              </div>
            ) : (
              filteredOwners.map((owner, idx) => {
                const isSelected =
                  value.trim().toUpperCase() === owner.nombreCompleto.trim().toUpperCase();
                const isHighlighted = idx === highlightedIdx;
                return (
                  <button
                    key={owner.id}
                    id={`fld-${autofillNonce}-owner-opt-${idx}`}
                    data-owner-idx={idx}
                    type="button"
                    tabIndex={-1}
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setHighlightedIdx(idx)}
                    onClick={() => handleSelectOption(owner.nombreCompleto)}
                    className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 transition cursor-pointer ${
                      isHighlighted
                        ? 'bg-emerald-100 ring-1 ring-inset ring-emerald-400'
                        : isSelected
                        ? 'bg-emerald-50'
                        : 'hover:bg-emerald-50/60'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-bold text-gray-900 truncate">
                        {owner.nombreCompleto}
                      </div>
                      <div className="text-[11px] text-gray-500 truncate">
                        DNI/CIF: <span className="font-mono">{owner.dniCif || 'N/D'}</span>
                        {owner.codigoRega ? ` · REGA: ${owner.codigoRega}` : ''}
                        {owner.asociacion ? ` · ${owner.asociacion}` : ''}
                      </div>
                    </div>
                    {isSelected && <Check className="w-4 h-4 text-emerald-600 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
