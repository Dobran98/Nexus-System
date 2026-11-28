-- ============================================================================
-- MIGRACIÓN: 0009_briana_convocatorias.sql
-- Proyecto: NEXUS SYSTEM — BRIANA Modo Convocatoria / Gestión por Directorio
-- Descripción: Tablas dedicadas para metadatos de campaña en modo Convocatoria,
--              directorios CSV/XLSX, gestiones individuales reintentables y
--              reservas concurrentes por fila.
-- Idempotente: Sí
-- ============================================================================

-- 1. Metadatos de campaña en modo Convocatoria
CREATE TABLE IF NOT EXISTS public.briana_convocatoria_meta (
    id                      BIGSERIAL PRIMARY KEY,
    campana_key             TEXT NOT NULL UNIQUE,
    conv_id                 TEXT NOT NULL,
    nombre                  TEXT NOT NULL UNIQUE,
    fecha                   TEXT DEFAULT '',
    fecha_convocatoria      TEXT DEFAULT '',
    modalidad               TEXT NOT NULL DEFAULT 'Convocatoria',
    form_nombre             TEXT NOT NULL DEFAULT '',
    dir_headers             JSONB NOT NULL DEFAULT '[]'::jsonb,
    headers                 JSONB NOT NULL DEFAULT '[]'::jsonb,
    campos                  JSONB NOT NULL DEFAULT '[]'::jsonb,
    secciones               JSONB NOT NULL DEFAULT '[]'::jsonb,
    estados                 JSONB NOT NULL DEFAULT '[]'::jsonb,
    estados_por_operador    JSONB NOT NULL DEFAULT '{}'::jsonb,
    estados_efectivos       JSONB,
    reintento_por_opcion    JSONB NOT NULL DEFAULT '{}'::jsonb,
    campos_info_completa    JSONB,
    kpis                    JSONB NOT NULL DEFAULT '[]'::jsonb,
    campo_suma              TEXT DEFAULT '',
    meta_num                NUMERIC NOT NULL DEFAULT 0,
    ws_personal             TEXT DEFAULT '',
    dialogo                 TEXT DEFAULT '',
    creada                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Directorios cargados (filas CSV/XLSX por campaña)
CREATE TABLE IF NOT EXISTS public.briana_convocatoria_directorio (
    id              BIGSERIAL PRIMARY KEY,
    campana_key     TEXT NOT NULL,
    campana_nombre  TEXT NOT NULL,
    fila_idx        INTEGER NOT NULL,
    id_registro     TEXT NOT NULL,
    datos           JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_briana_conv_dir_campana
    ON public.briana_convocatoria_directorio (campana_key, fila_idx);
CREATE INDEX IF NOT EXISTS idx_briana_conv_dir_reg
    ON public.briana_convocatoria_directorio (campana_key, id_registro);

-- 3. Gestiones individuales (una fila por llamada, nunca sobrescribe otro intento)
CREATE TABLE IF NOT EXISTS public.briana_convocatoria_gestiones (
    id                  BIGSERIAL PRIMARY KEY,
    campana_key         TEXT NOT NULL,
    campana_nombre      TEXT NOT NULL,
    id_gestion          TEXT NOT NULL UNIQUE,
    id_registro         TEXT NOT NULL,
    codigo_com          TEXT DEFAULT '',
    estado              TEXT DEFAULT '',
    municipio           TEXT DEFAULT '',
    parroquia           TEXT DEFAULT '',
    entidad_comuna      TEXT DEFAULT '',
    responsable         TEXT DEFAULT '',
    telefono            TEXT DEFAULT '',
    estatus_llamada     TEXT NOT NULL DEFAULT 'Pendiente',
    intentos            INTEGER NOT NULL DEFAULT 1,
    fecha_reintento     TEXT DEFAULT '',
    hora_reintento      TEXT DEFAULT '',
    operador            TEXT DEFAULT '',
    fecha_convocatoria  TEXT DEFAULT '',
    fecha_hora_gestion  TEXT NOT NULL,
    campos              JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_briana_conv_ges_campana
    ON public.briana_convocatoria_gestiones (campana_key, id);
CREATE INDEX IF NOT EXISTS idx_briana_conv_ges_reg
    ON public.briana_convocatoria_gestiones (campana_key, id_registro);

-- 4. Reservas concurrentes por fila (TTL 8 min con heartbeat)
CREATE TABLE IF NOT EXISTS public.briana_convocatoria_reservas (
    id          BIGSERIAL PRIMARY KEY,
    campana_key TEXT NOT NULL,
    id_registro TEXT NOT NULL,
    usuario     TEXT NOT NULL,
    estado      TEXT DEFAULT '',
    id_gestion  TEXT DEFAULT '',
    inicio_ms   BIGINT NOT NULL,
    expira_ms   BIGINT NOT NULL,
    UNIQUE (campana_key, id_registro)
);

CREATE INDEX IF NOT EXISTS idx_briana_conv_res_campana
    ON public.briana_convocatoria_reservas (campana_key, expira_ms);

-- 5. Permisos y políticas RLS compatibles con el puente serverless Briana
ALTER TABLE public.briana_convocatoria_meta ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.briana_convocatoria_directorio ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.briana_convocatoria_gestiones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.briana_convocatoria_reservas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "briana_conv_meta_all" ON public.briana_convocatoria_meta;
CREATE POLICY "briana_conv_meta_all" ON public.briana_convocatoria_meta
    FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "briana_conv_dir_all" ON public.briana_convocatoria_directorio;
CREATE POLICY "briana_conv_dir_all" ON public.briana_convocatoria_directorio
    FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "briana_conv_ges_all" ON public.briana_convocatoria_gestiones;
CREATE POLICY "briana_conv_ges_all" ON public.briana_convocatoria_gestiones
    FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "briana_conv_res_all" ON public.briana_convocatoria_reservas;
CREATE POLICY "briana_conv_res_all" ON public.briana_convocatoria_reservas
    FOR ALL USING (true) WITH CHECK (true);

GRANT ALL ON public.briana_convocatoria_meta TO anon, authenticated, service_role;
GRANT ALL ON public.briana_convocatoria_directorio TO anon, authenticated, service_role;
GRANT ALL ON public.briana_convocatoria_gestiones TO anon, authenticated, service_role;
GRANT ALL ON public.briana_convocatoria_reservas TO anon, authenticated, service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;
