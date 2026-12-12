-- ============================================================================
-- Migración 0014: Sistema Centralizado y Deduplicado de Log de Errores (Nexus)
-- ============================================================================
-- Registra cada error único por huella (fingerprint), incrementando el contador
-- `occurrences` en lugar de duplicar miles de filas, protegiendo la cuota 500MB.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.nexus_error_logs (
  id BIGSERIAL PRIMARY KEY,
  fingerprint TEXT NOT NULL UNIQUE,
  module TEXT NOT NULL DEFAULT 'general',
  route TEXT NOT NULL DEFAULT '',
  action_trigger TEXT NOT NULL DEFAULT '',
  error_message TEXT NOT NULL,
  error_stack TEXT DEFAULT '',
  http_status INTEGER,
  severity TEXT NOT NULL DEFAULT 'error' CHECK (severity IN ('critical', 'error', 'warning')),
  source TEXT NOT NULL DEFAULT 'client' CHECK (source IN ('client', 'api', 'spa')),
  occurrences INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'investigating', 'resolved', 'ignored')),
  last_user_email TEXT DEFAULT '',
  last_user_role TEXT DEFAULT '',
  affected_users JSONB NOT NULL DEFAULT '[]'::jsonb,
  sample_context JSONB NOT NULL DEFAULT '{}'::jsonb,
  resolution_notes TEXT DEFAULT '',
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  resolved_by TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_nexus_error_logs_status_last_seen
  ON public.nexus_error_logs (status, last_seen_at DESC);

CREATE INDEX IF NOT EXISTS idx_nexus_error_logs_module_occurrences
  ON public.nexus_error_logs (module, occurrences DESC);

ALTER TABLE public.nexus_error_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "nexus_error_logs_auth_select" ON public.nexus_error_logs;
CREATE POLICY "nexus_error_logs_auth_select"
  ON public.nexus_error_logs
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "nexus_error_logs_auth_write" ON public.nexus_error_logs;
CREATE POLICY "nexus_error_logs_auth_write"
  ON public.nexus_error_logs
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.nexus_error_logs TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.nexus_error_logs_id_seq TO authenticated;

-- ── RPC Atómica Deduplicada (SECURITY DEFINER) ──────────────────────────────
-- Inserta un error nuevo o incrementa `occurrences` si ya existe la huella.
-- Si un error previamente marcado 'resolved' vuelve a ocurrir, se reabre a 'open'.
CREATE OR REPLACE FUNCTION public.nexus_log_error(
  p_fingerprint TEXT,
  p_module TEXT DEFAULT 'general',
  p_route TEXT DEFAULT '',
  p_action_trigger TEXT DEFAULT '',
  p_error_message TEXT DEFAULT 'Error desconocido',
  p_error_stack TEXT DEFAULT '',
  p_http_status INTEGER DEFAULT NULL,
  p_severity TEXT DEFAULT 'error',
  p_source TEXT DEFAULT 'client',
  p_user_email TEXT DEFAULT '',
  p_user_role TEXT DEFAULT '',
  p_sample_context JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.nexus_error_logs;
  v_clean_email TEXT := COALESCE(NULLIF(TRIM(p_user_email), ''), '');
  v_clean_severity TEXT := CASE WHEN p_severity IN ('critical', 'error', 'warning') THEN p_severity ELSE 'error' END;
  v_clean_source TEXT := CASE WHEN p_source IN ('client', 'api', 'spa') THEN p_source ELSE 'client' END;
  v_init_users JSONB := CASE WHEN v_clean_email <> '' THEN jsonb_build_array(v_clean_email) ELSE '[]'::jsonb END;
BEGIN
  INSERT INTO public.nexus_error_logs (
    fingerprint,
    module,
    route,
    action_trigger,
    error_message,
    error_stack,
    http_status,
    severity,
    source,
    occurrences,
    status,
    last_user_email,
    last_user_role,
    affected_users,
    sample_context,
    first_seen_at,
    last_seen_at
  )
  VALUES (
    LEFT(COALESCE(NULLIF(TRIM(p_fingerprint), ''), md5(p_error_message)), 128),
    LEFT(COALESCE(NULLIF(TRIM(p_module), ''), 'general'), 64),
    LEFT(COALESCE(p_route, ''), 255),
    LEFT(COALESCE(p_action_trigger, ''), 255),
    LEFT(COALESCE(NULLIF(TRIM(p_error_message), ''), 'Error sin descripción'), 1000),
    LEFT(COALESCE(p_error_stack, ''), 2000),
    p_http_status,
    v_clean_severity,
    v_clean_source,
    1,
    'open',
    LEFT(v_clean_email, 160),
    LEFT(COALESCE(p_user_role, ''), 80),
    v_init_users,
    COALESCE(p_sample_context, '{}'::jsonb),
    NOW(),
    NOW()
  )
  ON CONFLICT (fingerprint) DO UPDATE SET
    occurrences = public.nexus_error_logs.occurrences + 1,
    last_seen_at = NOW(),
    route = CASE WHEN EXCLUDED.route <> '' THEN EXCLUDED.route ELSE public.nexus_error_logs.route END,
    error_stack = CASE WHEN EXCLUDED.error_stack <> '' THEN EXCLUDED.error_stack ELSE public.nexus_error_logs.error_stack END,
    last_user_email = CASE WHEN EXCLUDED.last_user_email <> '' THEN EXCLUDED.last_user_email ELSE public.nexus_error_logs.last_user_email END,
    last_user_role = CASE WHEN EXCLUDED.last_user_role <> '' THEN EXCLUDED.last_user_role ELSE public.nexus_error_logs.last_user_role END,
    sample_context = CASE WHEN EXCLUDED.sample_context <> '{}'::jsonb THEN EXCLUDED.sample_context ELSE public.nexus_error_logs.sample_context END,
    affected_users = CASE
      WHEN v_clean_email = '' THEN public.nexus_error_logs.affected_users
      WHEN public.nexus_error_logs.affected_users ? v_clean_email THEN public.nexus_error_logs.affected_users
      WHEN jsonb_array_length(public.nexus_error_logs.affected_users) >= 15 THEN public.nexus_error_logs.affected_users
      ELSE public.nexus_error_logs.affected_users || jsonb_build_array(v_clean_email)
    END,
    -- Si el fallo estaba resuelto y vuelve a ocurrir, reabrir automáticamente
    status = CASE
      WHEN public.nexus_error_logs.status = 'resolved' THEN 'open'
      ELSE public.nexus_error_logs.status
    END
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'fingerprint', v_row.fingerprint,
    'occurrences', v_row.occurrences,
    'status', v_row.status
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.nexus_log_error(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.nexus_log_error(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, JSONB) TO anon;
