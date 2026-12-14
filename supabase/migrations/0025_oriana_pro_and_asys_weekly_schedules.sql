-- ============================================================================
-- Migración 0025:
--   ORIANA PRO:
--     1. public.oriana_metas_modos (metas diarias configurables por modo)
--     2. public.oriana_telegram_templates (personalización total de mensajes
--        de Telegram por modo: visibilidad, orden de bloques, variables ocultas)
--   ASYS PLANIFICADOR SEMANAL DE SEDES Y HORARIOS:
--     3. public.asys_sedes_horarios (Esequibo 9am-4pm, Vicepresidencia 8am-6pm
--        y overrides ajustables por sede/área)
--     4. public.asys_distribucion_semanal (asignación automática/manual semanal)
-- ============================================================================

-- 1. ORIANA: METAS DIARIAS POR MODO
CREATE TABLE IF NOT EXISTS public.oriana_metas_modos (
    id serial PRIMARY KEY,
    modo text UNIQUE NOT NULL,
    meta_diaria numeric NOT NULL DEFAULT 0,
    variable_objetivo text NOT NULL DEFAULT '',
    unidad_label text NOT NULL DEFAULT 'unidades',
    activo boolean NOT NULL DEFAULT true,
    updated_by text NOT NULL DEFAULT 'Admin',
    updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.oriana_metas_modos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.oriana_metas_modos FROM anon;
GRANT SELECT ON TABLE public.oriana_metas_modos TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.oriana_metas_modos TO authenticated, service_role;
GRANT USAGE, SELECT ON SEQUENCE public.oriana_metas_modos_id_seq TO authenticated, service_role;

DROP POLICY IF EXISTS "oriana_metas_anon_read" ON public.oriana_metas_modos;
CREATE POLICY "oriana_metas_anon_read" ON public.oriana_metas_modos FOR SELECT TO anon USING (true);
DROP POLICY IF EXISTS "oriana_metas_auth_all" ON public.oriana_metas_modos;
CREATE POLICY "oriana_metas_auth_all" ON public.oriana_metas_modos FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- 2. ORIANA: PLANTILLAS DE PERSONALIZACIÓN DE TELEGRAM POR MODO
CREATE TABLE IF NOT EXISTS public.oriana_telegram_templates (
    id serial PRIMARY KEY,
    modo text UNIQUE NOT NULL,
    enviar_telegram boolean NOT NULL DEFAULT true,
    titulo_personalizado text NOT NULL DEFAULT '',
    mostrar_header boolean NOT NULL DEFAULT true,
    mostrar_pie boolean NOT NULL DEFAULT true,
    texto_pie text NOT NULL DEFAULT '',
    bloques_orden jsonb NOT NULL DEFAULT '[
      {"key":"operador","label":"Operador / Analista","emoji":"👤","visible":true},
      {"key":"rol","label":"Rol","emoji":"💼","visible":true},
      {"key":"jornada","label":"Jornada / Sede","emoji":"🕒","visible":true},
      {"key":"fecha","label":"Fecha de Reporte","emoji":"📅","visible":true},
      {"key":"modo","label":"Modo de Trabajo","emoji":"⚙️","visible":true},
      {"key":"indicador","label":"Indicador Macro","emoji":"🎯","visible":false},
      {"key":"campana","label":"Campaña / Actividad","emoji":"📌","visible":true},
      {"key":"variables","label":"Variables Personalizadas","emoji":"📊","visible":true},
      {"key":"llamadas_efectivas","label":"Llamadas Efectivas","emoji":"📞","visible":true},
      {"key":"llamadas_totales","label":"Llamadas Totales","emoji":"☎️","visible":true},
      {"key":"efectividad_pct","label":"% Efectividad","emoji":"📈","visible":false},
      {"key":"incidencias","label":"Incidencias Abarcadas","emoji":"⚠️","visible":true},
      {"key":"estados","label":"Estados Abarcados","emoji":"🗺️","visible":true},
      {"key":"detalles","label":"Municipios / Detalles","emoji":"📝","visible":true}
    ]'::jsonb,
    variables_ocultas jsonb NOT NULL DEFAULT '[]'::jsonb,
    updated_by text NOT NULL DEFAULT 'Admin',
    updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.oriana_telegram_templates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.oriana_telegram_templates FROM anon;
GRANT SELECT ON TABLE public.oriana_telegram_templates TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.oriana_telegram_templates TO authenticated, service_role;
GRANT USAGE, SELECT ON SEQUENCE public.oriana_telegram_templates_id_seq TO authenticated, service_role;

DROP POLICY IF EXISTS "oriana_tg_tpl_anon_read" ON public.oriana_telegram_templates;
CREATE POLICY "oriana_tg_tpl_anon_read" ON public.oriana_telegram_templates FOR SELECT TO anon USING (true);
DROP POLICY IF EXISTS "oriana_tg_tpl_auth_all" ON public.oriana_telegram_templates;
CREATE POLICY "oriana_tg_tpl_auth_all" ON public.oriana_telegram_templates FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- Insertar plantilla por defecto si no existe
INSERT INTO public.oriana_telegram_templates (modo, enviar_telegram, titulo_personalizado)
VALUES ('__DEFAULT__', true, 'REPORTE DE OPERATIVIDAD')
ON CONFLICT (modo) DO NOTHING;

-- 3. ASYS: CATÁLOGO DE SEDES / ÁREAS Y SUS HORARIOS OFICIALES
CREATE TABLE IF NOT EXISTS public.asys_sedes_horarios (
    codigo text PRIMARY KEY,
    nombre text NOT NULL,
    tipo text NOT NULL DEFAULT 'sede' CHECK (tipo IN ('sede', 'area')),
    hora_entrada text NOT NULL DEFAULT '09:00',
    hora_salida text NOT NULL DEFAULT '16:00',
    tolerancia_min integer NOT NULL DEFAULT 30,
    color text NOT NULL DEFAULT '#0ea5e9',
    activo boolean NOT NULL DEFAULT true,
    updated_by text NOT NULL DEFAULT 'Sistema',
    updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.asys_sedes_horarios ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.asys_sedes_horarios FROM anon;
GRANT SELECT ON TABLE public.asys_sedes_horarios TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.asys_sedes_horarios TO authenticated, service_role;

DROP POLICY IF EXISTS "asys_sedes_anon_read" ON public.asys_sedes_horarios;
CREATE POLICY "asys_sedes_anon_read" ON public.asys_sedes_horarios FOR SELECT TO anon USING (true);
DROP POLICY IF EXISTS "asys_sedes_auth_all" ON public.asys_sedes_horarios;
CREATE POLICY "asys_sedes_auth_all" ON public.asys_sedes_horarios FOR ALL TO authenticated USING (true) WITH CHECK (true);

INSERT INTO public.asys_sedes_horarios (codigo, nombre, tipo, hora_entrada, hora_salida, tolerancia_min, color, updated_by)
VALUES
    ('ESEQUIBO', 'Sede Esequibo (9:00 AM - 4:00 PM)', 'sede', '09:00', '16:00', 30, '#0ea5e9', 'Sistema'),
    ('VICEPRESIDENCIA', 'Vicepresidencia (8:00 AM - 6:00 PM)', 'sede', '08:00', '18:00', 30, '#8b5cf6', 'Sistema')
ON CONFLICT (codigo) DO UPDATE SET
    nombre = EXCLUDED.nombre,
    hora_entrada = EXCLUDED.hora_entrada,
    hora_salida = EXCLUDED.hora_salida,
    updated_at = now();

-- Actualizar también config_horarios base (Esequibo/Diurno 09:00-16:00, VP/Mixto 08:00-18:00)
INSERT INTO public.config_horarios (clave, valor, ultima_actualizacion)
VALUES
    ('HORA_ENTRADA_MANANA', '09:00:00', now()),
    ('HORA_SALIDA_MANANA', '16:00:00', now()),
    ('HORA_ENTRADA_MIXTO', '08:00:00', now()),
    ('HORA_SALIDA_MIXTO', '18:00:00', now())
ON CONFLICT (clave) DO UPDATE SET
    valor = EXCLUDED.valor,
    ultima_actualizacion = EXCLUDED.ultima_actualizacion;

-- 4. ASYS: DISTRIBUCIÓN SEMANAL DE SEDES Y HORARIOS
CREATE TABLE IF NOT EXISTS public.asys_distribucion_semanal (
    id bigserial PRIMARY KEY,
    semana_inicio date NOT NULL,
    user_id text NOT NULL,
    nombre_usuario text NOT NULL DEFAULT '',
    sede_codigo text NOT NULL REFERENCES public.asys_sedes_horarios(codigo) ON UPDATE CASCADE,
    area_nombre text NOT NULL DEFAULT '',
    hora_entrada text NOT NULL DEFAULT '09:00',
    hora_salida text NOT NULL DEFAULT '16:00',
    modo_asignacion text NOT NULL DEFAULT 'manual' CHECK (modo_asignacion IN ('manual', 'automatica')),
    notas text NOT NULL DEFAULT '',
    asignado_por text NOT NULL DEFAULT 'Coordinación',
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (semana_inicio, user_id)
);

CREATE INDEX IF NOT EXISTS idx_asys_dist_semana ON public.asys_distribucion_semanal (semana_inicio, sede_codigo);
CREATE INDEX IF NOT EXISTS idx_asys_dist_user ON public.asys_distribucion_semanal (user_id, semana_inicio DESC);

ALTER TABLE public.asys_distribucion_semanal ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.asys_distribucion_semanal FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.asys_distribucion_semanal TO authenticated, service_role;
GRANT USAGE, SELECT ON SEQUENCE public.asys_distribucion_semanal_id_seq TO authenticated, service_role;

DROP POLICY IF EXISTS "asys_dist_auth_all" ON public.asys_distribucion_semanal;
CREATE POLICY "asys_dist_auth_all" ON public.asys_distribucion_semanal FOR ALL TO authenticated USING (true) WITH CHECK (true);

NOTIFY pgrst, 'reload schema';
