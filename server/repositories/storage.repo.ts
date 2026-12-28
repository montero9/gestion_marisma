import fs from 'node:fs';
import path from 'node:path';
import { supabase } from '../supabaseClient.js';
import {
  uploadToR2,
  downloadFromR2,
  downloadRangeFromR2,
  headR2Object,
  deleteFromR2,
  deleteManyFromR2,
  listR2Objects,
  getPresignedUploadUrl as createR2PresignedUploadUrl,
  getPresignedDownloadUrl as createR2PresignedDownloadUrl,
} from '../r2Client.js';
import { escapeLikePattern, extractStorageFilename } from './helpers.js';

export const storageRepo = {
  // 10. ALMACENAMIENTO DE DOCUMENTOS (CLOUDFLARE R2)
  async uploadDocument(filename: string, buffer: Buffer, mimeType: string) {
    await uploadToR2(filename, buffer, mimeType);
    return { key: filename };
  },

  async downloadDocument(
    filename: string
  ): Promise<{ data: Buffer | null; contentType?: string; error: any }> {
    try {
      const result = await downloadFromR2(filename);
      if (!result) return { data: null, error: new Error('Documento no encontrado en R2') };
      return { data: result.buffer, contentType: result.contentType, error: null };
    } catch (error: any) {
      return { data: null, error };
    }
  },

  async downloadDocumentRange(filename: string, start: number, end: number): Promise<Buffer | null> {
    return await downloadRangeFromR2(filename, start, end);
  },

  async headDocument(filename: string) {
    return await headR2Object(filename);
  },

  async getPresignedUploadUrl(
    filename: string,
    mimeType: string,
    expiresIn = 300,
    contentLength?: number
  ): Promise<string> {
    return await createR2PresignedUploadUrl(filename, mimeType, expiresIn, contentLength);
  },

  async getPresignedDownloadUrl(
    filename: string,
    options: { expiresIn?: number; downloadFilename?: string; contentType?: string } = {}
  ): Promise<string> {
    return await createR2PresignedDownloadUrl(filename, options);
  },

  async listDocuments(prefix?: string) {
    return await listR2Objects(prefix);
  },

  async deleteDocument(filename: string) {
    await deleteFromR2(filename);
    return { key: filename };
  },

  async deleteDocuments(filenames: string[]) {
    if (!filenames || filenames.length === 0) return;
    await deleteManyFromR2(filenames);
  },


  async isDocumentFileReferenced(
    filename: string,
    options: { excludeAnimalId?: string; excludeStallionId?: string; excludeRemesaId?: string } = {}
  ): Promise<boolean> {
    const cleanFilename = extractStorageFilename(filename);
    if (!cleanFilename) return false;

    const escapedFilename = escapeLikePattern(cleanFilename);
    const [animalRes, stallionRes, entradaRes] = await Promise.all([
      supabase.from('animals').select('id').ilike('documentos_json', `%${escapedFilename}%`),
      supabase.from('stallions').select('id').ilike('documentos_json', `%${escapedFilename}%`),
      supabase.from('entradas_animales').select('remesa_id').ilike('guia_archivo_url', `%${escapedFilename}%`),
    ]);

    if ((animalRes.data || []).some((r: any) => r?.id && r.id !== options.excludeAnimalId)) {
      return true;
    }
    if ((stallionRes.data || []).some((r: any) => r?.id && r.id !== options.excludeStallionId)) {
      return true;
    }
    if ((entradaRes.data || []).some((r: any) => r?.remesa_id && r.remesa_id !== options.excludeRemesaId)) {
      return true;
    }
    return false;
  },

  async deleteDocumentIfUnreferenced(
    filenameOrUrl: string,
    options: { excludeAnimalId?: string; excludeStallionId?: string; excludeRemesaId?: string } = {}
  ): Promise<boolean> {
    const safeFilename = extractStorageFilename(filenameOrUrl);
    if (!safeFilename) return false;

    const stillReferenced = await storageRepo.isDocumentFileReferenced(safeFilename, options);
    if (stillReferenced) {
      return false;
    }

    try {
      await deleteFromR2(safeFilename);
    } catch (err: any) {
      console.warn(`[deleteDocumentIfUnreferenced] Aviso borrando R2 ${safeFilename}:`, err.message);
    }

    try {
      const localPath = path.resolve(process.cwd(), 'uploads', 'documents', safeFilename);
      if (fs.existsSync(localPath)) {
        fs.unlinkSync(localPath);
      }
    } catch {}

    return true;
  },

  async cleanupEntityDocuments(
    id: string,
    documentos?: Array<{ url?: string }>,
    entityType: 'ANIMAL' | 'STALLION' = 'ANIMAL'
  ): Promise<void> {
    try {
      const candidateFiles = new Set<string>();

      if (Array.isArray(documentos)) {
        for (const doc of documentos) {
          const clean = extractStorageFilename(doc?.url);
          if (clean) candidateFiles.add(clean);
        }
      }

      try {
        const matchedFiles = await listR2Objects(`${id}_`);
        for (const f of matchedFiles) {
          if (f.key) candidateFiles.add(f.key);
        }
      } catch (err: any) {
        console.warn(`Error listando archivos asociados a ${id}:`, err.message);
      }

      const filesToDelete: string[] = [];
      const refOpts = entityType === 'STALLION' ? { excludeStallionId: id } : { excludeAnimalId: id };
      for (const file of candidateFiles) {
        const usedElsewhere = await storageRepo.isDocumentFileReferenced(file, refOpts);
        if (!usedElsewhere) {
          filesToDelete.push(file);
        }
      }

      if (filesToDelete.length > 0) {
        await storageRepo.deleteDocuments(filesToDelete);
      }

      const localDocsDir = path.resolve(process.cwd(), 'uploads', 'documents');
      for (const filename of filesToDelete) {
        const localPath = path.join(localDocsDir, filename);
        if (fs.existsSync(localPath)) {
          try {
            fs.unlinkSync(localPath);
          } catch {}
        }
      }
    } catch (cleanErr: any) {
      console.warn(`Error limpiando archivos de ${id}:`, cleanErr.message);
    }
  },

};
