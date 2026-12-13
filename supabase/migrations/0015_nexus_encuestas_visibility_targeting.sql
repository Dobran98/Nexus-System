-- ============================================================================
-- MIGRATION 0015: Visibilidad (Activar/Ocultar) y Segmentación de Encuestas
-- ============================================================================

ALTER TABLE public.nexus_encuestas
  ADD COLUMN IF NOT EXISTS is_visible boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS target_roles jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS target_emails jsonb NOT NULL DEFAULT '[]'::jsonb;

-- Normalizar encuestas sembradas previamente con target_audience = 'analistas_supervisores'
UPDATE public.nexus_encuestas
SET
  target_audience = 'roles',
  target_roles = '["analista_operador", "supervisor"]'::jsonb
WHERE target_audience = 'analistas_supervisores'
  AND (target_roles IS NULL OR jsonb_array_length(target_roles) = 0);

CREATE INDEX IF NOT EXISTS idx_encuestas_visible_status
  ON public.nexus_encuestas (is_visible, status, created_at DESC);
