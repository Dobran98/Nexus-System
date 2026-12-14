-- ============================================================================
-- Migración 0023: Actualización de horarios oficiales de salida
--   - Personal Diurno / Mañana: 4:00 PM (16:00:00)
--   - Personal Tiempo Completo / Mixto: 6:00 PM (18:00:00)
-- ============================================================================

INSERT INTO public.config_horarios (clave, valor, ultima_actualizacion)
VALUES
    ('HORA_SALIDA_MANANA', '16:00:00', now()),
    ('HORA_SALIDA_MIXTO', '18:00:00', now())
ON CONFLICT (clave) DO UPDATE SET
    valor = EXCLUDED.valor,
    ultima_actualizacion = EXCLUDED.ultima_actualizacion;
