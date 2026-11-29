import path from 'node:path';
import { supabase, DOCUMENTS_BUCKET } from '../server/supabaseClient.js';
import {
  headR2Object,
  uploadToR2,
  listR2Objects,
  verifyR2Connection,
  R2_BUCKET_NAME,
} from '../server/r2Client.js';

function inferMime(filename: string, fallback?: string): string {
  if (fallback && fallback !== 'application/octet-stream') return fallback;
  const lower = filename.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.ods')) return 'application/vnd.oasis.opendocument.spreadsheet';
  return 'application/octet-stream';
}

function extensionForMime(mime: string): string {
  if (mime === 'application/pdf') return '.pdf';
  if (mime === 'image/png') return '.png';
  if (mime === 'image/jpeg') return '.jpg';
  return '';
}

async function migrateSupabaseBucket() {
  console.log(`\n1. Listando objetos en Supabase Storage (${DOCUMENTS_BUCKET})...`);
  let offset = 0;
  const limit = 100;
  let totalFound = 0;
  let uploaded = 0;
  let skipped = 0;

  while (true) {
    const { data, error } = await supabase.storage
      .from(DOCUMENTS_BUCKET)
      .list('', { limit, offset, sortBy: { column: 'name', order: 'asc' } });

    if (error) {
      throw new Error(`Error listando bucket Supabase: ${error.message}`);
    }
    if (!data || data.length === 0) break;

    for (const item of data) {
      if (!item.name || item.id === null) continue;
      totalFound++;

      const expectedSize = item.metadata?.size ?? 0;
      const existing = await headR2Object(item.name);
      if (existing && (expectedSize === 0 || existing.contentLength === expectedSize)) {
        skipped++;
        console.log(`  [SKIP] ${item.name} ya existe en R2 (${existing.contentLength} bytes)`);
        continue;
      }

      const { data: blob, error: dlErr } = await supabase.storage
        .from(DOCUMENTS_BUCKET)
        .download(item.name);

      if (dlErr || !blob) {
        console.warn(`  [WARN] No se pudo descargar ${item.name}:`, dlErr?.message);
        continue;
      }

      const buffer = Buffer.from(await blob.arrayBuffer());
      const contentType = inferMime(item.name, item.metadata?.mimetype || blob.type);
      await uploadToR2(item.name, buffer, contentType);
      uploaded++;
      console.log(`  [OK]   ${item.name} -> R2 (${buffer.length} bytes, ${contentType})`);
    }

    if (data.length < limit) break;
    offset += limit;
  }

  return { totalFound, uploaded, skipped };
}

async function migrateBase64AnimalDocuments() {
  console.log('\n2. Buscando documentos Base64 (fileData) en tabla animals...');
  const { data: rows, error } = await supabase
    .from('animals')
    .select('id, plaza_numero, documentos_json');

  if (error) {
    throw new Error(`Error consultando animals: ${error.message}`);
  }

  let animalsUpdated = 0;
  let docsMigrated = 0;

  for (const row of rows || []) {
    const docs: any[] = row.documentos_json
      ? typeof row.documentos_json === 'string'
        ? JSON.parse(row.documentos_json)
        : row.documentos_json
      : [];

    if (!Array.isArray(docs) || docs.length === 0) continue;

    let changed = false;
    const updatedDocs = [];

    for (const doc of docs) {
      if (doc && typeof doc.fileData === 'string' && doc.fileData.startsWith('data:')) {
        const match = doc.fileData.match(/^data:([^;]+);base64,(.+)$/);
        if (match) {
          const mimeType = match[1];
          const buffer = Buffer.from(match[2], 'base64');
          const safeAnimal = String(row.id).replace(/[^a-zA-Z0-9._-]/g, '_');
          const baseName = path.basename(doc.nombre || `documento${extensionForMime(mimeType)}`);
          const cleanName = baseName.replace(/[^a-zA-Z0-9._-]/g, '_');
          const key = `${safeAnimal}_${Date.now()}_${cleanName}`;

          await uploadToR2(key, buffer, mimeType);
          const { fileData: _removed, ...rest } = doc;
          updatedDocs.push({
            ...rest,
            url: `/uploads/documents/${key}`,
          });
          changed = true;
          docsMigrated++;
          console.log(`  [B64->R2] Animal ${row.plaza_numero || row.id}: ${doc.nombre} -> ${key} (${buffer.length} bytes)`);
          continue;
        }
      }
      updatedDocs.push(doc);
    }

    if (changed) {
      const { error: upErr } = await supabase
        .from('animals')
        .update({
          documentos_json: JSON.stringify(updatedDocs),
          actualizado_en: new Date().toISOString(),
        })
        .eq('id', row.id);

      if (upErr) {
        console.warn(`  [WARN] Error actualizando animal ${row.id}:`, upErr.message);
      } else {
        animalsUpdated++;
      }
    }
  }

  return { animalsUpdated, docsMigrated };
}

async function main() {
  console.log(`Iniciando migración de almacenamiento a Cloudflare R2 (${R2_BUCKET_NAME})...`);
  await verifyR2Connection();

  const bucketRes = await migrateSupabaseBucket();
  const base64Res = await migrateBase64AnimalDocuments();

  const r2Objects = await listR2Objects();
  const totalBytes = r2Objects.reduce((acc, o) => acc + o.size, 0);

  console.log('\n--- RESUMEN FINAL DE MIGRACIÓN A R2 ---');
  console.log('Bucket Supabase:', bucketRes);
  console.log('Base64 en PostgreSQL:', base64Res);
  console.log(`Objetos totales en R2 (${R2_BUCKET_NAME}): ${r2Objects.length} (${totalBytes} bytes)`);
}

main().catch((err) => {
  console.error('Error fatal en migración:', err);
  process.exit(1);
});
