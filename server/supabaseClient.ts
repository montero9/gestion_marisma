import { createClient, SupabaseClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';

dotenv.config();

const SUPABASE_URL = (process.env.SUPABASE_URL || '').trim();
const SUPABASE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

if (!SUPABASE_URL || !SUPABASE_KEY) {
  const msg = '[SUPABASE] SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY deben estar configuradas en las variables de entorno.';
  if (process.env.NODE_ENV === 'production') {
    throw new Error(`[SEGURIDAD CRÍTICA] ${msg}`);
  }
  console.warn(`ADVERTENCIA: ${msg}`);
}

export const supabase: SupabaseClient = createClient(
  SUPABASE_URL || 'https://missing-supabase-url.invalid',
  SUPABASE_KEY || 'missing-key',
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  }
);

export const DOCUMENTS_BUCKET = 'marisma-documents';
