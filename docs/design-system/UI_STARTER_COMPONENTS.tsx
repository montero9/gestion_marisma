import React, { useEffect } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Info,
  HelpCircle,
  X,
  LogOut,
  Search,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
} from 'lucide-react';

/* ============================================================================
   1. UTILIDAD DE BLOQUEO DE SCROLL PARA MODALES (Referencia contada)
   ============================================================================ */
let lockCount = 0;
let initialOverflow: string | null = null;

export function acquireBodyScrollLock(): () => void {
  if (typeof document === 'undefined') return () => {};
  if (lockCount === 0) {
    initialOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  lockCount += 1;

  let released = false;
  return () => {
    if (released) return;
    released = true;
    lockCount = Math.max(0, lockCount - 1);
    if (lockCount === 0) {
      document.body.style.overflow = initialOverflow ?? '';
      initialOverflow = null;
    }
  };
}

/* ============================================================================
   2. APP SHELL (Header Sticky #0b5333 + Canvas #f0f4f2 + Footer)
   ============================================================================ */
export interface NavItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
}

interface AppShellProps {
  brandTitle: string;
  brandSubtitle: string;
  logo?: React.ReactNode;
  navItems: NavItem[];
  activeNavId: string;
  onSelectNav: (id: string) => void;
  userName: string;
  userRole: string;
  userInitials: string;
  onLogout: () => void;
  footerLeft?: string;
  footerRight?: string;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  brandTitle,
  brandSubtitle,
  logo,
  navItems,
  activeNavId,
  onSelectNav,
  userName,
  userRole,
  userInitials,
  onLogout,
  footerLeft,
  footerRight,
  children,
}) => {
  return (
    <div className="min-h-screen flex flex-col bg-[#f0f4f2] text-gray-900 font-sans antialiased">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:px-4 focus:py-2 focus:bg-emerald-900 focus:text-white focus:rounded-lg focus:shadow-lg focus:font-bold focus:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-300"
      >
        Saltar al contenido principal
      </a>

      <header className="bg-[#0b5333] text-white shadow-md sticky top-0 z-40 print:hidden">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-20 gap-4">
            <button
              type="button"
              onClick={() => navItems[0] && onSelectNav(navItems[0].id)}
              className="flex items-center gap-3 cursor-pointer select-none text-left rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
            >
              {logo}
              <div>
                <span className="font-bold text-lg md:text-xl tracking-tight text-white whitespace-nowrap block">
                  {brandTitle}
                </span>
                <p className="text-xs text-emerald-200 tracking-wider font-medium uppercase">
                  {brandSubtitle}
                </p>
              </div>
            </button>

            <nav aria-label="Navegación principal" className="hidden xl:flex items-center space-x-1 lg:space-x-2 py-2">
              {navItems.map((item) => {
                const isActive = item.id === activeNavId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectNav(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 ${
                      isActive
                        ? 'bg-emerald-800 text-white shadow-inner font-semibold'
                        : 'text-emerald-100 hover:bg-emerald-800/60 hover:text-white'
                    }`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="flex items-center gap-2 sm:gap-2.5">
              <div className="flex items-center gap-2.5 bg-emerald-900/90 px-3 py-1.5 rounded-lg border border-emerald-700/60 shadow-sm select-none">
                <div className="text-right hidden sm:block">
                  <p className="text-xs font-semibold text-white leading-tight truncate max-w-[150px]">
                    {userName}
                  </p>
                  <p className="text-[10px] uppercase font-bold text-emerald-300 tracking-wider">
                    {userRole}
                  </p>
                </div>
                <div
                  className="w-8 h-8 rounded-full bg-emerald-600 text-white font-bold text-xs flex items-center justify-center border border-emerald-400 select-none"
                  aria-hidden="true"
                >
                  {userInitials}
                </div>
              </div>

              <button
                type="button"
                onClick={onLogout}
                className="flex items-center gap-1.5 px-3 py-2 bg-rose-900/80 hover:bg-rose-800 text-white text-xs font-bold rounded-lg border border-rose-600/60 transition-colors shadow-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
              >
                <LogOut className="w-3.5 h-3.5 text-rose-200" aria-hidden="true" />
                <span>Salir</span>
              </button>
            </div>
          </div>

          <nav
            aria-label="Navegación móvil"
            className="grid grid-flow-col auto-cols-fr xl:hidden py-2 border-t border-emerald-700/60 gap-1"
          >
            {navItems.map((item) => {
              const isActive = item.id === activeNavId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectNav(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`py-1.5 px-1 rounded-md text-xs font-medium text-center truncate cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 ${
                    isActive ? 'bg-emerald-800 text-white font-bold' : 'text-emerald-100'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 max-w-[1440px] w-full mx-auto px-3 sm:px-6 lg:px-8 py-6 sm:py-8 focus:outline-none"
      >
        {children}
      </main>

      <footer className="bg-white border-t border-gray-200 py-3.5 px-4 sm:px-6 lg:px-8 text-xs text-gray-500 shadow-sm mt-auto print:hidden">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-center sm:text-left">
          <div className="font-semibold text-gray-700 flex items-center gap-2">
            <span>{footerLeft || brandTitle}</span>
            <span className="text-gray-300">|</span>
            <span className="text-gray-500 font-normal">{brandSubtitle}</span>
          </div>
          <div className="text-gray-400 text-[11px]">
            {footerRight || `© ${new Date().getFullYear()} ${brandTitle}`}
          </div>
        </div>
      </footer>
    </div>
  );
};

/* ============================================================================
   3. TARJETA DE CABECERA DE VISTA + BUSCADOR
   ============================================================================ */
interface PageHeaderCardProps {
  title: string;
  countBadge?: string;
  actions?: React.ReactNode;
  toolbar?: React.ReactNode;
}

export const PageHeaderCard: React.FC<PageHeaderCardProps> = ({
  title,
  countBadge,
  actions,
  toolbar,
}) => (
  <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-5 sm:p-6">
    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl sm:text-3xl font-black text-gray-900 tracking-tight">
          {title}
        </h1>
        {countBadge && (
          <span className="bg-emerald-100 text-emerald-800 text-xs font-bold px-2.5 py-0.5 rounded-full border border-emerald-300 whitespace-nowrap">
            {countBadge}
          </span>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
    </div>
    {toolbar && (
      <div className="mt-4 flex flex-wrap items-center gap-2 pt-3 border-t border-gray-100">
        {toolbar}
      </div>
    )}
  </div>
);

interface SearchInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
}

export const SearchInput: React.FC<SearchInputProps> = ({
  value,
  onChange,
  placeholder = 'Buscar…',
  ariaLabel = 'Buscar',
}) => (
  <div className="relative w-full sm:w-64">
    <div className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-gray-400">
      <Search className="w-3.5 h-3.5" aria-hidden="true" />
    </div>
    <input
      type="text"
      aria-label={ariaLabel}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="w-full pl-8 pr-7 py-1.5 border border-gray-300 rounded-lg text-xs sm:text-sm text-gray-900 bg-white placeholder-gray-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:border-emerald-600 transition-colors"
    />
    {value && (
      <button
        type="button"
        onClick={() => onChange('')}
        aria-label="Limpiar búsqueda"
        className="absolute inset-y-0 right-0 pr-2 flex items-center text-gray-400 hover:text-gray-600 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded"
      >
        <X className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
    )}
  </div>
);

/* ============================================================================
   4. TARJETA KPI Y PÍLDORA DE ESTADO
   ============================================================================ */
interface KpiCardProps {
  label: string;
  value: string | number;
  unit?: string;
  badge?: React.ReactNode;
  footerLeft?: React.ReactNode;
  footerRight?: React.ReactNode;
  valueTone?: 'default' | 'emerald' | 'amber' | 'rose';
}

export const KpiCard: React.FC<KpiCardProps> = ({
  label,
  value,
  unit,
  badge,
  footerLeft,
  footerRight,
  valueTone = 'default',
}) => {
  const toneClass = {
    default: 'text-gray-900',
    emerald: 'text-emerald-800',
    amber: 'text-amber-900',
    rose: 'text-rose-800',
  }[valueTone];

  return (
    <div className="bg-white rounded-xl p-4 sm:p-5 border border-gray-200 shadow-xs">
      <div className="flex items-center justify-between text-gray-500 text-xs font-bold uppercase tracking-wider">
        <span>{label}</span>
        {badge}
      </div>
      <div className="mt-2 flex items-baseline gap-2">
        <span className={`text-2xl sm:text-3xl font-black ${toneClass}`}>{value}</span>
        {unit && <span className="text-xs text-gray-500 font-bold">{unit}</span>}
      </div>
      {(footerLeft || footerRight) && (
        <div className="mt-3 flex items-center justify-between text-xs text-gray-600 pt-2 border-t border-gray-100 font-semibold">
          <span>{footerLeft}</span>
          <span>{footerRight}</span>
        </div>
      )}
    </div>
  );
};

export type StatusTone = 'emerald' | 'amber' | 'rose' | 'blue' | 'indigo' | 'purple' | 'gray';

const BADGE_STYLES: Record<StatusTone, string> = {
  emerald: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  amber: 'bg-amber-50 text-amber-900 border-amber-300',
  rose: 'bg-rose-50 text-rose-800 border-rose-200',
  blue: 'bg-blue-50 text-blue-800 border-blue-200',
  indigo: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  purple: 'bg-purple-50 text-purple-700 border-purple-200',
  gray: 'bg-gray-100 text-gray-700 border-gray-200',
};

export const StatusBadge: React.FC<{
  tone?: StatusTone;
  dotColor?: string;
  pulse?: boolean;
  children: React.ReactNode;
}> = ({ tone = 'emerald', dotColor, pulse, children }) => (
  <span
    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${BADGE_STYLES[tone]}`}
  >
    {dotColor && (
      <span className={`w-1.5 h-1.5 rounded-full ${dotColor} ${pulse ? 'animate-pulse' : ''}`} />
    )}
    {children}
  </span>
);

/* ============================================================================
   5. CABECERA ORDENABLE PARA TABLA OSCURA (#111827)
   ============================================================================ */
interface SortableHeaderProps {
  label: string;
  active: boolean;
  direction: 'asc' | 'desc';
  onClick: () => void;
  align?: 'left' | 'center';
}

export const SortableTableHeader: React.FC<SortableHeaderProps> = ({
  label,
  active,
  direction,
  onClick,
  align = 'left',
}) => (
  <button
    type="button"
    onClick={onClick}
    className={`w-full py-1.5 px-2 rounded cursor-pointer transition-colors select-none group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
      align === 'center' ? 'text-center' : 'text-left'
    } ${
      active
        ? 'bg-gray-800 text-emerald-400 font-black'
        : 'hover:bg-gray-800/80 text-gray-200'
    }`}
  >
    <div
      className={`inline-flex items-center gap-1.5 ${
        align === 'center' ? 'justify-center' : 'justify-between'
      }`}
    >
      <span>{label}</span>
      {active ? (
        direction === 'asc' ? (
          <ArrowUp className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
        ) : (
          <ArrowDown className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
        )
      ) : (
        <ArrowUpDown
          className="w-3 h-3 text-gray-400 group-hover:text-white shrink-0 opacity-70"
          aria-hidden="true"
        />
      )}
    </div>
  </button>
);

/* ============================================================================
   6. CONTENEDOR DE MODAL CON HEADER #0b5333 Y SCROLL LOCK
   ============================================================================ */
interface ModalShellProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  maxWidthClass?: string;
  tabs?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export const ModalShell: React.FC<ModalShellProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  icon,
  maxWidthClass = 'max-w-4xl',
  tabs,
  footer,
  children,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const release = acquireBodyScrollLock();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      release();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto overscroll-contain"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`bg-white rounded-2xl shadow-2xl ${maxWidthClass} w-full max-h-[92vh] flex flex-col overflow-hidden border border-gray-200 animate-in fade-in zoom-in-95 duration-150`}
      >
        <div className="bg-[#0b5333] text-white px-5 py-4 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {icon && <span className="text-2xl shrink-0">{icon}</span>}
            <div className="min-w-0">
              <h2 className="text-lg font-bold truncate">{title}</h2>
              {subtitle && <p className="text-xs text-emerald-200 truncate">{subtitle}</p>}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana"
            className="p-1.5 rounded-lg text-emerald-200 hover:text-white hover:bg-emerald-800 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {tabs && (
          <div className="flex border-b border-gray-200 bg-gray-50 px-5 pt-2 gap-2 overflow-x-auto text-xs sm:text-sm font-semibold shrink-0">
            {tabs}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">{children}</div>

        {footer && (
          <div className="px-5 py-3.5 bg-gray-50 border-t border-gray-200 flex items-center justify-end gap-2.5 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};

/* ============================================================================
   7. DIÁLOGO DE CONFIRMACIÓN / AVISO (Estilo MunicipalModal)
   ============================================================================ */
export type SystemDialogType = 'info' | 'success' | 'warning' | 'error' | 'question';

interface SystemDialogProps {
  isOpen: boolean;
  type?: SystemDialogType;
  badgeText?: string;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  showCancel?: boolean;
  isDestructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const SystemDialog: React.FC<SystemDialogProps> = ({
  isOpen,
  type = 'info',
  badgeText,
  title,
  message,
  confirmText = 'Aceptar',
  cancelText = 'Cancelar',
  showCancel = false,
  isDestructive = false,
  onConfirm,
  onCancel,
}) => {
  if (!isOpen) return null;

  const theme = {
    success: {
      icon: <CheckCircle2 className="w-8 h-8 text-emerald-700" />,
      iconBg: 'bg-emerald-100 border-emerald-300',
      titleColor: 'text-emerald-950',
      btn: 'bg-emerald-700 hover:bg-emerald-800 text-white shadow-emerald-700/20',
    },
    warning: {
      icon: <AlertTriangle className="w-8 h-8 text-amber-700" />,
      iconBg: 'bg-amber-100 border-amber-300',
      titleColor: 'text-amber-950',
      btn: 'bg-amber-700 hover:bg-amber-800 text-white shadow-amber-700/20',
    },
    error: {
      icon: <XCircle className="w-8 h-8 text-rose-700" />,
      iconBg: 'bg-rose-100 border-rose-300',
      titleColor: 'text-rose-950',
      btn: 'bg-rose-700 hover:bg-rose-800 text-white shadow-rose-700/20',
    },
    question: {
      icon: <HelpCircle className="w-8 h-8 text-teal-700" />,
      iconBg: 'bg-teal-100 border-teal-300',
      titleColor: 'text-teal-950',
      btn: isDestructive
        ? 'bg-rose-700 hover:bg-rose-800 text-white shadow-rose-700/20'
        : 'bg-emerald-700 hover:bg-emerald-800 text-white shadow-emerald-700/20',
    },
    info: {
      icon: <Info className="w-8 h-8 text-emerald-700" />,
      iconBg: 'bg-emerald-100 border-emerald-300',
      titleColor: 'text-emerald-950',
      btn: 'bg-emerald-700 hover:bg-emerald-800 text-white shadow-emerald-700/20',
    },
  }[type];

  return (
    <div
      className="fixed inset-0 z-[999999] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 select-none overscroll-contain"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-gray-200 max-w-md w-full p-6 text-center relative animate-in fade-in zoom-in-95 duration-150">
        <button
          type="button"
          onClick={onCancel}
          aria-label="Cerrar ventana"
          className="absolute top-4 right-4 p-1 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>

        <div
          className={`w-14 h-14 rounded-full border-2 flex items-center justify-center mx-auto mb-3 shadow-xs ${theme.iconBg}`}
          aria-hidden="true"
        >
          {theme.icon}
        </div>

        {badgeText && (
          <span className="inline-block px-2.5 py-0.5 bg-slate-100 text-slate-600 text-[11px] font-bold rounded-md tracking-wider uppercase mb-1.5">
            {badgeText}
          </span>
        )}

        <h2 className={`text-lg font-black tracking-tight ${theme.titleColor}`}>{title}</h2>

        <div className="mt-3 mb-5 px-1 max-h-60 overflow-y-auto">
          <p className="text-xs sm:text-sm text-gray-700 font-medium leading-relaxed whitespace-pre-line text-center">
            {message}
          </p>
        </div>

        <div className="flex items-center justify-center gap-3 pt-2">
          {showCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="flex-1 py-2.5 px-4 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer"
            >
              {cancelText}
            </button>
          )}
          <button
            type="button"
            onClick={onConfirm}
            className={`flex-1 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold transition-colors shadow-sm cursor-pointer ${theme.btn}`}
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
};
