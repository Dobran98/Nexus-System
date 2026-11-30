-- ============================================================================
-- MIGRATION 0011: Sistema Unificado Hub & Spoke de Reclasificación (adaptado de GAS)
-- Extiende reclasificacion_registros + crea equipo, configuracion cascada, cortes y eventos
-- ============================================================================

ALTER TABLE public.reclasificacion_registros
  ADD COLUMN IF NOT EXISTS asignado_celula text,
  ADD COLUMN IF NOT EXISTS revision_coordinador text,
  ADD COLUMN IF NOT EXISTS revision_nota text,
  ADD COLUMN IF NOT EXISTS consolidado boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS corte_id uuid,
  ADD COLUMN IF NOT EXISTS extra_campos jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS public.reclasificacion_equipo (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario text NOT NULL UNIQUE,
  nombre text NOT NULL,
  email text,
  celula text NOT NULL DEFAULT 'CELULA_1',
  activo_hoy boolean NOT NULL DEFAULT true,
  lote_inicial integer NOT NULL DEFAULT 30,
  lote_recarga integer NOT NULL DEFAULT 15,
  orden integer NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.reclasificacion_config (
  config_key text PRIMARY KEY,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.reclasificacion_cortes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lote_id uuid REFERENCES public.reclasificacion_lotes(id) ON DELETE CASCADE,
  ejecutado_por text NOT NULL,
  total_consolidados integer NOT NULL DEFAULT 0,
  total_recargados integer NOT NULL DEFAULT 0,
  detalle jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.reclasificacion_eventos (
  id bigserial PRIMARY KEY,
  lote_id uuid REFERENCES public.reclasificacion_lotes(id) ON DELETE CASCADE,
  registro_id bigint,
  id_registro_txt text,
  analista text NOT NULL,
  celula text,
  evento text NOT NULL,
  estado text,
  nota text,
  origen text NOT NULL DEFAULT 'web',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reclas_registros_lote_estado ON public.reclasificacion_registros(lote_id, estado_revision, consolidado);
CREATE INDEX IF NOT EXISTS idx_reclas_registros_asignado ON public.reclasificacion_registros(asignado_a_usuario, estado_revision);
CREATE INDEX IF NOT EXISTS idx_reclas_eventos_fecha ON public.reclasificacion_eventos(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reclas_eventos_analista ON public.reclasificacion_eventos(analista, evento);

-- RLS (Authenticated Nexus users; RBAC enforced at API route level)
ALTER TABLE public.reclasificacion_lotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reclasificacion_registros ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reclasificacion_equipo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reclasificacion_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reclasificacion_cortes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reclasificacion_eventos ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'reclasificacion_lotes',
    'reclasificacion_registros',
    'reclasificacion_equipo',
    'reclasificacion_config',
    'reclasificacion_cortes',
    'reclasificacion_eventos'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "authenticated_all_%s" ON public.%I', t, t);
    EXECUTE format('CREATE POLICY "authenticated_all_%s" ON public.%I FOR ALL TO authenticated USING (true) WITH CHECK (true)', t, t);
  END LOOP;
END $$;

-- Seed inicial de Catálogo en Cascada basado en el esquema de incidencias
INSERT INTO public.reclasificacion_config (config_key, payload, updated_by)
VALUES (
  'cascade_schema',
  '{
    "niveles": ["Rama / Área", "Categoría", "Subcategoría"],
    "estados": ["Solucionado", "En Proceso", "Pendiente", "Reintento", "Incidencia", "No Aplica", "Duplicado"],
    "camposNormales": [
      { "nombre": "tipo_accion", "label": "Tipo de Acción", "tipo": "lista", "opciones": ["Visita", "Inspección Técnica", "Traslado", "Operativo", "Vehículo Especializado", "Herramientas", "Atención Telefónica", "Desestimar"], "requerido": false },
      { "nombre": "institucion_responsable", "label": "Institución / Ente Competente", "tipo": "texto", "opciones": [], "requerido": false }
    ],
    "matriz": [
      ["Agua", "AGUA", "Aguas Blancas / Suministro", "Tubería rota, falta de bombeo o cisterna"],
      ["Agua", "AGUA", "Aguas Servidas / Drenajes", "Colapso de colector o alcantarillado"],
      ["Agua", "Traslado", "Hidrocapital / Ente Hídrico", "Caso remitido a cuadrilla hídrica"],
      ["Electricidad", "ELECTRICIDAD", "Transformadores / Postes", "Falla en banco de transformadores o tendido"],
      ["Electricidad", "ELECTRICIDAD", "Alumbrado Público", "Sustitución de luminarias en vía"],
      ["Gas doméstico", "GAS COMUNAL", "Cilindros / Bombonas", "Jornada de llenado o reemplazo"],
      ["Gas doméstico", "GAS COMUNAL", "Gas Directo", "Avería en red o acometida"],
      ["Salud", "SALUD", "Insumos / Medicamentos", "Solicitud de fármacos o kit médico"],
      ["Salud", "Vehículo Especializado", "Ambulancia / Traslado", "Requerimiento de traslado asistido"],
      ["Salud", "Operativos", "Jornada Médica Integral", "Despliegue comunitario"],
      ["Educación Básica", "EDUCACIÓN", "Infraestructura Escolar", "Rehabilitación de aulas, techos o baños"],
      ["Educación Básica", "EDUCACIÓN", "Dotación / Alimentación", "PAE, mobiliario o útiles"],
      ["Transporte público", "TRANSPORTE PÚBLICO", "Rutas / Unidades", "Activación o refuerzo de ruta"],
      ["Vialidad, Asfaltado y Puentes", "Herramientas", "Bacheo / Asfaltado", "Mantenimiento vial prioritario"],
      ["Permisología", "Visita", "Trámite / Inspección", "Revisión documental en sitio"],
      ["Ambiental", "Desechos Sólidos / Aseo", "Recolección / Saneamiento", "Desmalezado o recolección"],
      ["Seguridad Ciudadana", "Seguridad", "Cuadrantes de Paz", "Patrullaje o incidencia local"],
      ["Social / Atención al Ciudadano", "Social", "Ayuda Técnica / Social", "Sillas de ruedas, enseres o ayudas"],
      ["DESESTIMAR CASO DUPLICADO", "DESESTIMAR", "Duplicado / Cerrado", "Registro repetido o atendido previamente"]
    ]
  }'::jsonb,
  'system_seed'
)
ON CONFLICT (config_key) DO NOTHING;

-- Seed inicial del equipo de análisis tomando analistas/operadores activos de public.usuarios si está vacío
INSERT INTO public.reclasificacion_equipo (usuario, nombre, email, celula, activo_hoy, lote_inicial, lote_recarga)
SELECT
  u.usuario,
  COALESCE(NULLIF(u.nombre_apellido, ''), u.usuario),
  u.email,
  COALESCE(NULLIF(u.turno, ''), 'CELULA_1'),
  false,
  30,
  15
FROM public.usuarios u
WHERE u.estado = 'Activo'
  AND LOWER(COALESCE(u.rol, '')) NOT IN ('superadmin')
  AND LOWER(COALESCE(u.email, '')) NOT LIKE '%brando%'
  AND LOWER(COALESCE(u.usuario, '')) NOT LIKE '%brando%'
ORDER BY u.nombre_apellido ASC
LIMIT 12
ON CONFLICT (usuario) DO NOTHING;
