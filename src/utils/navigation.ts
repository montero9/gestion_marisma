import { NavTab } from '../components/Header';
import { SettingsSection } from '../components/SettingsView';
import { PigganTopTab, PigganSpeciesSubTab } from '../components/PigganView';

export type SubView = 'TABLA' | 'SEMENTALES';

export interface RouteState {
  tab: NavTab;
  subView?: SubView;
  settingsSection?: SettingsSection;
  pigganTab?: PigganTopTab;
  pigganSubTab?: PigganSpeciesSubTab;
}

const SESSION_KEY = 'marisma_session_active_v1';

/**
 * Traduce una URL limpia a su correspondiente estado de la aplicación.
 */
export const pathToRouteState = (pathname: string): RouteState => {
  const cleanPath = (pathname || '').toLowerCase().replace(/\/+$/, '') || '/';

  // 1. Sementales y Censo Equino
  if (cleanPath === '/equinos/sementales') {
    return { tab: 'EQUINO', subView: 'SEMENTALES' };
  }
  if (cleanPath === '/equinos') {
    return { tab: 'EQUINO', subView: 'TABLA' };
  }

  // 2. Sementales y Censo Bovino
  if (cleanPath === '/bovinos/sementales') {
    return { tab: 'BOVINO', subView: 'SEMENTALES' };
  }
  if (cleanPath === '/bovinos') {
    return { tab: 'BOVINO', subView: 'TABLA' };
  }

  // 3. Ganaderos y Explotaciones
  if (cleanPath === '/ganaderos' || cleanPath === '/propietarios') {
    return { tab: 'PROPIETARIOS' };
  }

  // 4. Permisos de Entrada a Doñana
  if (cleanPath === '/entradas' || cleanPath === '/permisos') {
    return { tab: 'ENTRADAS' };
  }

  // 5. Módulo PIGGAN (también acepta /ajustes/piggan por retrocompatibilidad)
  if (cleanPath === '/piggan/ia' || cleanPath === '/piggan/config-ia') {
    return { tab: 'PIGGAN', pigganTab: 'CONFIG_IA' };
  }
  if (cleanPath === '/piggan/bovino/estadisticas' || cleanPath === '/piggan/bovinos/estadisticas') {
    return { tab: 'PIGGAN', pigganTab: 'BOVINO', pigganSubTab: 'ESTADISTICAS_PDF' };
  }
  if (cleanPath === '/piggan/bovino/listado' || cleanPath === '/piggan/bovinos/listado') {
    return { tab: 'PIGGAN', pigganTab: 'BOVINO', pigganSubTab: 'LISTADO' };
  }
  if (cleanPath === '/piggan/bovino' || cleanPath === '/piggan/bovinos') {
    return { tab: 'PIGGAN', pigganTab: 'BOVINO', pigganSubTab: 'COMPARATIVA' };
  }
  if (cleanPath === '/piggan/equino/estadisticas' || cleanPath === '/piggan/equinos/estadisticas') {
    return { tab: 'PIGGAN', pigganTab: 'EQUINO', pigganSubTab: 'ESTADISTICAS_PDF' };
  }
  if (cleanPath === '/piggan/equino/listado' || cleanPath === '/piggan/equinos/listado') {
    return { tab: 'PIGGAN', pigganTab: 'EQUINO', pigganSubTab: 'LISTADO' };
  }
  if (
    cleanPath === '/piggan' ||
    cleanPath === '/piggan/equino' ||
    cleanPath === '/piggan/equinos' ||
    cleanPath === '/ajustes/piggan'
  ) {
    return { tab: 'PIGGAN', pigganTab: 'EQUINO', pigganSubTab: 'COMPARATIVA' };
  }

  // 6. Historial y Expedientes
  if (cleanPath === '/historico' || cleanPath === '/expedientes') {
    return { tab: 'HISTORICO' };
  }

  // 7. Panel de Ajustes y sus subsecciones
  if (cleanPath === '/ajustes/estadisticas') {
    return { tab: 'AJUSTES', settingsSection: 'ESTADISTICAS' };
  }
  if (cleanPath === '/ajustes/campanas' || cleanPath === '/ajustes/campañas') {
    return { tab: 'AJUSTES', settingsSection: 'CAMPANAS' };
  }
  if (cleanPath === '/ajustes/usuarios') {
    return { tab: 'AJUSTES', settingsSection: 'USUARIOS' };
  }
  if (cleanPath === '/ajustes/smtp') {
    return { tab: 'AJUSTES', settingsSection: 'SMTP' };
  }
  if (cleanPath === '/ajustes/copias' || cleanPath === '/ajustes/backup') {
    return { tab: 'AJUSTES', settingsSection: 'COPIA_SEGURIDAD' };
  }
  if (cleanPath === '/ajustes/auditoria' || cleanPath === '/ajustes/auditoría') {
    return { tab: 'AJUSTES', settingsSection: 'AUDITORIA' };
  }
  if (cleanPath === '/ajustes') {
    return { tab: 'AJUSTES', settingsSection: 'ESTADISTICAS' };
  }

  // Por defecto: Página principal (Censo Equino)
  return { tab: 'EQUINO', subView: 'TABLA' };
};

