-- ==============================================================================
-- GESTIÓN GANADERA MARISMA DE HINOJOS - ESQUEMA SUPABASE POSTGRESQL
-- ==============================================================================

-- 1. TABLA: campaigns (Campañas ganaderas)
CREATE TABLE IF NOT EXISTS campaigns (
  nombre TEXT PRIMARY KEY,
  activa INTEGER DEFAULT 0,
  creado_en TEXT,
  saneamiento1_fecha TEXT,
  saneamiento2_fecha TEXT
);

-- 2. TABLA: associations (Asociaciones ganaderas)
CREATE TABLE IF NOT EXISTS associations (
  id TEXT PRIMARY KEY,
  nombre TEXT NOT NULL,
  cif TEXT NOT NULL,
  creado_en TEXT
);

-- 3. TABLA: owners (Propietarios / Ganaderos)
CREATE TABLE IF NOT EXISTS owners (
  id TEXT PRIMARY KEY,
  campana TEXT DEFAULT '2025-2026',
  nombre_completo TEXT NOT NULL,
  dni_cif TEXT NOT NULL,
  telefono TEXT,
  email TEXT,
  direccion TEXT,
  municipio TEXT,
  codigo_rega TEXT,
  asociacion TEXT,
  notas TEXT
);

-- 4. TABLA: stallions (Sementales autorizados)
CREATE TABLE IF NOT EXISTS stallions (
  id TEXT PRIMARY KEY,
  tipo TEXT NOT NULL,
  campana TEXT NOT NULL,
  plaza_numero TEXT,
  nombre TEXT NOT NULL,
  identificacion_chip TEXT,
  ueln TEXT,
  propietario TEXT NOT NULL,
  owner_id TEXT REFERENCES owners(id) ON DELETE SET NULL,
  fecha_nacimiento TEXT,
  capa TEXT,
  estado_aprobacion TEXT DEFAULT 'AUTORIZADO',
  estado_presencia TEXT DEFAULT 'DENTRO',
  fecha_entrada_marisma TEXT,
  fecha_salida_marisma TEXT,
  numero_yeguas_cubiertas INTEGER DEFAULT 0,
  zona_marisma TEXT,
  observaciones TEXT,
  documentos_json TEXT,
  anotaciones_json TEXT,
  saneamiento1 INTEGER NOT NULL DEFAULT 0,
  saneamiento2 INTEGER NOT NULL DEFAULT 0
);

-- 5. TABLA: animals (Censo oficial de animales / Plazas)
CREATE TABLE IF NOT EXISTS animals (
  id TEXT PRIMARY KEY,
  tipo TEXT NOT NULL,
  campana TEXT NOT NULL,
  plaza_numero TEXT NOT NULL,
  propietario TEXT NOT NULL,
  owner_id TEXT REFERENCES owners(id) ON DELETE SET NULL,
  finca TEXT DEFAULT 'HINOJOS',
  identificacion1 TEXT,
  identificacion2 TEXT,
  nombre_animal TEXT NOT NULL,
  sexo TEXT NOT NULL,
  fecha_nacimiento TEXT,
  capa TEXT NOT NULL,
  fecha_ultima_revision TEXT,
  estado_presencia TEXT NOT NULL,
  fecha_entrada_marisma TEXT,
  fecha_salida_marisma TEXT,
  es_semental INTEGER DEFAULT 0,
  es_plaza_vacante INTEGER DEFAULT 0,
  animal_anterior_id TEXT,
  rastra_json TEXT,
  documentos_json TEXT,
  anotaciones_json TEXT,
  saneamiento1 INTEGER NOT NULL DEFAULT 0,
  saneamiento2 INTEGER NOT NULL DEFAULT 0,
  creado_en TEXT,
  actualizado_en TEXT
);

-- 6. TABLA: movements (Libro oficial de movimientos)
CREATE TABLE IF NOT EXISTS movements (
  id TEXT PRIMARY KEY,
  animal_id TEXT NOT NULL,
  campana TEXT,
  identificacion1 TEXT,
  tipo_animal TEXT NOT NULL,
  plaza_numero TEXT NOT NULL,
  nombre_animal TEXT,
  propietario TEXT NOT NULL,
  tipo_movimiento TEXT NOT NULL,
  fecha TEXT NOT NULL,
  motivo TEXT NOT NULL,
  numero_guia TEXT,
  guarda_responsable TEXT,
  observaciones TEXT,
  liberar_plaza INTEGER DEFAULT 0
);

