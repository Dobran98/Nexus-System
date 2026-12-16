-- ============================================================================
-- Migración 0028: Limpieza de instituciones y falsos positivos de error logs,
-- auditoría de ediciones de Oriana y tablas del Bot Privado de Telegram Oriana
-- ============================================================================

-- 1. Normalizar grafías duplicadas y vacías en public.usuarios.institucion
UPDATE public.usuarios
SET institucion = 'Consejo Federal de Gobierno',
    updated_at = NOW()
WHERE institucion = 'Consejo Federal De Gobierno';

UPDATE public.usuarios
SET institucion = 'Sede Central',
    updated_at = NOW()
WHERE institucion IS NULL OR trim(institucion) = '';

-- 2. Resolver falsos positivos acumulados en nexus_error_logs
--    (validación normal de salida anticipada + polling de notificaciones/encuestas sin sesión)
UPDATE public.nexus_error_logs
SET status = 'resolved',
    resolved_at = COALESCE(resolved_at, NOW()),
    resolved_by = COALESCE(resolved_by, 'sistema-limpieza-0028'),
    resolution_notes = 'Falso positivo depurado automáticamente (validación normal de negocio o polling fuera de sesión).'
WHERE status <> 'resolved'
  AND (
    error_message ILIKE 'Estás marcando salida%antes de tu hora oficial%'
    OR (action_trigger IN ('GET /api/notificaciones', 'GET /api/encuestas')
        AND error_message IN ('No autenticado', 'No autorizado', 'Failed to fetch', 'Load failed'))
  );

-- 3. Tabla de auditoría para correcciones de reportes en Oriana (Coordinador / Admin)
CREATE TABLE IF NOT EXISTS public.oriana_audit_edits (
  id BIGSERIAL PRIMARY KEY,
  registro_id BIGINT NOT NULL,
  edited_by TEXT NOT NULL,
  edited_role TEXT NOT NULL DEFAULT 'Coordinador',
  reason TEXT NOT NULL DEFAULT '',
  before_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  after_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_oriana_audit_edits_reg ON public.oriana_audit_edits (registro_id, created_at DESC);
ALTER TABLE public.oriana_audit_edits ENABLE ROW LEVEL SECURITY;

-- 4. Tablas para el Bot Privado de Telegram de Oriana (Solo Admin / Coordinadores)
CREATE TABLE IF NOT EXISTS public.oriana_bot_autorizados (
  id BIGSERIAL PRIMARY KEY,
  chat_id TEXT NOT NULL UNIQUE,
  telegram_username TEXT DEFAULT '',
  telegram_name TEXT DEFAULT '',
  user_id TEXT NOT NULL,
  user_email TEXT NOT NULL,
  user_role TEXT NOT NULL,
  activo BOOLEAN NOT NULL DEFAULT true,
  linked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_command_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.oriana_bot_link_pins (
  pin TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  user_email TEXT NOT NULL,
  user_role TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.oriana_bot_autorizados ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.oriana_bot_link_pins ENABLE ROW LEVEL SECURITY;
