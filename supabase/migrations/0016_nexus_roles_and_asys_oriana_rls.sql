-- ============================================================================
-- MIGRATION 0016: Roles Oficiales Nexus (6 Niveles) + Corrección RLS ASYS/Oriana
-- ============================================================================
-- 1. Permite almacenar los roles canónicos de Nexus en public.roles
--    (fundador_dev, superadmin, admin, coordinador_general, coordinador,
--     supervisor, analista_operador) conservando compatibilidad con legacy.
-- 2. Desbloquea RLS en tablas operativas de Oriana y ASYS que tenían RLS activo
--    sin políticas (configuracion, config_variables, config_emojis,
--    config_destinatarios, logs_auditoria) o políticas solo para nombres legacy.
-- ============================================================================

-- 1. Ampliar CHECK constraint en public.roles y sembrar roles oficiales Nexus
DO $$
DECLARE
  c_name text;
BEGIN
  SELECT conname INTO c_name
  FROM pg_constraint
  WHERE conrelid = 'public.roles'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) ILIKE '%name%';
  IF c_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.roles DROP CONSTRAINT %I', c_name);
  END IF;
END $$;

ALTER TABLE public.roles
  ADD CONSTRAINT roles_name_check CHECK (
    name IN (
      'fundador_dev',
      'superadmin',
      'admin',
      'coordinador_general',
      'coordinador',
      'supervisor',
      'analista_operador',
      'module_admin',
      'multi_operator',
      'data_analyst',
      'auditor'
    )
  );

INSERT INTO public.roles (name, description)
VALUES
  ('fundador_dev', 'Desarrollador Fundador — Control absoluto de arquitectura y gobernanza'),
  ('admin', 'Administrador de Plataforma — Gestión integral de usuarios y módulos'),
  ('coordinador_general', 'Coordinador General — Mismo rango operativo que Admin'),
  ('coordinador', 'Coordinador de Área — Gestión de sala, encuestas, ASYS y Oriana'),
  ('analista_operador', 'Analista - Operador — Estación operativa base unificada')
ON CONFLICT (name) DO NOTHING;

-- 2. Políticas RLS para tablas de configuración y auditoría de Oriana / ASYS
--    (antes tenían RLS=true con 0 políticas, devolviendo vacío o error de permiso)
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'configuracion',
    'config_variables',
    'config_emojis',
    'config_destinatarios',
    'logs_auditoria'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "nexus_auth_all_%s" ON public.%I', t, t);
    EXECUTE format(
      'CREATE POLICY "nexus_auth_all_%s" ON public.%I FOR ALL TO authenticated USING (true) WITH CHECK (true)',
      t, t
    );
    EXECUTE format('DROP POLICY IF EXISTS "nexus_anon_select_%s" ON public.%I', t, t);
    EXECUTE format(
      'CREATE POLICY "nexus_anon_select_%s" ON public.%I FOR SELECT TO anon USING (true)',
      t, t
    );
  END LOOP;
END $$;

-- 3. Actualizar políticas RLS de registros (Oriana) para soportar TODOS los roles Nexus
DROP POLICY IF EXISTS "registros_select" ON public.registros;
CREATE POLICY "registros_select"
  ON public.registros
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "registros_insert" ON public.registros;
CREATE POLICY "registros_insert"
  ON public.registros
  FOR INSERT
  TO authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "registros_update_admin" ON public.registros;
CREATE POLICY "registros_update_admin"
  ON public.registros
  FOR UPDATE
  TO authenticated
  USING (
    public.current_user_has_any_role(ARRAY[
      'fundador_dev', 'superadmin', 'admin', 'coordinador_general',
      'coordinador', 'supervisor', 'module_admin', 'data_analyst'
    ])
    OR EXISTS (
      SELECT 1 FROM public.usuarios u
      WHERE lower(u.email) = lower(auth.jwt()->>'email')
        AND (
          lower(COALESCE(u.rol, '') || ' ' || COALESCE(u.sub_rol, '')) LIKE '%admin%'
          OR lower(COALESCE(u.rol, '') || ' ' || COALESCE(u.sub_rol, '')) LIKE '%coord%'
          OR lower(COALESCE(u.rol, '') || ' ' || COALESCE(u.sub_rol, '')) LIKE '%super%'
          OR lower(COALESCE(u.rol, '') || ' ' || COALESCE(u.sub_rol, '')) LIKE '%fundador%'
        )
    )
  )
  WITH CHECK (true);

-- 4. Actualizar políticas RLS de oriana_reports para soportar todos los roles Nexus
DROP POLICY IF EXISTS "oriana_reports_select" ON public.oriana_reports;
CREATE POLICY "oriana_reports_select"
  ON public.oriana_reports
  FOR SELECT
  TO authenticated
  USING (
    public.is_own_record(analyst_id)
    OR public.current_user_has_any_role(ARRAY[
      'fundador_dev', 'superadmin', 'admin', 'coordinador_general',
      'coordinador', 'supervisor', 'module_admin', 'auditor', 'data_analyst'
    ])
  );

DROP POLICY IF EXISTS "oriana_reports_insert" ON public.oriana_reports;
CREATE POLICY "oriana_reports_insert"
  ON public.oriana_reports
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_own_record(analyst_id));

DROP POLICY IF EXISTS "oriana_reports_update" ON public.oriana_reports;
CREATE POLICY "oriana_reports_update"
  ON public.oriana_reports
  FOR UPDATE
  TO authenticated
  USING (
    public.is_own_record(analyst_id)
    OR public.current_user_has_any_role(ARRAY[
      'fundador_dev', 'superadmin', 'admin', 'coordinador_general',
      'coordinador', 'supervisor', 'module_admin'
    ])
  )
  WITH CHECK (true);

-- 5. Actualizar política de call_assignments (Ingest) para incluir roles Nexus en español
DROP POLICY IF EXISTS "assignments_insert_admin" ON public.call_assignments;
CREATE POLICY "assignments_insert_admin"
  ON public.call_assignments
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.current_user_has_any_role(ARRAY[
      'fundador_dev', 'superadmin', 'admin', 'coordinador_general',
      'coordinador', 'supervisor', 'module_admin'
    ])
  );
