-- ============================================================================
-- Migración 0019: Políticas RLS para cola_telegram (Oriana)
-- Corrige el bloqueo silencioso donde cola_telegram tenía RLS=true sin políticas.
-- ============================================================================

ALTER TABLE public.cola_telegram ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.cola_telegram FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.cola_telegram TO authenticated, service_role;

DROP POLICY IF EXISTS "nexus_auth_cola_telegram_all" ON public.cola_telegram;
CREATE POLICY "nexus_auth_cola_telegram_all"
  ON public.cola_telegram
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

NOTIFY pgrst, 'reload schema';
