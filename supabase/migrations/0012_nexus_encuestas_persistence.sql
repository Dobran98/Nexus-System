-- ============================================================================
-- MIGRATION 0012: Persistencia, Respuestas e Historial de Encuestas Nexus
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.nexus_encuestas (
  id text PRIMARY KEY,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  category text NOT NULL DEFAULT 'Clima Laboral & Puesto',
  target_audience text NOT NULL DEFAULT 'all',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed', 'deleted')),
  created_by_email text,
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  deleted_at timestamptz,
  deleted_by text,
  questions jsonb NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS public.nexus_encuesta_respuestas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  survey_id text NOT NULL REFERENCES public.nexus_encuestas(id) ON DELETE CASCADE,
  user_email text NOT NULL,
  user_name text NOT NULL,
  user_role text NOT NULL DEFAULT 'Analista - Operador',
  answers jsonb NOT NULL DEFAULT '{}'::jsonb,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (survey_id, user_email)
);

CREATE TABLE IF NOT EXISTS public.nexus_encuesta_historial (
  id bigserial PRIMARY KEY,
  survey_id text NOT NULL,
  survey_title text NOT NULL,
  evento text NOT NULL,
  actor_email text NOT NULL,
  actor_name text,
  detalle text,
  snapshot jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_encuestas_status ON public.nexus_encuestas(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_encuesta_respuestas_survey ON public.nexus_encuesta_respuestas(survey_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_encuesta_historial_fecha ON public.nexus_encuesta_historial(created_at DESC);

ALTER TABLE public.nexus_encuestas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nexus_encuesta_respuestas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nexus_encuesta_historial ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'nexus_encuestas',
    'nexus_encuesta_respuestas',
    'nexus_encuesta_historial'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "authenticated_all_%s" ON public.%I', t, t);
    EXECUTE format('CREATE POLICY "authenticated_all_%s" ON public.%I FOR ALL TO authenticated USING (true) WITH CHECK (true)', t, t);
  END LOOP;
END $$;

INSERT INTO public.nexus_encuestas (
  id, title, description, category, target_audience, status,
  created_by_email, created_by_name, created_at, expires_at, questions
)
VALUES
(
  'encuesta-clima-2026',
  'Evaluación de Clima Laboral & Puesto Operativo — Noviembre 2026',
  'Sondeo institucional para medir las condiciones operativas, ergonomía y desempeño en la Estación de Trabajo.',
  'Clima Laboral & Puesto',
  'all',
  'active',
  'admin@impress.com',
  'Coordinación General Nexus',
  now() - interval '2 days',
  now() + interval '14 days',
  '[
    {"id":"q1","type":"rating","title":"¿Cómo califica la estabilidad y respuesta de las herramientas del sistema (Asys, Briana, Oriana)?","required":true},
    {"id":"q2","type":"choice","title":"¿Cuenta con el equipamiento necesario (auriculares, terminal, conectividad) para su jornada?","options":["Totalmente satisfecho","Parcialmente satisfecho","Requiere mejora en hardware","Condiciones no aptas"],"required":true},
    {"id":"q3","type":"rating","title":"¿Qué tan clara y efectiva es la comunicación con su Supervisor y Coordinador?","required":true},
    {"id":"q4","type":"text","title":"Sugerencias para optimizar los turnos y el flujo de trabajo diario:","required":false}
  ]'::jsonb
),
(
  'encuesta-telefonia-2026',
  'Sondeo Operativo: Discador Guiado & Contact Center Briana',
  'Encuesta rápida dirigida a Analistas - Operadores sobre la cadencia y efectividad de las campañas sin PBX.',
  'Telefonía & Discador',
  'analistas_supervisores',
  'active',
  'coordinacion@impress.com',
  'Coordinador Operativo',
  now() - interval '1 day',
  now() + interval '7 days',
  '[
    {"id":"q_briana_1","type":"rating","title":"Facilidad de tipificación de llamadas en la mesa de incidencias:","required":true},
    {"id":"q_briana_2","type":"choice","title":"Frecuencia con la que experimenta números inválidos o sin respuesta en lotes:","options":["Menos del 10%","Entre 10% y 30%","Más del 40% (Requiere filtrado)"],"required":true},
    {"id":"q_briana_3","type":"text","title":"¿Qué nuevas funciones le gustaría ver en el discador móvil de Briana?","required":false}
  ]'::jsonb
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.nexus_encuesta_historial (survey_id, survey_title, evento, actor_email, actor_name, detalle)
SELECT id, title, 'created', COALESCE(created_by_email, 'system@impress.com'), COALESCE(created_by_name, 'Sistema Nexus'), 'Encuesta inicial institucional registrada en Supabase'
FROM public.nexus_encuestas
WHERE NOT EXISTS (SELECT 1 FROM public.nexus_encuesta_historial);
