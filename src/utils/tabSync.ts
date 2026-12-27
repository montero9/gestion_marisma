export type TabSyncScope =
  | 'animals'
  | 'owners'
  | 'stallions'
  | 'movements'
  | 'associations'
  | 'all'
  | 'auth_logout'
  | 'auth_changed';

interface TabSyncMessage {
  scopes: TabSyncScope[];
  timestamp: number;
}

const CHANNEL_NAME = 'marisma_tab_sync_v1';

let sharedChannel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return null;
  }
  if (!sharedChannel) {
    try {
      sharedChannel = new BroadcastChannel(CHANNEL_NAME);
    } catch {
      return null;
    }
  }
  return sharedChannel;
}

/**
 * Notifica a las demás pestañas abiertas del mismo navegador que los datos
 * indicados han cambiado en el servidor y deben recargarse silenciosamente.
 * (BroadcastChannel nunca reenvía el mensaje a la propia pestaña emisora.)
 */
export function notifyTabsDataChanged(scopes: TabSyncScope[]): void {
  const ch = getChannel();
  if (!ch || scopes.length === 0) return;
  const message: TabSyncMessage = {
    scopes,
    timestamp: Date.now(),
  };
  try {
    ch.postMessage(message);
  } catch {
    // Silencioso si el navegador bloquea o cierra el canal
  }
}

/**
 * Suscribe a la pestaña actual a avisos de cambios emitidos por otras pestañas.
 */
export function subscribeToTabSync(
  handler: (scopes: TabSyncScope[]) => void
): () => void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return () => {};
  }
  let ch: BroadcastChannel;
  try {
    ch = new BroadcastChannel(CHANNEL_NAME);
  } catch {
    return () => {};
  }

  const listener = (event: MessageEvent<TabSyncMessage>) => {
    const data = event?.data;
    if (!data || !Array.isArray(data.scopes) || data.scopes.length === 0) return;
    handler(data.scopes);
  };

  ch.addEventListener('message', listener);
  return () => {
    ch.removeEventListener('message', listener);
    try {
      ch.close();
    } catch {}
  };
}