-- 7. TABLA: users (Usuarios del sistema municipal)
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  nombre_completo TEXT NOT NULL,
  rol TEXT NOT NULL CHECK (rol IN ('ADMINISTRADOR', 'CONSULTA')),
  cargo TEXT,
  email TEXT,
  avatar_initials TEXT,
  activo INTEGER DEFAULT 1,
  password_hash TEXT,
  campana_activa TEXT DEFAULT '2025-2026',
  token_version INTEGER NOT NULL DEFAULT 1
);

-- 8. TABLA: settings (Configuraciones del sistema)
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

-- 9. TABLA: audit_logs (Trazabilidad y auditoría municipal)
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  fecha TEXT NOT NULL,
  usuario_id TEXT,
  usuario_nombre TEXT NOT NULL,
  usuario_rol TEXT NOT NULL,
  accion TEXT NOT NULL,
  entidad TEXT NOT NULL,
  entidad_id TEXT,
  detalles_json TEXT,
  ip TEXT
);

-- 10. TABLA: entradas_remesas (Comunicaciones oficiales a Doñana)
CREATE TABLE IF NOT EXISTS entradas_remesas (
  id TEXT PRIMARY KEY,
  campana TEXT NOT NULL DEFAULT '2025-2026',
  tipo_remesa TEXT NOT NULL DEFAULT 'ORDINARIA',
  titulo_oficial TEXT NOT NULL,
  fechas_json TEXT NOT NULL,
  dias_texto TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'BORRADOR',
  archivo_ods_nombre TEXT,
  archivo_ods_url TEXT,
  fecha_envio_email TEXT,
  destinatarios_email TEXT,
  observaciones_generales TEXT,
  creado_por_usuario_id TEXT,
  creado_por_nombre TEXT,
  creado_en TEXT NOT NULL,
  actualizado_en TEXT NOT NULL
);

-- 11. TABLA: entradas_personas (Personas autorizadas por día)
CREATE TABLE IF NOT EXISTS entradas_personas (
  id TEXT PRIMARY KEY,
  remesa_id TEXT NOT NULL REFERENCES entradas_remesas(id) ON DELETE CASCADE,
  dia_semana TEXT NOT NULL,
  fecha TEXT NOT NULL,
  es_titular INTEGER NOT NULL DEFAULT 1,
  titular_id TEXT,
  dni TEXT,
  nombre_apellidos TEXT NOT NULL,
  owner_id TEXT,
  faena TEXT NOT NULL,
  finca TEXT NOT NULL DEFAULT 'MARISMA DE HINOJOS',
  matriculas TEXT,
  telefono TEXT,
  observaciones_raw TEXT,
  orden_fila INTEGER NOT NULL DEFAULT 0
);

-- 12. TABLA: entradas_animales (Equinos autorizados para soltar/recoger)
CREATE TABLE IF NOT EXISTS entradas_animales (
  id TEXT PRIMARY KEY,
  remesa_id TEXT NOT NULL REFERENCES entradas_remesas(id) ON DELETE CASCADE,
  persona_entrada_id TEXT NOT NULL REFERENCES entradas_personas(id) ON DELETE CASCADE,
  animal_id TEXT,
  es_manual INTEGER NOT NULL DEFAULT 0,
  plaza_numero TEXT NOT NULL,
  identificacion_chip TEXT NOT NULL,
  nombre_animal TEXT,
  propietario_nombre TEXT,
  faena TEXT NOT NULL,
  guia_documento_id TEXT,
  guia_archivo_url TEXT,
  guia_archivo_nombre TEXT,
  creado_en TEXT NOT NULL
);

-- 13. TABLA: piggan_imports (Foto vigente por especie del módulo aislado PIGGAN)
CREATE TABLE IF NOT EXISTS piggan_imports (
  especie TEXT PRIMARY KEY CHECK (especie IN ('EQUINO', 'BOVINO')),
  archivo_nombre TEXT NOT NULL,
  fecha_importacion TEXT NOT NULL,
  fecha_documento TEXT,
  explotacion_codigo TEXT,
  total_registros INTEGER NOT NULL DEFAULT 0,
  total_paginas INTEGER NOT NULL DEFAULT 0,
  proveedor_ia TEXT,
  modelo_ia TEXT,
  usuario_nombre TEXT,
  resumen_json TEXT,
  actualizado_en TEXT NOT NULL
);

