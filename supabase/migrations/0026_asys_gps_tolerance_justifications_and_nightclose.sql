-- ============================================================================
-- Migración 0026: ASYS Pro (GPS por Sede, Tolerancia 0 min, Revisión de
-- Salidas Anticipadas y soporte de Cierre Nocturno sin hora falsa)
-- ============================================================================

-- 1. Coordenadas GPS y radio propios por Sede / Área en public.asys_sedes_horarios
ALTER TABLE public.asys_sedes_horarios
    ADD COLUMN IF NOT EXISTS gps_latitud numeric DEFAULT 10.507816,
    ADD COLUMN IF NOT EXISTS gps_longitud numeric DEFAULT -66.9135998,
    ADD COLUMN IF NOT EXISTS gps_radio_metros integer DEFAULT 2000;

-- Establecer tolerancia oficial actual en 0 minutos (configurable desde Admin/Coord)
UPDATE public.asys_sedes_horarios
SET
    tolerancia_min = 0,
    gps_latitud = COALESCE(gps_latitud, 10.507816),
    gps_longitud = COALESCE(gps_longitud, -66.9135998),
    gps_radio_metros = COALESCE(gps_radio_metros, 2000),
    updated_at = now()
WHERE codigo IN ('ESEQUIBO', 'VICEPRESIDENCIA');

INSERT INTO public.config_horarios (clave, valor, ultima_actualizacion)
VALUES ('TOLERANCIA_RETARDO_MIN', '0', now())
ON CONFLICT (clave) DO UPDATE SET
    valor = '0',
    ultima_actualizacion = now();

-- 2. Columnas de auditoría/revisión para Salidas Anticipadas & Justificantes en public.asistencias
ALTER TABLE public.asistencias
    ADD COLUMN IF NOT EXISTS justificacion_estado text,
    ADD COLUMN IF NOT EXISTS justificacion_revisada_por text,
    ADD COLUMN IF NOT EXISTS justificacion_revisada_at timestamptz,
    ADD COLUMN IF NOT EXISTS justificacion_observacion text;

UPDATE public.asistencias
SET justificacion_estado = 'Pendiente'
WHERE estado = 'Salida Anticipada'
  AND justificacion_estado IS NULL;

CREATE INDEX IF NOT EXISTS idx_asistencias_estado_ts
    ON public.asistencias (estado, "timestamp" DESC);

NOTIFY pgrst, 'reload schema';
