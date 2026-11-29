import React from 'react';
import { User } from '../types/marisma';
import { HinojosLogo } from './HinojosLogo';
import {
  FileText,
  Users,
  History,
  Settings,
  LogOut,
  Layers,
} from 'lucide-react';

export type NavTab = 'EQUINO' | 'BOVINO' | 'PROPIETARIOS' | 'ENTRADAS' | 'HISTORICO' | 'AJUSTES';

interface HeaderProps {
  currentTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  currentUser: User;
  onOpenLoginModal?: () => void;
  onLogout: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  currentTab,
  onSelectTab,
  currentUser,
  onOpenLoginModal,
  onLogout,
}) => {
  return (
    <header className="bg-[#0b5333] text-white shadow-md sticky top-0 z-40">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-20 gap-4">
          {/* Logo & Municipal Title */}
          <button
            type="button"
            onClick={() => onSelectTab('EQUINO')}
            aria-label="Ir al inicio: Censo Equino"
            className="flex items-center gap-3 cursor-pointer select-none text-left rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
          >
            <HinojosLogo className="w-11 h-14" />
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-lg md:text-xl tracking-tight text-white whitespace-nowrap">
                  Ayto. de Hinojos
                </span>
              </div>
              <p className="text-xs text-emerald-200 tracking-wider font-medium uppercase">
                Control Ganadero
              </p>
            </div>
          </button>

          {/* Navigation Tabs - Fixed, no slider */}
          <nav aria-label="Navegación principal" className="hidden md:flex items-center space-x-1 lg:space-x-2 py-2">
            <button
              type="button"
              onClick={() => onSelectTab('EQUINO')}
              aria-current={currentTab === 'EQUINO' ? 'page' : undefined}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 ${
                currentTab === 'EQUINO'
                  ? 'bg-emerald-800 text-white shadow-inner font-semibold'
                  : 'text-emerald-100 hover:bg-emerald-800/60 hover:text-white'
              }`}
            >
              <span className="text-base" aria-hidden="true">🐎</span>
              <span>Equino</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectTab('BOVINO')}
              aria-current={currentTab === 'BOVINO' ? 'page' : undefined}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 ${
                currentTab === 'BOVINO'
                  ? 'bg-emerald-800 text-white shadow-inner font-semibold'
                  : 'text-emerald-100 hover:bg-emerald-800/60 hover:text-white'
              }`}
            >
              <span className="text-base" aria-hidden="true">🐂</span>
              <span>Bovino</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectTab('PROPIETARIOS')}
              aria-current={currentTab === 'PROPIETARIOS' ? 'page' : undefined}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 ${
                currentTab === 'PROPIETARIOS'
                  ? 'bg-emerald-800 text-white shadow-inner font-semibold'
                  : 'text-emerald-100 hover:bg-emerald-800/60 hover:text-white'
              }`}
            >
              <Users className="w-4 h-4" aria-hidden="true" />
              <span>Propietarios</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectTab('HISTORICO')}
              aria-current={currentTab === 'HISTORICO' ? 'page' : undefined}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 ${
                currentTab === 'HISTORICO'
                  ? 'bg-emerald-800 text-white shadow-inner font-semibold'
                  : 'text-emerald-100 hover:bg-emerald-800/60 hover:text-white'
              }`}
            >
              <History className="w-4 h-4" aria-hidden="true" />
              <span>Histórico</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectTab('ENTRADAS')}
              aria-current={currentTab === 'ENTRADAS' ? 'page' : undefined}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 ${
                currentTab === 'ENTRADAS'
                  ? 'bg-emerald-800 text-white shadow-inner font-semibold'
                  : 'text-emerald-100 hover:bg-emerald-800/60 hover:text-white'
              }`}
            >
              <FileText className="w-4 h-4" aria-hidden="true" />
              <span>Entradas</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectTab('AJUSTES')}
              aria-current={currentTab === 'AJUSTES' ? 'page' : undefined}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 ${
                currentTab === 'AJUSTES'
                  ? 'bg-emerald-800 text-white shadow-inner font-semibold'
                  : 'text-emerald-100 hover:bg-emerald-800/60 hover:text-white'
              }`}
            >
              <Settings className="w-4 h-4" aria-hidden="true" />
              <span>Ajustes</span>
            </button>
          </nav>

          {/* User profile & actions */}
          <div className="flex items-center gap-2 sm:gap-2.5">
            {/* User profile pill (Informativo / Solo lectura) */}
            <div
              className="flex items-center gap-2.5 bg-emerald-900/90 px-3 py-1.5 rounded-lg border border-emerald-700/60 shadow-sm select-none"
              title={`Usuario conectado: ${currentUser.nombreCompleto} (${currentUser.rol})`}
            >
              <div className="text-right hidden sm:block">
                <p className="text-xs font-semibold text-white leading-tight truncate max-w-[150px]">
                  {currentUser.nombreCompleto}
                </p>
                <p className="text-[10px] uppercase font-bold text-emerald-300 tracking-wider">
                  {currentUser.rol.replace('_', ' ')}
                </p>
              </div>

              {/* Avatar circle */}
              <div className="w-8 h-8 rounded-full bg-emerald-600 text-white font-bold text-xs flex items-center justify-center border border-emerald-400 select-none" aria-hidden="true">
                {currentUser.avatarInitials}
              </div>
            </div>

            {/* Botón Salir / Cerrar Sesión completamente independiente */}
            <button
              type="button"
              onClick={onLogout}
              className="flex items-center gap-1.5 px-3 py-2 bg-rose-900/80 hover:bg-rose-800 text-white text-xs font-bold rounded-lg border border-rose-600/60 transition-colors shadow-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
              title="Cerrar sesión de forma segura"
            >
              <LogOut className="w-3.5 h-3.5 text-rose-200" aria-hidden="true" />
              <span>Salir</span>
            </button>
          </div>
        </div>

        {/* Mobile Navigation bar - 6 items fully visible, no slider */}
        <nav aria-label="Navegación móvil" className="grid grid-cols-6 md:hidden py-2 border-t border-emerald-700/60 gap-1">
          <button
            type="button"
            onClick={() => onSelectTab('EQUINO')}
            aria-current={currentTab === 'EQUINO' ? 'page' : undefined}
            className={`py-1.5 px-1 rounded-md text-xs font-medium text-center truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 ${
              currentTab === 'EQUINO' ? 'bg-emerald-800 text-white font-bold' : 'text-emerald-100'
            }`}
          >
            <span aria-hidden="true">🐎 </span>Equino
          </button>
          <button
            type="button"
            onClick={() => onSelectTab('BOVINO')}
            aria-current={currentTab === 'BOVINO' ? 'page' : undefined}
            className={`py-1.5 px-1 rounded-md text-xs font-medium text-center truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 ${
              currentTab === 'BOVINO' ? 'bg-emerald-800 text-white font-bold' : 'text-emerald-100'
            }`}
          >
            <span aria-hidden="true">🐂 </span>Bovino
          </button>
          <button
            type="button"
            onClick={() => onSelectTab('PROPIETARIOS')}
            aria-current={currentTab === 'PROPIETARIOS' ? 'page' : undefined}
            className={`py-1.5 px-1 rounded-md text-xs font-medium text-center truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 ${
              currentTab === 'PROPIETARIOS' ? 'bg-emerald-800 text-white font-bold' : 'text-emerald-100'
            }`}
          >
            <span aria-hidden="true">👥 </span>Censo
          </button>
          <button
            type="button"
            onClick={() => onSelectTab('HISTORICO')}
            aria-current={currentTab === 'HISTORICO' ? 'page' : undefined}
            className={`py-1.5 px-1 rounded-md text-xs font-medium text-center truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 ${
              currentTab === 'HISTORICO' ? 'bg-emerald-800 text-white font-bold' : 'text-emerald-100'
            }`}
          >
            <span aria-hidden="true">📋 </span>Histórico
          </button>
          <button
            type="button"
            onClick={() => onSelectTab('ENTRADAS')}
            aria-current={currentTab === 'ENTRADAS' ? 'page' : undefined}
            className={`py-1.5 px-1 rounded-md text-xs font-medium text-center truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 ${
              currentTab === 'ENTRADAS' ? 'bg-emerald-800 text-white font-bold' : 'text-emerald-100'
            }`}
          >
            <span aria-hidden="true">✉️ </span>Entradas
          </button>
          <button
            type="button"
            onClick={() => onSelectTab('AJUSTES')}
            aria-current={currentTab === 'AJUSTES' ? 'page' : undefined}
            className={`py-1.5 px-1 rounded-md text-xs font-medium text-center truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 ${
              currentTab === 'AJUSTES' ? 'bg-emerald-800 text-white font-bold' : 'text-emerald-100'
            }`}
          >
            <span aria-hidden="true">⚙️ </span>Ajustes
          </button>
        </nav>
      </div>
    </header>
  );
};
