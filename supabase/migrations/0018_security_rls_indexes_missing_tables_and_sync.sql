-- ============================================================================
-- MIGRATION 0018: Endurecimiento RLS, Tablas Faltantes ASYS, Índices y Sync 1:1
-- ============================================================================
-- 1. Crea `solicitudes_eliminacion` y `horarios_usuarios` (tablas esperadas por ASYS).
-- 2. Activa RLS y revoca acceso `anon` sobre todas las tablas sensibles PII/HR.
-- 3. Protege escrituras en tablas de configuración (solo `authenticated`).
-- 4. Sincroniza 1:1 `auth.users` + `profiles` + `user_roles` hacia `public.usuarios`.
-- 5. Crea índices compuestos de alto rendimiento en `asistencias`, `registros`, etc.
-- ============================================================================

-- ── 1. TABLAS FALTANTES DE ASYS ──────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.solicitudes_eliminacion (
  id BIGSERIAL PRIMARY KEY,
  solicitud_id TEXT NOT NULL UNIQUE,
  coordinador_id TEXT NOT NULL,
  coordinador_nombre TEXT NOT NULL DEFAULT '',
  usuario_target_id TEXT NOT NULL,
  usuario_target_nombre TEXT NOT NULL DEFAULT '',
  motivo TEXT NOT NULL DEFAULT '',
  estado TEXT NOT NULL DEFAULT 'Pendiente' CHECK (estado IN ('Pendiente', 'Aprobada', 'Rechazada')),
  admin_resolutor TEXT DEFAULT '',
  nota_resolucion TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.horarios_usuarios (
  id BIGSERIAL PRIMARY KEY,
  schedule_id TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL,
  user_name TEXT NOT NULL DEFAULT '',
  user_areas TEXT NOT NULL DEFAULT 'Todas',
  imagen_url TEXT DEFAULT '',
  carga_horaria JSONB NOT NULL DEFAULT '[]'::jsonb,
  tiempo_gracia INTEGER NOT NULL DEFAULT 0,
  estado TEXT NOT NULL DEFAULT 'Pendiente' CHECK (estado IN ('Pendiente', 'Pre-Aprobado', 'Aprobado', 'Rechazado')),
  nota_admin TEXT DEFAULT '',
  resolutor_id TEXT DEFAULT '',
  fecha_solicitud TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  fecha_resolucion TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── 2. ENDURECIMIENTO RLS EN TABLAS SENSIBLES (CERO ACCESO ANÓNIMO) ──────────

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'usuarios',
    'asistencias',
    'permisos',
    'guardias',
    'suplencias',
    'cross_turnos',
    'permisos_roles',
    'amonestaciones',
    'tipos_amonestacion',
    'solicitudes_manuales',
    'solicitudes_eliminacion',
    'horarios_usuarios'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS "nexus_auth_full_%s" ON public.%I', t, t);
    EXECUTE format(
      'CREATE POLICY "nexus_auth_full_%s" ON public.%I FOR ALL TO authenticated USING (true) WITH CHECK (true)',
      t, t
    );
  END LOOP;
END $$;

GRANT USAGE, SELECT ON SEQUENCE public.solicitudes_eliminacion_id_seq TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.horarios_usuarios_id_seq TO authenticated;

-- Tablas de configuración no sensibles: lectura permitida (para pantalla inicial), escritura solo authenticated
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'config_horarios',
    'areas_trabajo',
    'reglas_acceso',
    'config_indicadores'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.%I FROM anon', t);
    EXECUTE format('GRANT SELECT ON public.%I TO anon', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS "nexus_cfg_anon_read_%s" ON public.%I', t, t);
    EXECUTE format(
      'CREATE POLICY "nexus_cfg_anon_read_%s" ON public.%I FOR SELECT TO anon USING (true)',
      t, t
    );
    EXECUTE format('DROP POLICY IF EXISTS "nexus_cfg_auth_all_%s" ON public.%I', t, t);
    EXECUTE format(
      'CREATE POLICY "nexus_cfg_auth_all_%s" ON public.%I FOR ALL TO authenticated USING (true) WITH CHECK (true)',
      t, t
    );
  END LOOP;
END $$;

-- También revocar escritura anónima de las tablas Oriana configuradas en 0016
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'configuracion',
    'config_variables',
    'config_emojis',
    'config_destinatarios',
    'logs_auditoria'
  ]
  LOOP
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.%I FROM anon', t);
  END LOOP;
END $$;

-- ── 3. SINCRONIZACIÓN 1:1 DE USUARIOS (auth.users + profiles → public.usuarios) ──

-- 3a. Vincular user_id (auth UUID) en filas existentes de `usuarios` donde falte
UPDATE public.usuarios u
SET
  user_id = au.id::text,
  updated_at = NOW()
FROM auth.users au
WHERE lower(COALESCE(u.email, '')) = lower(au.email)
  AND (u.user_id IS NULL OR u.user_id = '');

-- 3b. Insertar cuentas faltantes de `auth.users` + `profiles` en `public.usuarios`
INSERT INTO public.usuarios (
  usuario,
  clave,
  nombre_apellido,
  nombre,
  primer_nombre,
  email,
  user_id,
  id_user,
  cedula,
  rol,
  sub_rol,
  turno,
  institucion,
  telefono,
  direccion,
  estado,
  areas_ids,
  created_at,
  updated_at
)
SELECT
  LOWER(split_part(au.email, '@', 1)) AS usuario,
  'SSO_MANAGED' AS clave,
  COALESCE(NULLIF(TRIM(p.full_name), ''), split_part(au.email, '@', 1)) AS nombre_apellido,
  COALESCE(NULLIF(TRIM(p.full_name), ''), split_part(au.email, '@', 1)) AS nombre,
  split_part(COALESCE(NULLIF(TRIM(p.full_name), ''), split_part(au.email, '@', 1)), ' ', 1) AS primer_nombre,
  LOWER(au.email) AS email,
  au.id::text AS user_id,
  'usr_' || substr(replace(au.id::text, '-', ''), 1, 8) AS id_user,
  COALESCE(p.document_id, '') AS cedula,
  CASE
    WHEN EXISTS (SELECT 1 FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id WHERE ur.user_id = au.id AND r.name IN ('fundador_dev', 'superadmin')) THEN 'Superadmin'
    WHEN EXISTS (SELECT 1 FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id WHERE ur.user_id = au.id AND r.name IN ('admin', 'module_admin', 'coordinador_general')) THEN 'Admin'
    WHEN EXISTS (SELECT 1 FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id WHERE ur.user_id = au.id AND r.name = 'coordinador') THEN 'Coordinador'
    WHEN EXISTS (SELECT 1 FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id WHERE ur.user_id = au.id AND r.name = 'supervisor') THEN 'Supervisor'
    ELSE 'Operador'
  END AS rol,
  CASE
    WHEN EXISTS (SELECT 1 FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id WHERE ur.user_id = au.id AND r.name IN ('fundador_dev', 'superadmin')) THEN 'Superadmin'
    WHEN EXISTS (SELECT 1 FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id WHERE ur.user_id = au.id AND r.name IN ('admin', 'module_admin', 'coordinador_general')) THEN 'Coordinador General'
    WHEN EXISTS (SELECT 1 FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id WHERE ur.user_id = au.id AND r.name = 'coordinador') THEN 'Coordinador de Área'
    WHEN EXISTS (SELECT 1 FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id WHERE ur.user_id = au.id AND r.name = 'supervisor') THEN 'Supervisor de Sala'
    ELSE 'Operador/a'
  END AS sub_rol,
  'Mañana' AS turno,
  'Sede Central' AS institucion,
  COALESCE(p.phone_number, '') AS telefono,
  COALESCE(p.address, '') AS direccion,
  CASE WHEN COALESCE(p.is_active, true) THEN 'Activo' ELSE 'Inactivo' END AS estado,
  '["Todas"]'::jsonb AS areas_ids,
  COALESCE(au.created_at, NOW()),
  NOW()
FROM auth.users au
LEFT JOIN public.profiles p ON p.id = au.id
WHERE au.email IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.usuarios u
    WHERE lower(COALESCE(u.email, '')) = lower(au.email)
       OR u.user_id = au.id::text
       OR lower(u.usuario) = lower(split_part(au.email, '@', 1))
  )
ON CONFLICT (usuario) DO NOTHING;

-- ── 4. ÍNDICES COMPUESTOS DE RENDIMIENTO ─────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_asistencias_usuario_ts
  ON public.asistencias (id_usuario, timestamp DESC);

CREATE INDEX IF NOT EXISTS idx_asistencias_ts_desc
  ON public.asistencias (timestamp DESC);

CREATE INDEX IF NOT EXISTS idx_registros_fecha_operador
  ON public.registros (fecha_reporte DESC, usuario_operador);

CREATE INDEX IF NOT EXISTS idx_permisos_user_created
  ON public.permisos (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_amonestaciones_target_created
  ON public.amonestaciones (usuario_target_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_solicitudes_manuales_estado_created
  ON public.solicitudes_manuales (estado, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_solicitudes_eliminacion_estado_created
  ON public.solicitudes_eliminacion (estado, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_horarios_usuarios_estado_user
  ON public.horarios_usuarios (estado, user_id, created_at DESC);
