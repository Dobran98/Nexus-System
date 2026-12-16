-- ============================================================================
-- Migración 0027: Rol Visitante / Transitorio (Solo Nómina) + Separación de
-- Institución de Procedencia vs. Área de Trabajo / Espacio Laboral (Esequibo / VP)
-- + Restauración de Instituciones y Turnos originales (Mañana/Tarde/Mixto/Completo)
-- ============================================================================

-- 1. Ampliar CHECK constraint de public.roles e insertar el rol oficial 'transitorio'
ALTER TABLE public.roles DROP CONSTRAINT IF EXISTS roles_name_check;
ALTER TABLE public.roles ADD CONSTRAINT roles_name_check CHECK (
  name = ANY (ARRAY[
    'fundador_dev'::text,
    'superadmin'::text,
    'admin'::text,
    'coordinador_general'::text,
    'coordinador'::text,
    'supervisor'::text,
    'analista_operador'::text,
    'module_admin'::text,
    'multi_operator'::text,
    'data_analyst'::text,
    'auditor'::text,
    'transitorio'::text
  ])
);

INSERT INTO public.roles (name, description, privilege_level)
VALUES (
  'transitorio',
  'Visitante / Transitorio (Solo Nómina — No hace vida operativa en sala)',
  5
)
ON CONFLICT (name) DO UPDATE
SET description = EXCLUDED.description,
    privilege_level = EXCLUDED.privilege_level;

-- 2. Agregar columna dedicada espacio_laboral en public.usuarios para NUNCA sobreescribir
--    ni `institucion` (institución de procedencia) ni `turno` (Mañana/Tarde/Mixto/Completo).
ALTER TABLE public.usuarios
  ADD COLUMN IF NOT EXISTS espacio_laboral TEXT DEFAULT 'Esequibo';

-- 3. Poblar espacio_laboral desde la distribución semanal más reciente (o valor previo en institucion)
UPDATE public.usuarios u
SET espacio_laboral = CASE
  WHEN latest.sede_codigo = 'VICEPRESIDENCIA' THEN 'VP (Vicepresidencia)'
  WHEN latest.sede_codigo = 'ESEQUIBO' THEN 'Esequibo'
  WHEN COALESCE(latest.area_nombre, '') <> '' THEN latest.area_nombre
  ELSE latest.sede_codigo
END
FROM (
  SELECT DISTINCT ON (user_id) user_id, sede_codigo, area_nombre
  FROM public.asys_distribucion_semanal
  ORDER BY user_id, semana_inicio DESC, updated_at DESC
) latest
WHERE u.user_id = latest.user_id;

UPDATE public.usuarios
SET espacio_laboral = 'VP (Vicepresidencia)'
WHERE (espacio_laboral IS NULL OR espacio_laboral = '' OR espacio_laboral = 'Esequibo')
  AND institucion ILIKE 'Vicepresidencia%';

UPDATE public.usuarios
SET espacio_laboral = 'Esequibo'
WHERE espacio_laboral IS NULL OR espacio_laboral = '';

-- 4. Restaurar `institucion` (institución de procedencia) y `turno` (Mañana/Tarde/Mixto/Completo)
--    para los usuarios cuya `institucion` o `turno` fue sobreescrito temporalmente con Esequibo / Vicepresidencia
WITH hist_inst AS (
  SELECT
    u.user_id,
    (
      SELECT a.institucion
      FROM public.asistencias a
      WHERE (
        a.id_usuario = u.user_id::text
        OR a.id_usuario = u.id_user
        OR a.id_usuario = u.usuario
        OR lower(a.nombre_completo) = lower(u.nombre_apellido)
      )
      AND a.institucion IS NOT NULL
      AND trim(a.institucion) <> ''
      AND a.institucion NOT ILIKE 'Esequibo%'
      AND a.institucion NOT ILIKE 'Vicepresidencia%'
      ORDER BY a.timestamp DESC
      LIMIT 1
    ) AS orig_institucion,
    (
      SELECT a.turno
      FROM public.asistencias a
      WHERE (
        a.id_usuario = u.user_id::text
        OR a.id_usuario = u.id_user
        OR a.id_usuario = u.usuario
        OR lower(a.nombre_completo) = lower(u.nombre_apellido)
      )
      AND a.turno IS NOT NULL
      AND trim(a.turno) <> ''
      AND a.timestamp < '2026-12-14T00:00:00-04:00'::timestamptz
      ORDER BY a.timestamp DESC
      LIMIT 1
    ) AS orig_turno
  FROM public.usuarios u
)
UPDATE public.usuarios u
SET
  institucion = CASE
    WHEN u.institucion ILIKE 'Esequibo%' OR u.institucion ILIKE 'Vicepresidencia%'
      THEN COALESCE(NULLIF(trim(h.orig_institucion), ''), 'Sede Central')
    ELSE u.institucion
  END,
  turno = CASE
    WHEN u.turno = 'Mañana' AND h.orig_turno IN ('Tarde', 'Mixto', 'COMPLETO', 'Completo')
      THEN h.orig_turno
    ELSE u.turno
  END,
  updated_at = NOW()
FROM hist_inst h
WHERE u.user_id = h.user_id;