-- 14. TABLA: piggan_animals (Registros extraídos por IA de los PDFs de PIGGAN)
CREATE TABLE IF NOT EXISTS piggan_animals (
  id TEXT PRIMARY KEY,
  especie TEXT NOT NULL CHECK (especie IN ('EQUINO', 'BOVINO')) REFERENCES piggan_imports(especie) ON DELETE CASCADE,
  numero_fila INTEGER NOT NULL DEFAULT 0,
  pagina_pdf INTEGER NOT NULL DEFAULT 1,
  identificador_principal TEXT NOT NULL DEFAULT '',
  identificador_secundario TEXT NOT NULL DEFAULT '',
  nombre TEXT NOT NULL DEFAULT '',
  especie_texto TEXT,
  morfotipo TEXT,
  sexo TEXT,
  fecha_nacimiento TEXT,
  capa TEXT,
  estado_actual TEXT,
  origen TEXT,
  explotacion_nacimiento TEXT,
  fecha_entrada_explotacion TEXT,
  fecha_identificacion TEXT,
  madre TEXT,
  propietario_dni_cif TEXT NOT NULL DEFAULT '',
  propietario_nombre TEXT NOT NULL DEFAULT '',
  vacunado_lengua_azul INTEGER DEFAULT 0,
  fecha_vacunacion_lengua_azul TEXT,
  baja_animal TEXT,
  paises_engorde TEXT,
  fecha_expedicion_dib TEXT,
  alertas_json TEXT,
  extra_json TEXT
);

