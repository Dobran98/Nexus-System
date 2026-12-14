-- ============================================================================
-- Migración 0024: Incluir todos los roles oficiales de Nexus en la política
-- SELECT de public.profiles (fundador_dev, superadmin, admin, module_admin,
-- coordinador_general, coordinador, supervisor, auditor).
-- Evita que consultas autenticadas sin SERVICE_ROLE_KEY solo vean 1 fila.
-- ============================================================================

DROP POLICY IF EXISTS "profiles_select_own_or_elevated" ON public.profiles;
CREATE POLICY "profiles_select_own_or_elevated"
    ON public.profiles
    FOR SELECT
    TO authenticated
    USING (
        is_own_record(id)
        OR current_user_has_any_role(ARRAY[
            'fundador_dev'::text,
            'superadmin'::text,
            'admin'::text,
            'module_admin'::text,
            'coordinador_general'::text,
            'coordinador'::text,
            'supervisor'::text,
            'auditor'::text
        ])
    );

NOTIFY pgrst, 'reload schema';
