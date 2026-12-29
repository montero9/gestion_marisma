import { apiClient } from './apiClient';
import {
  Animal,
  Owner,
  Stallion,
  Movement,
  User,
  Association,
  AnimalDocument,
  Annotation,
  AuditLog,
  EntradaRemesa,
  SmtpConfig,
  AnimalType,
  PigganAiConfig,
  PigganImportMeta,
  PigganAnimalRecord,
  CampaignSaneamientosMap,
} from '../types/marisma';

const CURRENT_USER_KEY = 'marisma_hinojos_current_user_v1';
let inMemoryCurrentUser: User | null = null;
try {
  // Purgar cualquier perfil de usuario heredado almacenado en localStorage
  localStorage.removeItem(CURRENT_USER_KEY);
} catch {}

export const ApiService = {
  // 1. Carga inicial unificada (Bootstrap)
  async getBootstrap(options?: { campana?: string; scope?: 'active' | 'all' }): Promise<{
    animals: Animal[];
    owners: Owner[];
    associations: Association[];
    stallions: Stallion[];
    movements: Movement[];
    campaigns: string[];
    campaignSaneamientos?: CampaignSaneamientosMap;
    activeCampaign: string;
    users: User[];
    scope?: 'active' | 'all';
  }> {
    const params = new URLSearchParams();
    if (options?.campana) params.append('campana', options.campana);
    if (options?.scope) params.append('scope', options.scope);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return apiClient.request(`/api/bootstrap${qs}`);
  },

  async lookupHistorical(
    type: 'animal' | 'owner' | 'stallion',
    identifier: string,
    excludeCampana?: string
  ): Promise<{ record: Animal | Owner | Stallion | null }> {
    const params = new URLSearchParams({ type, identifier });
    if (excludeCampana) params.append('excludeCampana', excludeCampana);
    return apiClient.request(`/api/lookup/historical?${params.toString()}`);
  },

  // 2. Animales y Plazas
  async getAnimals(campana?: string, tipo?: string): Promise<Animal[]> {
    const params = new URLSearchParams();
    if (campana) params.append('campana', campana);
    if (tipo) params.append('tipo', tipo);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return apiClient.request<Animal[]>(`/api/animals${qs}`);
  },

  async getAnimalById(id: string): Promise<Animal> {
    return apiClient.request<Animal>(`/api/animals/${id}`);
  },

  async upsertAnimal(animal: Animal, replacePlazaId?: string): Promise<Animal> {
    const payload = replacePlazaId ? { ...animal, replacePlazaId } : animal;
    return apiClient.request<Animal>('/api/animals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  async deleteAnimal(id: string): Promise<{ success: boolean; id: string }> {
    return apiClient.request(`/api/animals/${id}`, {
      method: 'DELETE',
    });
  },

  async updateAnimalSaneamiento(
    id: string,
    patch: { saneamiento1?: boolean; saneamiento2?: boolean }
  ): Promise<Animal> {
    return apiClient.request<Animal>(`/api/animals/${encodeURIComponent(id)}/saneamiento`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
  },

  async swapPlazas(
    animalAId: string,
    animalBId: string,
    motivo?: string,
    autor?: string
  ): Promise<{ success: boolean; animalA: Animal; animalB: Animal }> {
    return apiClient.request('/api/animals/swap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ animalAId, animalBId, motivo, autor }),
    });
  },

  async reservePlazas(payload: {
    campana: string;
    tipo: 'EQUINO' | 'BOVINO';
    propietario: string;
    prefix?: string;
    startNumber?: number;
    count: number;
  }): Promise<{ success: boolean; reserved: Animal[] }> {
    return apiClient.request('/api/animals/reserve-plazas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  async reorderPlazas(payload: {
    mode: 'OPEN' | 'CLOSE';
    campana: string;
    tipo: 'EQUINO' | 'BOVINO';
    prefix?: string;
    targetNumber: number;
    propietario?: string;
    reserveSlot?: boolean;
    stopAtNumber?: number | null;
  }): Promise<{
    success: boolean;
    mode: 'OPEN' | 'CLOSE';
    targetPlaza: string;
    shiftedCount: number;
    createdSlot?: Animal | null;
  }> {
    return apiClient.request('/api/animals/reorder-plazas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  // Subida de Archivos y Documentos (Presigned URLs -> Cloudflare R2)
  async uploadFileDirectToR2<T = any>(
    presignEndpoint: string,
    confirmEndpoint: string,
    file: File,
    extraPayload: Record<string, any> = {}
  ): Promise<T> {
    const lowerName = file.name.toLowerCase();
    let contentType = file.type;
    if (!contentType || (lowerName.endsWith('.zip') && contentType !== 'application/zip')) {
      if (lowerName.endsWith('.pdf')) contentType = 'application/pdf';
      else if (lowerName.endsWith('.png')) contentType = 'image/png';
      else if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) contentType = 'image/jpeg';
      else if (lowerName.endsWith('.zip')) contentType = 'application/zip';
      else contentType = 'application/octet-stream';
    }

    const presign = await apiClient.request<{
      uploadUrl: string;
      storageFilename: string;
      contentType: string;
    }>(presignEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filename: file.name,
        contentType,
        size: file.size,
        ...extraPayload,
      }),
    });

    const putResponse = await fetch(presign.uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': presign.contentType,
      },
      body: file,
    });

    if (!putResponse.ok) {
      throw new Error(`Error subiendo archivo al almacenamiento R2 (HTTP ${putResponse.status})`);
    }

    return apiClient.request<T>(confirmEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        storageFilename: presign.storageFilename,
        originalName: file.name,
        contentType: presign.contentType,
        size: file.size,
        ...extraPayload,
      }),
      timeoutMs: 120000,
    });
  },

  async uploadAnimalDocument(
    animalId: string,
    file: File,
    tipo: string,
    nombre?: string,
    attachToAnimal = false
  ): Promise<{ success: boolean; document: AnimalDocument; animal?: Animal }> {
    return this.uploadFileDirectToR2(
      `/api/animals/${encodeURIComponent(animalId)}/documents/presign`,
      `/api/animals/${encodeURIComponent(animalId)}/documents/confirm`,
      file,
      { tipo, nombre, attachToAnimal }
    );
  },

  async deleteAnimalDocument(
    animalId: string,
    docId: string
  ): Promise<{ success: boolean; documents: AnimalDocument[] }> {
    return apiClient.request(`/api/animals/${encodeURIComponent(animalId)}/documents/${encodeURIComponent(docId)}`, {
      method: 'DELETE',
    });
  },

  async deleteOrphanDocument(filename: string): Promise<{ success: boolean }> {
    return apiClient.request(`/api/uploads/documents/${encodeURIComponent(filename)}`, {
      method: 'DELETE',
    });
  },

  async addAnimalAnnotation(
    animalId: string,
    annotation: Annotation
  ): Promise<{ success: boolean; annotation: Annotation; anotaciones: Annotation[] }> {
    return apiClient.request(`/api/animals/${animalId}/annotations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(annotation),
    });
  },

  async uploadStallionDocument(
    stallionId: string,
    file: File,
    tipo: string,
    nombre?: string,
    attachToStallion = true
  ): Promise<{ success: boolean; document: AnimalDocument; entity?: Stallion; animal?: Stallion }> {
    return this.uploadFileDirectToR2(
      `/api/stallions/${encodeURIComponent(stallionId)}/documents/presign`,
      `/api/stallions/${encodeURIComponent(stallionId)}/documents/confirm`,
      file,
      { tipo, nombre, attachToAnimal: attachToStallion }
    );
  },

  async deleteStallionDocument(stallionId: string, docId: string): Promise<Stallion> {
    return apiClient.request(`/api/stallions/${encodeURIComponent(stallionId)}/documents/${encodeURIComponent(docId)}`, {
      method: 'DELETE',
    });
  },

  async addStallionAnnotation(stallionId: string, annotation: Annotation): Promise<Stallion> {
    return apiClient.request(`/api/stallions/${encodeURIComponent(stallionId)}/annotations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(annotation),
    });
  },

  async uploadAndAttachSharedDocument(params: {
    file: File;
    tipo: AnimalDocument['tipo'];
    nombre?: string;
    targetAnimalIds: string[];
    targetStallionIds?: string[];
  }): Promise<{
    success: boolean;
    attachedCount: number;
    skippedCount: number;
    document: AnimalDocument;
    updatedAnimals: Animal[];
    updatedStallions: Stallion[];
  }> {
    return this.uploadFileDirectToR2(
      '/api/documents/shared/presign',
      '/api/documents/shared/attach',
      params.file,
      {
        tipo: params.tipo,
        nombre: params.nombre || params.file.name,
        targetAnimalIds: params.targetAnimalIds,
        targetStallionIds: params.targetStallionIds || [],
      }
    );
  },

  async linkExistingDocumentToTargets(params: {
    existingDoc: AnimalDocument;
    targetAnimalIds: string[];
    targetStallionIds?: string[];
  }): Promise<{
    success: boolean;
    attachedCount: number;
    skippedCount: number;
    document: AnimalDocument;
    updatedAnimals: Animal[];
    updatedStallions: Stallion[];
  }> {
    return apiClient.request('/api/documents/shared/attach', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      timeoutMs: 120000,
    });
  },

  // 3. Propietarios / Ganaderos
  async getOwners(campana?: string): Promise<Owner[]> {
    const qs = campana ? `?campana=${encodeURIComponent(campana)}` : '';
    return apiClient.request<Owner[]>(`/api/owners${qs}`);
  },

  async upsertOwner(owner: Owner): Promise<Owner> {
    return apiClient.request<Owner>('/api/owners', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(owner),
    });
  },

  async deleteOwner(
    id: string,
    reassignAnimalesTo?: string
  ): Promise<{ success: boolean; id: string; animalesReasignados?: number; nuevoPropietario?: string }> {
    return apiClient.request(`/api/owners/${id}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reassignAnimalesTo }),
    });
  },

  // 4. Asociaciones
  async getAssociations(): Promise<Association[]> {
    return apiClient.request<Association[]>('/api/associations');
  },

  async createAssociation(asoc: Partial<Association>): Promise<Association> {
    return apiClient.request<Association>('/api/associations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(asoc),
    });
  },

  async updateAssociation(id: string, asoc: Partial<Association>): Promise<Association> {
    return apiClient.request<Association>(`/api/associations/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(asoc),
    });
  },

  async deleteAssociation(
    id: string,
    reassignTo?: string
  ): Promise<{ success: boolean; id: string; sociosReasignados?: number; nuevaAsociacion?: string }> {
    return apiClient.request(`/api/associations/${id}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reassignTo }),
    });
  },

  // 5. Sementales
  async getStallions(campana?: string, tipo?: string): Promise<Stallion[]> {
    const params = new URLSearchParams();
    if (campana) params.append('campana', campana);
    if (tipo) params.append('tipo', tipo);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return apiClient.request<Stallion[]>(`/api/stallions${qs}`);
  },

  async upsertStallion(stallion: Stallion): Promise<Stallion> {
    return apiClient.request<Stallion>('/api/stallions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(stallion),
    });
  },

  async deleteStallion(id: string): Promise<{ success: boolean; id: string }> {
    return apiClient.request(`/api/stallions/${id}`, {
      method: 'DELETE',
    });
  },

  async updateStallionSaneamiento(
    id: string,
    patch: { saneamiento1?: boolean; saneamiento2?: boolean }
  ): Promise<Stallion> {
    return apiClient.request<Stallion>(`/api/stallions/${encodeURIComponent(id)}/saneamiento`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
  },

  // 6. Movimientos
  async getMovements(campana?: string): Promise<Movement[]> {
    const qs = campana ? `?campana=${encodeURIComponent(campana)}` : '';
    return apiClient.request<Movement[]>(`/api/movements${qs}`);
  },

  async registerMovement(movement: Movement): Promise<Movement> {
    return apiClient.request<Movement>('/api/movements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(movement),
    });
  },

  async updateMovement(movement: Movement): Promise<Movement> {
    return apiClient.request<Movement>(`/api/movements/${movement.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(movement),
    });
  },

  async deleteMovement(movementId: string): Promise<{ success: boolean; id: string }> {
    return apiClient.request<{ success: boolean; id: string }>(`/api/movements/${movementId}`, {
      method: 'DELETE',
    });
  },

  // 7. Campañas
  async getCampaigns(): Promise<{ campaigns: string[]; activeCampaign: string }> {
    return apiClient.request('/api/campaigns');
  },

  async addCampaign(
    nombre: string,
    cloneFromCampaign?: string,
    selectedOwners?: Owner[],
    selectedAnimals?: any[],
    setActiveImmediately: boolean = true
  ): Promise<{ success: boolean; activeCampaign: string }> {
    return apiClient.request('/api/campaigns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nombre, cloneFromCampaign, selectedOwners, selectedAnimals, setActiveImmediately }),
    });
  },

  async updateCampaign(
    oldName: string,
    nuevoNombre: string
  ): Promise<{ success: boolean; nuevoNombre: string }> {
    return apiClient.request(`/api/campaigns/${encodeURIComponent(oldName)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nuevoNombre }),
    });
  },

  async deleteCampaign(
    nombre: string
  ): Promise<{ success: boolean; campanaEliminada: string; nuevaCampanaActiva?: string }> {
    return apiClient.request(`/api/campaigns/${encodeURIComponent(nombre)}`, {
      method: 'DELETE',
    });
  },

  async setActiveCampaign(campana: string): Promise<{ success: boolean; activeCampaign: string }> {
    return apiClient.request('/api/campaigns/active', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ campana }),
    });
  },

  async updateCampaignSaneamientos(
    campana: string,
    dates: { saneamiento1Fecha: string | null; saneamiento2Fecha: string | null },
    options?: { clearMarked?: boolean }
  ): Promise<{
    campana: string;
    saneamiento1Fecha: string | null;
    saneamiento2Fecha: string | null;
    clearedCount1?: number;
    clearedCount2?: number;
  }> {
    return apiClient.request(`/api/campaigns/${encodeURIComponent(campana)}/saneamientos`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...dates, clearMarked: Boolean(options?.clearMarked) }),
    });
  },

  async setUserActiveCampaign(campana: string): Promise<{ success: boolean; campanaActiva: string; user?: User }> {
    return apiClient.request('/api/users/me/active-campaign', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ campana }),
    });
  },

  // 8. Usuarios y Autenticación
  async login(username: string, password: string): Promise<{ user: User }> {
    const res = await apiClient.request<{ user: User }>('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    this.setCurrentUser(res.user);
    return res;
  },

  async getMe(options?: { timeoutMs?: number; maxRetries?: number }): Promise<{ user: User }> {
    return apiClient.request<{ user: User }>(
      '/api/auth/me',
      { timeoutMs: options?.timeoutMs },
      options?.maxRetries
    );
  },

  async changePassword(oldPassword: string, newPassword: string): Promise<{ success: boolean; message: string }> {
    return apiClient.request<{ success: boolean; message: string }>('/api/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ oldPassword, newPassword }),
    });
  },

  async logout(): Promise<void> {
    try {
      await apiClient.request('/api/auth/logout', { method: 'POST' }).catch(() => {});
    } catch {}
    this.setCurrentUser(null);
    try {
      localStorage.removeItem('marisma_auth_token');
      localStorage.removeItem(CURRENT_USER_KEY);
      localStorage.removeItem('marisma_settings_section');
      sessionStorage.clear();
    } catch {}
  },

  async getUsers(): Promise<User[]> {
    return apiClient.request<User[]>('/api/users');
  },

  async saveUser(user: User & { password?: string }): Promise<User> {
    return apiClient.request<User>('/api/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(user),
    });
  },

  async deleteUser(id: string): Promise<{ success: boolean; id: string }> {
    return apiClient.request(`/api/users/${id}`, {
      method: 'DELETE',
    });
  },

  // Sesión de usuario únicamente en memoria (nunca persistida en localStorage)
  getCurrentUser(): User | null {
    return inMemoryCurrentUser;
  },

  setCurrentUser(user: User | null): void {
    inMemoryCurrentUser = user;
    try {
      localStorage.removeItem(CURRENT_USER_KEY);
    } catch {}
  },

  // 9. Backup y Restauración
  async exportBackup(): Promise<any> {
    return apiClient.request('/api/backup');
  },

  async restoreBackup(backupData: any): Promise<{ success: boolean; message: string }> {
    return apiClient.request('/api/backup/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(backupData),
    });
  },

  // 10. Exportación de Libro ODS Maestro para Equinos (4 hojas con formato oficial)
  async exportEquinosODS(campaign: string): Promise<void> {
    const url = `${apiClient.getBaseUrl()}/api/export/equinos-ods?campana=${encodeURIComponent(campaign)}`;
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) {
      throw new Error(`Error ${res.status}: no se pudo generar el archivo ODS`);
    }

    const blob = await res.blob();
    const downloadUrl = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = downloadUrl;
    a.download = `CONTROL EQUINO ${campaign}.ods`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(downloadUrl);
  },

  // 11. Exportación de Libro ODS Oficial para Bovinos (1 hoja réplica exacta de plantilla)
  async exportBovinosODS(campaign: string): Promise<void> {
    const url = `${apiClient.getBaseUrl()}/api/export/bovinos-ods?campana=${encodeURIComponent(campaign)}`;
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) {
      throw new Error(`Error ${res.status}: no se pudo generar el archivo ODS de bovinos`);
    }

    const blob = await res.blob();
    const downloadUrl = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = downloadUrl;
    a.download = `CONTROL BOVINO ${campaign}.ods`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(downloadUrl);
  },

  // 12. Auditoría Municipal
  async getAuditLogs(params?: {
    search?: string;
    accion?: string;
    entidad?: string;
    limit?: number;
    offset?: number;
  }): Promise<{ logs: AuditLog[]; total: number }> {
    const q = new URLSearchParams();
    if (params?.search) q.append('search', params.search);
    if (params?.accion) q.append('accion', params.accion);
    if (params?.entidad) q.append('entidad', params.entidad);
    if (params?.limit) q.append('limit', String(params.limit));
    if (params?.offset) q.append('offset', String(params.offset));

    const qs = q.toString();
    const endpoint = `/api/audit-logs${qs ? `?${qs}` : ''}`;
    return apiClient.request<{ logs: AuditLog[]; total: number }>(endpoint);
  },

  // 13. Copia de Seguridad Integral (.ZIP)
  async getBackupStats(): Promise<{
    databaseSize: number;
    databaseLastModified: string;
    databaseProvider?: string;
    storageProvider?: string;
    documentsCount: number;
    documentsTotalSize: number;
    documentsSizeBytes?: number;
    documentsSizeFormatted?: string;
    animalsCount: number;
    movementsCount: number;
    ownersCount: number;
    auditLogsCount: number;
    campaignsCount: number;
  }> {
    return apiClient.request('/api/admin/backup/stats');
  },

  async downloadBackupZip(): Promise<void> {
    const res = await apiClient.request<{
      downloadUrl?: string;
      directBase64?: string;
      filename: string;
    }>('/api/admin/backup/export-url', {
      method: 'POST',
      timeoutMs: 120000,
    });

    const nowStr = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const finalName = res.filename || `Copia_Seguridad_Marisma_Hinojos_${nowStr}.zip`;

    if (res.directBase64) {
      const binaryStr = window.atob(res.directBase64);
      const bytes = new Uint8Array(binaryStr.length);
      for (let i = 0; i < binaryStr.length; i++) {
        bytes[i] = binaryStr.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: 'application/zip' });
      const objectUrl = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = finalName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(objectUrl);
      return;
    }

    if (!res.downloadUrl) {
      throw new Error('El servidor no devolvió el archivo de copia de seguridad.');
    }

    // Descarga directa vía enlace nativo para evitar bloqueos CORS de fetch() hacia R2
    const a = document.createElement('a');
    a.href = res.downloadUrl;
    a.download = finalName;
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  },

  async restoreBackupZip(file: File): Promise<{
    success: boolean;
    message: string;
    documentosRestaurados?: number;
    copiaEmergenciaPrevia?: string;
  }> {
    return this.uploadFileDirectToR2(
      '/api/admin/backup/restore-zip/presign',
      '/api/admin/backup/restore-zip/process',
      file
    );
  },

  // 14. Módulo Entradas (Comunicaciones a Doñana)
  async getEntradas(campana?: string): Promise<EntradaRemesa[]> {
    const qs = campana ? `?campana=${encodeURIComponent(campana)}` : '';
    return apiClient.request<EntradaRemesa[]>(`/api/entradas${qs}`);
  },

  async getEntradaById(id: string): Promise<EntradaRemesa> {
    return apiClient.request<EntradaRemesa>(`/api/entradas/${id}`);
  },

  async saveEntrada(remesa: EntradaRemesa): Promise<EntradaRemesa> {
    return apiClient.request<EntradaRemesa>('/api/entradas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(remesa),
    });
  },

  async deleteEntrada(id: string): Promise<void> {
    return apiClient.request<void>(`/api/entradas/${id}`, {
      method: 'DELETE',
    });
  },

  async downloadEntradaOds(id: string, defaultFilename?: string): Promise<void> {
    const url = `${apiClient.getBaseUrl()}/api/entradas/${id}/download-xlsx`;
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) {
      throw new Error(`Error ${res.status}: no se pudo descargar el archivo XLSX`);
    }

    const blob = await res.blob();
    const downloadUrl = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = downloadUrl;
    a.download = defaultFilename || `Permisos_Entrada_Hinojos_${id}.xlsx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(downloadUrl);
  },

  async enviarEntradaEmail(id: string, destinatariosOverride?: string): Promise<{
    success: boolean;
    remesa: EntradaRemesa;
    sendResult: any;
  }> {
    return apiClient.request(`/api/entradas/${id}/enviar-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ destinatariosOverride }),
      timeoutMs: 60000,
    });
  },

  async uploadGuiaTraslado(
    file: File,
    metadata: {
      animalId?: string;
      remesaId?: string;
      campana?: string;
      personaEntradaId?: string;
      faena?: string;
      plazaNumero?: string;
      chip?: string;
    }
  ): Promise<{
    success: boolean;
    documentId: string;
    documentName: string;
    documentUrl: string;
    size: string;
  }> {
    return this.uploadFileDirectToR2(
      '/api/entradas/upload-guia/presign',
      '/api/entradas/upload-guia/confirm',
      file,
      metadata
    );
  },

  async cleanupGuiaTraslado(params: {
    guiaArchivoUrl: string;
    guiaDocumentoId?: string;
    animalId?: string | null;
  }): Promise<{ success: boolean; deleted: boolean }> {
    return apiClient.request('/api/entradas/cleanup-guia', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
  },

  async getAnimalEntradas(animalId: string): Promise<any[]> {
    return apiClient.request<any[]>(`/api/entradas/animal/${animalId}`);
  },

  // 15. Configuración SMTP
  async getSmtpConfig(): Promise<SmtpConfig & { hasPass: boolean }> {
    return apiClient.request<SmtpConfig & { hasPass: boolean }>('/api/settings/smtp');
  },

  async saveSmtpConfig(config: Partial<SmtpConfig>): Promise<{ success: boolean }> {
    return apiClient.request<{ success: boolean }>('/api/settings/smtp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    });
  },

  async testSmtpConfig(config: Partial<SmtpConfig> & { testRecipient?: string }): Promise<any> {
    return apiClient.request('/api/settings/smtp-test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    });
  },

  // 16. Módulo aislado PIGGAN
  async getPigganAiConfig(): Promise<PigganAiConfig & { hasApiKey: boolean }> {
    return apiClient.request<PigganAiConfig & { hasApiKey: boolean }>('/api/piggan/ai-config');
  },

  async savePigganAiConfig(config: Partial<PigganAiConfig>): Promise<{ success: boolean }> {
    return apiClient.request<{ success: boolean }>('/api/piggan/ai-config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    });
  },

  async testPigganAiConfig(config?: Partial<PigganAiConfig>): Promise<{
    success: boolean;
    message: string;
    latencyMs: number;
    provider: string;
    model: string;
  }> {
    return apiClient.request('/api/piggan/ai-test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config || {}),
      timeoutMs: 60000,
    });
  },

  async extractPigganBatch(payload: {
    especie: AnimalType;
    pages: Array<{ pageNumber: number; text: string; imageBase64?: string }>;
    batchIndex: number;
    totalBatches: number;
  }): Promise<{
    animals: PigganAnimalRecord[];
    fechaDocumento?: string;
    explotacionCodigo?: string;
    advertencias: string[];
  }> {
    return apiClient.request(
      '/api/piggan/extract-batch',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        timeoutMs: 95000,
      },
      1
    );
  },

  async getPigganData(): Promise<{
    equino: { meta: PigganImportMeta | null; animals: PigganAnimalRecord[] };
    bovino: { meta: PigganImportMeta | null; animals: PigganAnimalRecord[] };
  }> {
    return apiClient.request('/api/piggan/data');
  },

  async getPigganLookupRecords(especie: AnimalType): Promise<{
    meta: Pick<PigganImportMeta, 'especie' | 'archivoNombre' | 'fechaImportacion' | 'fechaDocumento' | 'totalRegistros'> | null;
    animals: PigganAnimalRecord[];
  }> {
    return apiClient.request(`/api/piggan/records?especie=${encodeURIComponent(especie)}`);
  },

  async savePigganSnapshot(
    meta: Partial<PigganImportMeta> & { especie: AnimalType; archivoNombre: string },
    animals: PigganAnimalRecord[]
  ): Promise<{
    success: boolean;
    snapshot: { meta: PigganImportMeta | null; animals: PigganAnimalRecord[] };
  }> {
    return apiClient.request('/api/piggan/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ meta, animals }),
      timeoutMs: 60000,
    });
  },

  async clearPigganSnapshot(especie: AnimalType): Promise<{ success: boolean }> {
    return apiClient.request(`/api/piggan/${especie}`, {
      method: 'DELETE',
    });
  },

  async chatPiggan(payload: {
    contextText: string;
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  }): Promise<{ reply: string; provider: string; model: string }> {
    return apiClient.request(
      '/api/piggan/chat',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        timeoutMs: 90000,
      },
      1
    );
  },
};