-- Índices de alto rendimiento e integridad
CREATE INDEX IF NOT EXISTS idx_animals_campana ON animals(campana);
CREATE INDEX IF NOT EXISTS idx_animals_propietario ON animals(propietario);
CREATE INDEX IF NOT EXISTS idx_animals_owner_id ON animals(owner_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_animals_campana_plaza
  ON animals (campana, UPPER(TRIM(plaza_numero)))
  WHERE TRIM(COALESCE(plaza_numero, '')) <> '';
CREATE INDEX IF NOT EXISTS idx_stallions_campana ON stallions(campana);
CREATE INDEX IF NOT EXISTS idx_stallions_owner_id ON stallions(owner_id);
CREATE INDEX IF NOT EXISTS idx_movements_animal_id ON movements(animal_id);
CREATE INDEX IF NOT EXISTS idx_movements_campana ON movements(campana);
CREATE INDEX IF NOT EXISTS idx_owners_campana ON owners(campana);
CREATE INDEX IF NOT EXISTS idx_audit_fecha ON audit_logs(fecha);
CREATE INDEX IF NOT EXISTS idx_entradas_remesas_campana ON entradas_remesas(campana);
CREATE INDEX IF NOT EXISTS idx_entradas_personas_remesa ON entradas_personas(remesa_id);
CREATE INDEX IF NOT EXISTS idx_entradas_animales_animal ON entradas_animales(animal_id);
CREATE INDEX IF NOT EXISTS idx_entradas_animales_remesa ON entradas_animales(remesa_id);
CREATE INDEX IF NOT EXISTS idx_piggan_animals_especie ON piggan_animals(especie);
CREATE INDEX IF NOT EXISTS idx_piggan_animals_ident1 ON piggan_animals(identificador_principal);
CREATE INDEX IF NOT EXISTS idx_piggan_animals_dni ON piggan_animals(propietario_dni_cif);

-- Inmutabilidad de la auditoría con retención automática de los 30 registros más recientes
CREATE OR REPLACE FUNCTION public.audit_logs_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('marisma.allow_audit_prune', true) = '1' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Los registros de auditoria son inmutables';
END;
$$;

CREATE OR REPLACE FUNCTION public.prune_audit_logs_to_30()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  PERFORM set_config('marisma.allow_audit_prune', '1', true);
  DELETE FROM public.audit_logs
  WHERE id NOT IN (
    SELECT id
    FROM public.audit_logs
    ORDER BY fecha DESC, id DESC
    LIMIT 30
  );
  PERFORM set_config('marisma.allow_audit_prune', '0', true);
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.prune_audit_logs_to_30() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS audit_logs_no_update ON audit_logs;
CREATE TRIGGER audit_logs_no_update
BEFORE UPDATE ON audit_logs
FOR EACH ROW
EXECUTE FUNCTION public.audit_logs_immutable();

DROP TRIGGER IF EXISTS audit_logs_no_delete ON audit_logs;
CREATE TRIGGER audit_logs_no_delete
BEFORE DELETE ON audit_logs
FOR EACH ROW
EXECUTE FUNCTION public.audit_logs_immutable();

DROP TRIGGER IF EXISTS audit_logs_prune_to_30 ON audit_logs;
CREATE TRIGGER audit_logs_prune_to_30
AFTER INSERT ON audit_logs
FOR EACH STATEMENT
EXECUTE FUNCTION public.prune_audit_logs_to_30();

-- Habilitar RLS en todas las tablas para proteger contra accesos no autorizados/anónimos vía API pública
ALTER TABLE campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE associations ENABLE ROW LEVEL SECURITY;
ALTER TABLE owners ENABLE ROW LEVEL SECURITY;
ALTER TABLE stallions ENABLE ROW LEVEL SECURITY;
ALTER TABLE animals ENABLE ROW LEVEL SECURITY;
ALTER TABLE movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE entradas_remesas ENABLE ROW LEVEL SECURITY;
ALTER TABLE entradas_personas ENABLE ROW LEVEL SECURITY;
ALTER TABLE entradas_animales ENABLE ROW LEVEL SECURITY;
ALTER TABLE piggan_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE piggan_animals ENABLE ROW LEVEL SECURITY;

-- 15. TABLA: login_attempts (Control persistente de intentos fallidos de acceso)
CREATE TABLE IF NOT EXISTS login_attempts (
  attempt_key TEXT PRIMARY KEY,
  failed_count INTEGER NOT NULL DEFAULT 0,
  window_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  blocked_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_login_attempts_updated_at ON login_attempts(updated_at);
ALTER TABLE login_attempts ENABLE ROW LEVEL SECURITY;

-- ==============================================================================
-- FUNCIONES RPC TRANSACCIONALES (SOLO service_role)
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.rpc_swap_animal_plazas(
  p_animal_a_id TEXT,
  p_animal_b_id TEXT,
  p_anotaciones_a TEXT,
  p_anotaciones_b TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_a public.animals%ROWTYPE;
  v_b public.animals%ROWTYPE;
  v_plaza_a TEXT;
  v_prop_a TEXT;
  v_owner_a TEXT;
  v_plaza_b TEXT;
  v_prop_b TEXT;
  v_owner_b TEXT;
  v_now TEXT := to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
BEGIN
  IF p_animal_a_id IS NULL OR p_animal_b_id IS NULL OR p_animal_a_id = p_animal_b_id THEN
    RAISE EXCEPTION 'Se requieren dos animales distintos para permutar plazas';
  END IF;

  PERFORM 1
  FROM public.animals
  WHERE id IN (p_animal_a_id, p_animal_b_id)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_a FROM public.animals WHERE id = p_animal_a_id;
  SELECT * INTO v_b FROM public.animals WHERE id = p_animal_b_id;

  IF v_a.id IS NULL OR v_b.id IS NULL THEN
    RAISE EXCEPTION 'Uno o ambos animales no existen';
  END IF;

  IF v_a.campana <> v_b.campana THEN
    RAISE EXCEPTION 'No se pueden permutar plazas entre campanas distintas';
  END IF;

  IF v_a.tipo <> v_b.tipo THEN
    RAISE EXCEPTION 'No se pueden permutar plazas entre especies distintas';
  END IF;

  v_plaza_a := v_a.plaza_numero;
  v_prop_a := v_a.propietario;
  v_owner_a := v_a.owner_id;

  v_plaza_b := v_b.plaza_numero;
  v_prop_b := v_b.propietario;
  v_owner_b := v_b.owner_id;

  UPDATE public.animals
  SET plaza_numero = '__TMP_SWAP__' || p_animal_a_id,
      actualizado_en = v_now
  WHERE id = p_animal_a_id;

  UPDATE public.animals
  SET plaza_numero = UPPER(TRIM(v_plaza_a)),
      propietario = v_prop_a,
      owner_id = v_owner_a,
      anotaciones_json = COALESCE(p_anotaciones_b, anotaciones_json),
      actualizado_en = v_now
  WHERE id = p_animal_b_id
  RETURNING * INTO v_b;

  UPDATE public.animals
  SET plaza_numero = UPPER(TRIM(v_plaza_b)),
      propietario = v_prop_b,
      owner_id = v_owner_b,
      anotaciones_json = COALESCE(p_anotaciones_a, anotaciones_json),
      actualizado_en = v_now
  WHERE id = p_animal_a_id
  RETURNING * INTO v_a;

  RETURN jsonb_build_object(
    'animalA', to_jsonb(v_a),
    'animalB', to_jsonb(v_b)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_swap_animal_plazas(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_swap_animal_plazas(TEXT, TEXT, TEXT, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.rpc_reorder_animal_plazas(
  p_campana TEXT,
  p_delete_id TEXT,
  p_updates JSONB,
  p_insert_animal JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_now TEXT := to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  v_elem JSONB;
  v_count INTEGER := 0;
  v_created public.animals%ROWTYPE;
  v_created_json JSONB := NULL;
  v_owner_id TEXT;
BEGIN
  IF p_campana IS NULL OR TRIM(p_campana) = '' THEN
    RAISE EXCEPTION 'La campana es obligatoria para reordenar plazas';
  END IF;

  PERFORM 1
  FROM public.animals
  WHERE campana = p_campana
  ORDER BY id
  FOR UPDATE;

  IF p_delete_id IS NOT NULL AND TRIM(p_delete_id) <> '' THEN
    DELETE FROM public.animals
    WHERE id = p_delete_id AND campana = p_campana;
  END IF;

  FOR v_elem IN
    SELECT value FROM jsonb_array_elements(COALESCE(p_updates, '[]'::jsonb))
  LOOP
    UPDATE public.animals
    SET plaza_numero = '__TMP_REORDER__' || (v_elem->>'id'),
        actualizado_en = v_now
    WHERE id = (v_elem->>'id') AND campana = p_campana;
  END LOOP;

  FOR v_elem IN
    SELECT value FROM jsonb_array_elements(COALESCE(p_updates, '[]'::jsonb))
  LOOP
    UPDATE public.animals
    SET plaza_numero = UPPER(TRIM(v_elem->>'plazaNumero')),
        anotaciones_json = COALESCE(v_elem->>'anotacionesJson', anotaciones_json),
        actualizado_en = v_now
    WHERE id = (v_elem->>'id') AND campana = p_campana;

    IF FOUND THEN
      v_count := v_count + 1;
    END IF;
  END LOOP;

  IF p_insert_animal IS NOT NULL AND jsonb_typeof(p_insert_animal) = 'object' THEN
    v_owner_id := NULLIF(TRIM(COALESCE(p_insert_animal->>'owner_id', '')), '');
    IF v_owner_id IS NULL THEN
      SELECT id INTO v_owner_id
      FROM public.owners
      WHERE campana = p_campana
        AND UPPER(TRIM(nombre_completo)) = UPPER(TRIM(COALESCE(p_insert_animal->>'propietario', '')))
      LIMIT 1;
    END IF;

    INSERT INTO public.animals (
      id, tipo, campana, plaza_numero, propietario, owner_id, finca,
      identificacion1, identificacion2, nombre_animal, sexo, fecha_nacimiento,
      capa, fecha_ultima_revision, estado_presencia, fecha_entrada_marisma,
      fecha_salida_marisma, es_semental, es_plaza_vacante, animal_anterior_id,
      rastra_json, documentos_json, anotaciones_json, creado_en, actualizado_en
    ) VALUES (
      p_insert_animal->>'id',
      p_insert_animal->>'tipo',
      p_campana,
      UPPER(TRIM(p_insert_animal->>'plaza_numero')),
      UPPER(TRIM(COALESCE(p_insert_animal->>'propietario', ''))),
      v_owner_id,
      COALESCE(NULLIF(UPPER(TRIM(COALESCE(p_insert_animal->>'finca', ''))), ''), 'HINOJOS'),
      UPPER(TRIM(COALESCE(p_insert_animal->>'identificacion1', ''))),
      UPPER(TRIM(COALESCE(p_insert_animal->>'identificacion2', ''))),
      CASE WHEN p_insert_animal->>'tipo' = 'BOVINO' THEN '' ELSE UPPER(TRIM(COALESCE(p_insert_animal->>'nombre_animal', ''))) END,
      COALESCE(NULLIF(p_insert_animal->>'sexo', ''), 'H'),
      UPPER(TRIM(COALESCE(p_insert_animal->>'fecha_nacimiento', ''))),
      COALESCE(UPPER(TRIM(COALESCE(p_insert_animal->>'capa', ''))), ''),
      NULLIF(UPPER(TRIM(COALESCE(p_insert_animal->>'fecha_ultima_revision', ''))), ''),
      COALESCE(NULLIF(p_insert_animal->>'estado_presencia', ''), 'PLAZA_VACANTE'),
      NULLIF(UPPER(TRIM(COALESCE(p_insert_animal->>'fecha_entrada_marisma', ''))), ''),
      NULLIF(UPPER(TRIM(COALESCE(p_insert_animal->>'fecha_salida_marisma', ''))), ''),
      COALESCE((p_insert_animal->>'es_semental')::integer, 0),
      COALESCE((p_insert_animal->>'es_plaza_vacante')::integer, 0),
      NULLIF(p_insert_animal->>'animal_anterior_id', ''),
      p_insert_animal->>'rastra_json',
      COALESCE(p_insert_animal->>'documentos_json', '[]'),
      COALESCE(p_insert_animal->>'anotaciones_json', '[]'),
      COALESCE(NULLIF(p_insert_animal->>'creado_en', ''), v_now),
      v_now
    )
    RETURNING * INTO v_created;

    v_created_json := to_jsonb(v_created);
  END IF;

  RETURN jsonb_build_object(
    'shiftedCount', v_count,
    'createdSlot', v_created_json
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_reorder_animal_plazas(TEXT, TEXT, JSONB, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_reorder_animal_plazas(TEXT, TEXT, JSONB, JSONB) TO service_role;

CREATE OR REPLACE FUNCTION public.rpc_create_campaign_with_migration(
  p_nombre TEXT,
  p_activa INTEGER,
  p_owners JSONB,
  p_animals JSONB,
  p_stallions JSONB,
  p_set_active_setting BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_now TEXT := to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  v_owners_count INTEGER := 0;
  v_animals_count INTEGER := 0;
  v_stallions_count INTEGER := 0;
BEGIN
  IF p_nombre IS NULL OR TRIM(p_nombre) = '' THEN
    RAISE EXCEPTION 'El nombre de la campana es obligatorio';
  END IF;

  INSERT INTO public.campaigns (nombre, activa, creado_en)
  VALUES (TRIM(p_nombre), COALESCE(p_activa, 0), v_now)
  ON CONFLICT (nombre) DO UPDATE
  SET activa = EXCLUDED.activa;

  IF jsonb_typeof(COALESCE(p_owners, '[]'::jsonb)) = 'array' AND jsonb_array_length(COALESCE(p_owners, '[]'::jsonb)) > 0 THEN
    INSERT INTO public.owners (
      id, campana, nombre_completo, dni_cif, telefono, email, direccion, municipio, codigo_rega, asociacion, notas
    )
    SELECT
      r.id,
      TRIM(p_nombre),
      COALESCE(r.nombre_completo, ''),
      COALESCE(r.dni_cif, ''),
      COALESCE(r.telefono, ''),
      COALESCE(r.email, ''),
      COALESCE(r.direccion, ''),
      COALESCE(NULLIF(r.municipio, ''), 'HINOJOS'),
      COALESCE(r.codigo_rega, ''),
      COALESCE(r.asociacion, ''),
      COALESCE(r.notas, '')
    FROM jsonb_to_recordset(p_owners) AS r(
      id TEXT,
      campana TEXT,
      nombre_completo TEXT,
      dni_cif TEXT,
      telefono TEXT,
      email TEXT,
      direccion TEXT,
      municipio TEXT,
      codigo_rega TEXT,
      asociacion TEXT,
      notas TEXT
    );
    GET DIAGNOSTICS v_owners_count = ROW_COUNT;
  END IF;

  IF jsonb_typeof(COALESCE(p_animals, '[]'::jsonb)) = 'array' AND jsonb_array_length(COALESCE(p_animals, '[]'::jsonb)) > 0 THEN
    INSERT INTO public.animals (
      id, tipo, campana, plaza_numero, propietario, owner_id, finca,
      identificacion1, identificacion2, nombre_animal, sexo, fecha_nacimiento,
      capa, fecha_ultima_revision, estado_presencia, fecha_entrada_marisma,
      fecha_salida_marisma, es_semental, es_plaza_vacante, animal_anterior_id,
      rastra_json, documentos_json, anotaciones_json, creado_en, actualizado_en
    )
    SELECT
      r.id,
      r.tipo,
      TRIM(p_nombre),
      UPPER(TRIM(COALESCE(r.plaza_numero, ''))),
      COALESCE(r.propietario, ''),
      NULLIF(r.owner_id, ''),
      COALESCE(NULLIF(r.finca, ''), 'HINOJOS'),
      COALESCE(r.identificacion1, ''),
      COALESCE(r.identificacion2, ''),
      CASE WHEN r.tipo = 'BOVINO' THEN '' ELSE COALESCE(r.nombre_animal, '') END,
      COALESCE(NULLIF(r.sexo, ''), 'H'),
      COALESCE(r.fecha_nacimiento, ''),
      COALESCE(r.capa, ''),
      NULLIF(r.fecha_ultima_revision, ''),
      COALESCE(NULLIF(r.estado_presencia, ''), 'DENTRO'),
      NULLIF(r.fecha_entrada_marisma, ''),
      NULLIF(r.fecha_salida_marisma, ''),
      COALESCE(r.es_semental, 0),
      COALESCE(r.es_plaza_vacante, 0),
      NULLIF(r.animal_anterior_id, ''),
      r.rastra_json,
      COALESCE(r.documentos_json, '[]'),
      COALESCE(r.anotaciones_json, '[]'),
      COALESCE(NULLIF(r.creado_en, ''), v_now),
      COALESCE(NULLIF(r.actualizado_en, ''), v_now)
    FROM jsonb_to_recordset(p_animals) AS r(
      id TEXT,
      tipo TEXT,
      campana TEXT,
      plaza_numero TEXT,
      propietario TEXT,
      owner_id TEXT,
      finca TEXT,
      identificacion1 TEXT,
      identificacion2 TEXT,
      nombre_animal TEXT,
      sexo TEXT,
      fecha_nacimiento TEXT,
      capa TEXT,
      fecha_ultima_revision TEXT,
      estado_presencia TEXT,
      fecha_entrada_marisma TEXT,
      fecha_salida_marisma TEXT,
      es_semental INTEGER,
      es_plaza_vacante INTEGER,
      animal_anterior_id TEXT,
      rastra_json TEXT,
      documentos_json TEXT,
      anotaciones_json TEXT,
      creado_en TEXT,
      actualizado_en TEXT
    );
    GET DIAGNOSTICS v_animals_count = ROW_COUNT;
  END IF;

  IF jsonb_typeof(COALESCE(p_stallions, '[]'::jsonb)) = 'array' AND jsonb_array_length(COALESCE(p_stallions, '[]'::jsonb)) > 0 THEN
    INSERT INTO public.stallions (
      id, campana, tipo, nombre, plaza_numero, identificacion_chip, ueln,
      propietario, owner_id, fecha_nacimiento, capa, estado_aprobacion,
      estado_presencia, numero_yeguas_cubiertas, zona_marisma, observaciones,
      documentos_json, anotaciones_json
    )
    SELECT
      r.id,
      TRIM(p_nombre),
      r.tipo,
      COALESCE(r.nombre, 'SEMENTAL'),
      COALESCE(r.plaza_numero, ''),
      COALESCE(r.identificacion_chip, ''),
      COALESCE(r.ueln, ''),
      COALESCE(r.propietario, ''),
      NULLIF(r.owner_id, ''),
      COALESCE(r.fecha_nacimiento, ''),
      COALESCE(r.capa, ''),
      COALESCE(NULLIF(r.estado_aprobacion, ''), 'AUTORIZADO'),
      COALESCE(NULLIF(r.estado_presencia, ''), 'DENTRO'),
      COALESCE(r.numero_yeguas_cubiertas, 0),
      COALESCE(r.zona_marisma, ''),
      COALESCE(r.observaciones, ''),
      COALESCE(r.documentos_json, '[]'),
      COALESCE(r.anotaciones_json, '[]')
    FROM jsonb_to_recordset(p_stallions) AS r(
      id TEXT,
      campana TEXT,
      tipo TEXT,
      nombre TEXT,
      plaza_numero TEXT,
      identificacion_chip TEXT,
      ueln TEXT,
      propietario TEXT,
      owner_id TEXT,
      fecha_nacimiento TEXT,
      capa TEXT,
      estado_aprobacion TEXT,
      estado_presencia TEXT,
      numero_yeguas_cubiertas INTEGER,
      zona_marisma TEXT,
      observaciones TEXT,
      documentos_json TEXT,
      anotaciones_json TEXT
    );
    GET DIAGNOSTICS v_stallions_count = ROW_COUNT;
  END IF;

  IF COALESCE(p_set_active_setting, false) THEN
    INSERT INTO public.settings (key, value)
    VALUES ('active_campaign', TRIM(p_nombre))
    ON CONFLICT (key) DO UPDATE
    SET value = EXCLUDED.value;
  END IF;

  RETURN jsonb_build_object(
    'ownersCount', v_owners_count,
    'animalsCount', v_animals_count,
    'stallionsCount', v_stallions_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_create_campaign_with_migration(TEXT, INTEGER, JSONB, JSONB, JSONB, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_create_campaign_with_migration(TEXT, INTEGER, JSONB, JSONB, JSONB, BOOLEAN) TO service_role;

CREATE OR REPLACE FUNCTION public.rpc_delete_campaign(p_nombre TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_next_camp TEXT;
BEGIN
  IF p_nombre IS NULL OR TRIM(p_nombre) = '' THEN
    RAISE EXCEPTION 'El nombre de la campana es obligatorio';
  END IF;

  DELETE FROM public.entradas_remesas WHERE campana = p_nombre;
  DELETE FROM public.movements WHERE campana = p_nombre;
  DELETE FROM public.animals WHERE campana = p_nombre;
  DELETE FROM public.stallions WHERE campana = p_nombre;
  DELETE FROM public.owners WHERE campana = p_nombre;
  DELETE FROM public.campaigns WHERE nombre = p_nombre;

  SELECT nombre INTO v_next_camp
  FROM public.campaigns
  ORDER BY creado_en DESC NULLS LAST, nombre DESC
  LIMIT 1;

  IF v_next_camp IS NOT NULL THEN
    UPDATE public.users
    SET campana_activa = v_next_camp
    WHERE campana_activa = p_nombre;

    UPDATE public.settings
    SET value = v_next_camp
    WHERE key = 'active_campaign' AND value = p_nombre;
  END IF;

  RETURN jsonb_build_object(
    'deleted', true,
    'nuevaCampanaActiva', v_next_camp
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_delete_campaign(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_delete_campaign(TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.rpc_record_failed_login(
  p_attempt_key TEXT,
  p_max_attempts INTEGER DEFAULT 5,
  p_window_seconds INTEGER DEFAULT 900,
  p_block_seconds INTEGER DEFAULT 300
)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_row public.login_attempts%ROWTYPE;
BEGIN
  IF p_attempt_key IS NULL OR TRIM(p_attempt_key) = '' THEN
    RAISE EXCEPTION 'attempt_key es obligatorio';
  END IF;

  INSERT INTO public.login_attempts (
    attempt_key, failed_count, window_start, blocked_until, updated_at
  ) VALUES (
    p_attempt_key,
    1,
    v_now,
    CASE WHEN 1 >= p_max_attempts THEN v_now + make_interval(secs => p_block_seconds) ELSE NULL END,
    v_now
  )
  ON CONFLICT (attempt_key) DO UPDATE SET
    failed_count = CASE
      WHEN v_now - public.login_attempts.window_start > make_interval(secs => p_window_seconds) THEN 1
      ELSE public.login_attempts.failed_count + 1
    END,
    window_start = CASE
      WHEN v_now - public.login_attempts.window_start > make_interval(secs => p_window_seconds) THEN v_now
      ELSE public.login_attempts.window_start
    END,
    blocked_until = CASE
      WHEN (CASE
        WHEN v_now - public.login_attempts.window_start > make_interval(secs => p_window_seconds) THEN 1
        ELSE public.login_attempts.failed_count + 1
      END) >= p_max_attempts
      THEN v_now + make_interval(secs => p_block_seconds)
      ELSE public.login_attempts.blocked_until
    END,
    updated_at = v_now
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'failedCount', v_row.failed_count,
    'blockedUntil', v_row.blocked_until
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_record_failed_login(TEXT, INTEGER, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_record_failed_login(TEXT, INTEGER, INTEGER, INTEGER) TO service_role;
