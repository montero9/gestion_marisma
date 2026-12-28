/**
 * Gestor de Conexión y Resiliencia con el Servidor Backend
 * Especialmente diseñado para soportar hosting gratuito con suspensión (cold start)
 * como Render, Fly.io, Railway, Koyeb, etc.
 */

export type ServerConnectionStatus = 'ONLINE' | 'WAKING_UP' | 'OFFLINE';

type StatusListener = (status: ServerConnectionStatus, message?: string) => void;

class ApiClient {
  private baseUrl = '';
  private status: ServerConnectionStatus = 'ONLINE';
  private listeners: Set<StatusListener> = new Set();
  private isWakingUp = false;

  constructor() {
    // Limpiar cualquier token heredado de la versión anterior basada en localStorage
    try {
      localStorage.removeItem('marisma_auth_token');
    } catch {}
  }

  public getBaseUrl(): string {
    return this.baseUrl;
  }

  private isSafeInternalDocPath(url: string): boolean {
    const clean = String(url || '').split('?')[0].trim();
    if (!clean || clean.includes('..') || clean.includes('\\')) return false;
    return (
      /^\/uploads\/documents\/[a-zA-Z0-9._-]+$/.test(clean) ||
      /^\/api\/uploads\/documents\/[a-zA-Z0-9._-]+$/.test(clean)
    );
  }