/**
 * Traduce un estado de navegación de la aplicación a su ruta URL limpia.
 */
export const routeStateToPath = (state: RouteState): string => {
  switch (state.tab) {
    case 'EQUINO':
      return state.subView === 'SEMENTALES' ? '/equinos/sementales' : '/equinos';
    case 'BOVINO':
      return state.subView === 'SEMENTALES' ? '/bovinos/sementales' : '/bovinos';
    case 'PROPIETARIOS':
      return '/ganaderos';
    case 'ENTRADAS':
      return '/entradas';
    case 'PIGGAN': {
      if (state.pigganTab === 'CONFIG_IA') {
        return '/piggan/ia';
      }
      const speciesSlug = state.pigganTab === 'BOVINO' ? 'bovino' : 'equino';
      if (state.pigganSubTab === 'ESTADISTICAS_PDF') {
        return `/piggan/${speciesSlug}/estadisticas`;
      }
      if (state.pigganSubTab === 'LISTADO') {
        return `/piggan/${speciesSlug}/listado`;
      }
      if (state.pigganTab === 'BOVINO') {
        return '/piggan/bovino';
      }
      return '/piggan';
    }
    case 'HISTORICO':
      return '/historico';
    case 'AJUSTES': {
      switch (state.settingsSection) {
        case 'CAMPANAS':
        case 'CAMPANAS_BACKUP':
          return '/ajustes/campanas';
        case 'USUARIOS':
          return '/ajustes/usuarios';
        case 'SMTP':
          return '/ajustes/smtp';
        case 'COPIA_SEGURIDAD':
          return '/ajustes/copias';
        case 'AUDITORIA':
          return '/ajustes/auditoria';
        case 'ESTADISTICAS':
        default:
          return '/ajustes/estadisticas';
      }
    }
    default:
      return '/equinos';
  }
};

/**
 * Obtiene el estado inicial al cargar la aplicación respetando:
 * 1. Si es apertura limpia (nueva pestaña o navegador recién abierto): arranca en /equinos.
 * 2. Si es F5 o recarga durante la sesión de trabajo activa: respeta la URL exacta y subsección actual.
 */
export const getInitialRouteState = (): RouteState => {
  if (typeof window === 'undefined') {
    return { tab: 'EQUINO', subView: 'TABLA' };
  }

  // Purgar de forma permanente los residuos antiguos de localStorage
  try {
    localStorage.removeItem('marisma_active_tab');
    localStorage.removeItem('marisma_settings_section');
  } catch {}

  const isSessionActive = sessionStorage.getItem(SESSION_KEY) === 'true';
  const currentPath = window.location.pathname;

  // Si no había sesión activa en esta pestaña (apertura limpia de nueva pestaña o navegador)
  if (!isSessionActive) {
    sessionStorage.setItem(SESSION_KEY, 'true');
    // Si entró a la raíz "/", garantizamos que va a /equinos
    if (currentPath === '/' || currentPath === '') {
      window.history.replaceState(null, '', '/equinos');
      return { tab: 'EQUINO', subView: 'TABLA' };
    }
  }

  // Si la sesión ya estaba activa (ej. F5 dentro de la pestaña) o se accedió con una URL específica
  if (currentPath && currentPath !== '/') {
    return pathToRouteState(currentPath);
  }

  // Normalizar cualquier otra entrada a /equinos
  window.history.replaceState(null, '', '/equinos');
  return { tab: 'EQUINO', subView: 'TABLA' };
};

/**
 * Actualiza la URL visible en la barra de direcciones del navegador.
 */
export const updateBrowserUrl = (state: RouteState, replace = false): void => {
  if (typeof window === 'undefined') return;
  const targetPath = routeStateToPath(state);
  if (window.location.pathname !== targetPath) {
    if (replace) {
      window.history.replaceState(null, '', targetPath);
    } else {
      window.history.pushState(null, '', targetPath);
    }
  }
  try {
    sessionStorage.setItem(SESSION_KEY, 'true');
  } catch {}
};
