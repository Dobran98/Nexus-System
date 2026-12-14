-- ============================================================================
-- MIGRATION 0017: Suspensión Real de Accesos (Auth Ban + Revocación Sesión)
--                 y Preservación de Campos en Actualizaciones Parciales
-- ============================================================================
-- Corrige dos fallos críticos en `nexus_admin_update_user`:
-- 1. Suspender (`p_is_active = false`) ahora bloquea efectivamente el acceso en
--    `auth.users` (`banned_until`) y revoca sesiones activas en `auth.sessions`.
--    Reactivar (`p_is_active = true`) limpia `banned_until`.
-- 2. Un toggle rápido (o liberación de cooldown) que envía `NULL` en teléfono,
--    dirección, institución, turno o rol ya NO borra ni sobrescribe esos datos.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.nexus_admin_update_user(
    p_user_id uuid,
    p_full_name text DEFAULT NULL::text,
    p_document_id text DEFAULT NULL::text,
    p_role_name text DEFAULT NULL::text,
    p_sub_rol text DEFAULT NULL::text,
    p_turno text DEFAULT NULL::text,
    p_phone text DEFAULT NULL::text,
    p_address text DEFAULT NULL::text,
    p_institucion text DEFAULT NULL::text,
    p_is_active boolean DEFAULT NULL::boolean,
    p_new_password text DEFAULT NULL::text,
    p_reset_cooldown boolean DEFAULT false,
    p_extension text DEFAULT NULL::text,
    p_areas jsonb DEFAULT NULL::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $function$
DECLARE
    v_role_id UUID;
    v_user_email TEXT;
    v_username TEXT;
    v_has_role BOOLEAN := (p_role_name IS NOT NULL AND TRIM(p_role_name) <> '');
BEGIN
    SELECT email INTO v_user_email FROM auth.users WHERE id = p_user_id;
    IF v_user_email IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Usuario no encontrado');
    END IF;
    v_username := split_part(v_user_email, '@', 1);

    -- 1. Actualizar perfil institucional preservando campos cuando vengan NULL
    UPDATE public.profiles
    SET
        full_name = COALESCE(NULLIF(TRIM(p_full_name), ''), full_name),
        document_id = COALESCE(NULLIF(TRIM(p_document_id), ''), document_id),
        phone_number = CASE WHEN p_phone IS NOT NULL THEN NULLIF(TRIM(p_phone), '') ELSE phone_number END,
        address = CASE WHEN p_address IS NOT NULL THEN NULLIF(TRIM(p_address), '') ELSE address END,
        is_active = COALESCE(p_is_active, is_active),
        last_profile_edit_at = CASE WHEN p_reset_cooldown THEN NULL ELSE last_profile_edit_at END,
        profile_edit_count_week = CASE WHEN p_reset_cooldown THEN 0 ELSE profile_edit_count_week END,
        updated_at = now()
    WHERE id = p_user_id;

    -- 2. Bloqueo / Reactivación real en Supabase Auth + revocación inmediata de sesiones
    IF p_is_active IS NOT NULL THEN
        IF p_is_active = false THEN
            UPDATE auth.users
            SET banned_until = '2099-12-31 23:59:59+00'::timestamptz,
                updated_at = now()
            WHERE id = p_user_id;

            DELETE FROM auth.sessions WHERE user_id = p_user_id;
        ELSE
            UPDATE auth.users
            SET banned_until = NULL,
                updated_at = now()
            WHERE id = p_user_id;
        END IF;
    END IF;

    -- 3. Cambio de contraseña si se solicitó
    IF p_new_password IS NOT NULL AND LENGTH(TRIM(p_new_password)) >= 6 THEN
        UPDATE auth.users
        SET encrypted_password = crypt(p_new_password, gen_salt('bf')),
            updated_at = now()
        WHERE id = p_user_id;

        UPDATE public.usuarios
        SET clave = p_new_password,
            updated_at = now()
        WHERE lower(email) = lower(v_user_email) OR user_id = p_user_id::text;
    END IF;

    -- 4. Cambio de rol oficial en user_roles solo si se envió p_role_name
    IF v_has_role THEN
        SELECT id INTO v_role_id FROM public.roles WHERE name = p_role_name LIMIT 1;
        IF v_role_id IS NOT NULL THEN
            DELETE FROM public.user_roles WHERE user_id = p_user_id;
            INSERT INTO public.user_roles (user_id, role_id) VALUES (p_user_id, v_role_id);
        END IF;
    END IF;

    -- 5. Sincronizar tabla legacy usuarios preservando valores cuando vengan NULL
    UPDATE public.usuarios
    SET
        nombre_apellido = COALESCE(NULLIF(TRIM(p_full_name), ''), nombre_apellido),
        cedula = COALESCE(NULLIF(TRIM(p_document_id), ''), cedula),
        rol = CASE
            WHEN NOT v_has_role THEN rol
            WHEN p_role_name IN ('superadmin', 'fundador_dev') THEN 'Superadmin'
            WHEN p_role_name IN ('admin', 'module_admin', 'coordinador_general') THEN 'Admin'
            WHEN p_role_name = 'coordinador' THEN 'Coordinador'
            WHEN p_role_name = 'supervisor' THEN 'Supervisor'
            WHEN p_role_name = 'data_analyst' THEN 'Analista'
            ELSE 'Operador'
        END,
        sub_rol = COALESCE(NULLIF(TRIM(p_sub_rol), ''), sub_rol),
        turno = COALESCE(NULLIF(TRIM(p_turno), ''), turno),
        telefono = CASE WHEN p_phone IS NOT NULL THEN TRIM(p_phone) ELSE telefono END,
        direccion = CASE WHEN p_address IS NOT NULL THEN TRIM(p_address) ELSE direccion END,
        institucion = CASE WHEN p_institucion IS NOT NULL THEN TRIM(p_institucion) ELSE institucion END,
        dispositivo_vinculado_id = COALESCE(NULLIF(TRIM(p_extension), ''), dispositivo_vinculado_id),
        areas_ids = COALESCE(p_areas, areas_ids),
        estado = CASE
            WHEN p_is_active IS NULL THEN estado
            WHEN p_is_active THEN 'Activo'
            ELSE 'Inactivo'
        END,
        updated_at = now()
    WHERE lower(email) = lower(v_user_email) OR user_id = p_user_id::text;

    IF p_extension IS NOT NULL AND TRIM(p_extension) <> '' THEN
        INSERT INTO public.briana_extensiones (usuario, extension, turno, fecha)
        VALUES (v_username, TRIM(p_extension), COALESCE(NULLIF(TRIM(p_turno), ''), 'Mañana'), now());
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'message', CASE
            WHEN p_is_active = false THEN 'Acceso suspendido y sesiones revocadas con éxito'
            WHEN p_is_active = true AND NOT v_has_role AND p_full_name IS NULL THEN 'Acceso reactivado con éxito'
            ELSE 'Usuario actualizado con éxito'
        END
    );
END;
$function$;

-- Sincronizar también cualquier cuenta que ya estuviera marcada is_active = false en profiles
UPDATE auth.users au
SET banned_until = '2099-12-31 23:59:59+00'::timestamptz,
    updated_at = now()
FROM public.profiles p
WHERE p.id = au.id
  AND p.is_active = false
  AND (au.banned_until IS NULL OR au.banned_until < now());