  private isSafePresignedR2Url(rawUrl: string): boolean {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.origin === window.location.origin) return true;
      return (
        parsed.protocol === 'https:' &&
        parsed.hostname.toLowerCase().endsWith('.r2.cloudflarestorage.com')
      );
    } catch {
      return false;
    }
  }

  /**
   * Obtiene el Blob de un documento autenticado mediante cookie HttpOnly (same-origin)
   * y descarga el binario desde la URL prefirmada de R2 sin enviar credenciales.
   */
  public async fetchDocumentBlob(url: string): Promise<{ blob: Blob; contentType: string }> {
    if (!this.isSafeInternalDocPath(url)) {
      throw new Error('Ruta de documento no permitida por seguridad.');
    }
    const fullUrl = `${this.baseUrl}${url}`;
    const urlLookup = `${fullUrl}${fullUrl.includes('?') ? '&' : '?'}mode=url`;
    const response = await fetch(urlLookup, {
      credentials: 'include',
    });

    if (!response.ok) {
      throw new Error(
        `El servidor respondió con código ${response.status} (${response.statusText || 'Error al obtener el documento'})`
      );
    }

    const respType = response.headers.get('content-type') || '';
    if (respType.includes('application/json')) {
      const payload = await response.json();
      if (typeof payload?.url !== 'string' || !this.isSafePresignedR2Url(payload.url)) {
        throw new Error('URL de descarga remota no autorizada.');
      }
      const r2Res = await fetch(payload.url, { credentials: 'omit' });
      if (!r2Res.ok) {
        throw new Error(`Error ${r2Res.status} al descargar el documento desde R2`);
      }
      const blob = await r2Res.blob();
      return {
        blob,
        contentType: payload.contentType || r2Res.headers.get('content-type') || blob.type || '',
      };
    }

    const blob = await response.blob();
    return {
      blob,
      contentType: respType || blob.type || '',
    };
  }

  /**
   * Descarga un documento autenticado sin exponer el token JWT en la URL.
   */
  public async downloadDocumentSecurely(url: string, filename: string): Promise<void> {
    if (!this.isSafeInternalDocPath(url)) {
      throw new Error('Ruta de documento no permitida por seguridad.');
    }
    const fullUrl = `${this.baseUrl}${url}`;
    const separator = fullUrl.includes('?') ? '&' : '?';
    const lookupUrl = `${fullUrl}${separator}download=1&name=${encodeURIComponent(filename)}&mode=url`;
    const response = await fetch(lookupUrl, {
      credentials: 'include',
    });

    if (!response.ok) {
      throw new Error(
        `No se pudo descargar el documento (HTTP ${response.status})`
      );
    }

    const respType = response.headers.get('content-type') || '';
    if (respType.includes('application/json')) {
      const payload = await response.json();
      if (typeof payload?.url !== 'string' || !this.isSafePresignedR2Url(payload.url)) {
        throw new Error('URL de descarga remota no autorizada.');
      }
      const a = document.createElement('a');
      a.href = payload.url;
      a.download = filename;
      a.rel = 'noopener noreferrer';
      a.click();
      return;
    }

    const blob = await response.blob();
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
  }

  public getStatus(): ServerConnectionStatus {
    return this.status;
  }

  public subscribe(listener: StatusListener): () => void {
    this.listeners.add(listener);
    listener(this.status);
    return () => this.listeners.delete(listener);
  }

  private setStatus(newStatus: ServerConnectionStatus, message?: string) {
    if (this.status !== newStatus) {
      this.status = newStatus;
      this.listeners.forEach((listener) => listener(newStatus, message));
    }
  }

  /**
   * Ping de salud al servidor para despertar instancias dormidas
   */
  public async wakeUpServer(maxAttempts = 20, intervalMs = 2500): Promise<boolean> {
    if (this.isWakingUp) return false;
    this.isWakingUp = true;
    this.setStatus('WAKING_UP', 'Reactivando el servidor municipal...');

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 6000);

        const response = await fetch(`${this.baseUrl}/api/health`, {
          signal: controller.signal,
          credentials: 'include',
          cache: 'no-store',
        });
        clearTimeout(timeoutId);

        if (response.ok) {
          this.setStatus('ONLINE');
          this.isWakingUp = false;
          return true;
        }
      } catch (err) {
        // En proceso de arranque
      }
      await new Promise((r) => setTimeout(r, intervalMs));
    }

    this.setStatus('OFFLINE', 'No se pudo contactar con el servidor');
    this.isWakingUp = false;
    return false;
  }

  /**
   * Petición HTTP con auto-reintento inteligente para soportar suspensión del servidor
   */
  public async request<T = any>(
    endpoint: string,
    options: RequestInit & { timeoutMs?: number } = {},
    maxRetries = 6
  ): Promise<T> {
    let retries = 0;
    const url = `${this.baseUrl}${endpoint}`;

    while (retries < maxRetries) {
      try {
        const controller = new AbortController();
        // Timeout configurable (por defecto 20 segundos, o mayor para envíos de correo u operaciones pesadas)
        const timeoutMs = options.timeoutMs || 25000;
        const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

        const headers: Record<string, string> = {
          ...(options.headers as Record<string, string>),
        };

        const response = await fetch(url, {
          ...options,
          headers,
          credentials: options.credentials ?? 'include',
          signal: controller.signal,
        });

        clearTimeout(timeoutId);

        // Si responde con 502, 503 o 504 suele ser el proxy de hosting esperando al contenedor
        if (response.status === 502 || response.status === 503 || response.status === 504) {
          throw new Error(`Servidor suspendido (HTTP ${response.status})`);
        }

        if (!response.ok) {
          // Errores de cliente (400, 401, 403, 404, 422, etc.): el servidor ESTÁ conectado
          if (response.status >= 400 && response.status < 500) {
            this.setStatus('ONLINE');
            const errData = await response.json().catch(() => ({}));
            const clientError = new Error(errData.error || `Error en la petición (${response.status}): ${response.statusText}`);
            (clientError as any).isClientError = true;
            (clientError as any).status = response.status;
            throw clientError;
          }
          const errData = await response.json().catch(() => ({}));
          throw new Error(errData.error || `Servidor no disponible (HTTP ${response.status})`);
        }

        // Si la petición tuvo éxito, confirmar estado ONLINE
        this.setStatus('ONLINE');
        return (await response.json()) as T;
      } catch (error: any) {
        // Si es un error de cliente (4xx como 401 Credenciales inválidas), lanzarlo de inmediato sin reintentos
        if (error.isClientError || (error.status && error.status >= 400 && error.status < 500)) {
          throw error;
        }

        retries++;
        console.warn(`[ApiClient] Intento ${retries}/${maxRetries} fallido para ${endpoint}:`, error.message);

        // Notificar que el servidor se está reactivando
        this.setStatus('WAKING_UP', 'El servidor se está reactivando tras suspensión. Reintentando...');

        if (retries >= maxRetries) {
          this.setStatus('OFFLINE', 'Servidor no disponible');
          throw error;
        }

        // Espera progresiva (primer reintento rápido de 500ms ante reinicios o 502 transitorios del proxy)
        const delay = retries === 1 ? 500 : Math.min(1500 * Math.pow(1.6, retries - 2), 8000);
        await new Promise((r) => setTimeout(r, delay));
      }
    }

    throw new Error('Número máximo de reintentos alcanzado');
  }

  /**
   * Petición para subida de archivos multipart/form-data
   */
  public async uploadFile<T = any>(
    endpoint: string,
    formData: FormData
  ): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'POST',
      body: formData,
    });
  }
}

export const apiClient = new ApiClient();
