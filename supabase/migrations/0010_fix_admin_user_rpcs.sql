-- ============================================================================
-- MIGRATION 0010: Fix nexus_admin_create_user & nexus_admin_update_user
-- - Omite confirmed_at en auth.users (columna GENERATED ALWAYS en Postgres)
-- - Convierte cadenas vacías de phone_number / address a NULL para respetar CHECK
-- - Mapea correctamente todos los roles jerárquicos en public.usuarios y estado
-- ============================================================================

CREATE OR REPLACE FUNCTION public.nexus_admin_create_user(
    p_email text,
    p_password text,
    p_full_name text,
    p_document_id text,
    p_role_name text,
    p_sub_rol text,
    p_turno text DEFAULT 'Mañana'::text,
    p_phone text DEFAULT ''::text,
    p_address text DEFAULT ''::text,
    p_institucion text DEFAULT ''::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $function$
DECLARE
    v_new_id UUID := gen_random_uuid();
    v_role_id UUID;
    v_clean_email TEXT := LOWER(TRIM(p_email));
    v_username TEXT := split_part(v_clean_email, '@', 1);
    v_clean_phone TEXT := NULLIF(TRIM(p_phone), '');
    v_clean_address TEXT := NULLIF(TRIM(p_address), '');
BEGIN
    IF EXISTS (SELECT 1 FROM auth.users WHERE LOWER(email) = v_clean_email) THEN
        RETURN jsonb_build_object('success', false, 'error', 'El correo ya se encuentra registrado');
    END IF;

    SELECT id INTO v_role_id FROM public.roles WHERE name = p_role_name LIMIT 1;
    IF v_role_id IS NULL THEN
        SELECT id INTO v_role_id FROM public.roles WHERE name = 'multi_operator' LIMIT 1;
    END IF;

    INSERT INTO auth.users (
        instance_id, id, aud, role, email, encrypted_password,
        email_confirmed_at,
        confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current,
        phone_change, phone_change_token, reauthentication_token,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at
    ) VALUES (
        '00000000-0000-0000-0000-000000000000',
        v_new_id,
        'authenticated',
        'authenticated',
        v_clean_email,
        crypt(p_password, gen_salt('bf')),
        now(),
        '', '', '', '', '',
        '', '', '',
        jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email')),
        jsonb_build_object('full_name', p_full_name, 'document_id', p_document_id),
        now(),
        now()
    );

    INSERT INTO public.profiles (id, full_name, document_id, phone_number, address, is_active, created_at, updated_at)
    VALUES (v_new_id, p_full_name, p_document_id, v_clean_phone, v_clean_address, true, now(), now())
    ON CONFLICT (id) DO UPDATE SET
        full_name = EXCLUDED.full_name,
        document_id = EXCLUDED.document_id,
        phone_number = EXCLUDED.phone_number,
        address = EXCLUDED.address,
        is_active = true,
        updated_at = now();

    INSERT INTO public.user_roles (user_id, role_id)
    VALUES (v_new_id, v_role_id)
    ON CONFLICT (user_id, role_id) DO NOTHING;

    INSERT INTO public.usuarios (
        usuario, clave, nombre_apellido, rol, sub_rol, turno, cedula, email,
        institucion, telefono, direccion, user_id, id_user, estado, created_at, updated_at
    ) VALUES (
        v_username,
        p_password,
        p_full_name,
        CASE
            WHEN p_role_name IN ('superadmin', 'fundador_dev') THEN 'Superadmin'
            WHEN p_role_name IN ('admin', 'module_admin', 'coordinador_general') THEN 'Admin'
            WHEN p_role_name IN ('supervisor', 'coordinador') THEN 'Supervisor'
            WHEN p_role_name = 'data_analyst' THEN 'Analista'
            ELSE 'Operador'
        END,
        COALESCE(NULLIF(p_sub_rol, ''), 'Operador/a'),
        COALESCE(NULLIF(p_turno, ''), 'Mañana'),
        p_document_id,
        v_clean_email,
        p_institucion,
        COALESCE(v_clean_phone, ''),
        COALESCE(v_clean_address, ''),
        v_new_id::text,
        'usr_' || SUBSTRING(REPLACE(v_new_id::text, '-', '') FROM 1 FOR 8),
        'Activo',
        now(),
        now()
    )
    ON CONFLICT (usuario) DO UPDATE SET
        email = EXCLUDED.email,
        nombre_apellido = EXCLUDED.nombre_apellido,
        cedula = EXCLUDED.cedula,
        rol = EXCLUDED.rol,
        sub_rol = EXCLUDED.sub_rol,
        turno = EXCLUDED.turno,
        institucion = EXCLUDED.institucion,
        telefono = EXCLUDED.telefono,
        direccion = EXCLUDED.direccion,
        user_id = EXCLUDED.user_id,
        estado = 'Activo',
        updated_at = now();

    RETURN jsonb_build_object('success', true, 'user_id', v_new_id, 'message', 'Usuario corporativo registrado exitosamente');
END;
$function$;

CREATE OR REPLACE FUNCTION public.nexus_admin_create_user(
    p_email text,
    p_password text,
    p_full_name text,
    p_document_id text,
    p_role_name text,
    p_sub_rol text,
    p_turno text DEFAULT 'Mañana'::text,
    p_phone text DEFAULT ''::text,
    p_address text DEFAULT ''::text,
    p_institucion text DEFAULT ''::text,
    p_extension text DEFAULT ''::text,
    p_areas jsonb DEFAULT '["Todas"]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $function$
DECLARE
    v_new_id UUID := gen_random_uuid();
    v_role_id UUID;
    v_clean_email TEXT := LOWER(TRIM(p_email));
    v_username TEXT := split_part(v_clean_email, '@', 1);
    v_clean_phone TEXT := NULLIF(TRIM(p_phone), '');
    v_clean_address TEXT := NULLIF(TRIM(p_address), '');
    v_ext TEXT := COALESCE(NULLIF(TRIM(p_extension), ''), '110' || LPAD((ABS(hashtext(v_clean_email)) % 90 + 10)::text, 2, '0'));
BEGIN
    IF EXISTS (SELECT 1 FROM auth.users WHERE LOWER(email) = v_clean_email) THEN
        RETURN jsonb_build_object('success', false, 'error', 'El correo ya se encuentra registrado');
    END IF;

    SELECT id INTO v_role_id FROM public.roles WHERE name = p_role_name LIMIT 1;
    IF v_role_id IS NULL THEN
        SELECT id INTO v_role_id FROM public.roles WHERE name = 'multi_operator' LIMIT 1;
    END IF;

    INSERT INTO auth.users (
        instance_id, id, aud, role, email, encrypted_password,
        email_confirmed_at,
        confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current,
        phone_change, phone_change_token, reauthentication_token,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at
    ) VALUES (
        '00000000-0000-0000-0000-000000000000',
        v_new_id,
        'authenticated',
        'authenticated',
        v_clean_email,
        crypt(p_password, gen_salt('bf')),
        now(),
        '', '', '', '', '',
        '', '', '',
        jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email')),
        jsonb_build_object('full_name', p_full_name, 'document_id', p_document_id),
        now(),
        now()
    );

    INSERT INTO public.profiles (id, full_name, document_id, phone_number, address, is_active, created_at, updated_at)
    VALUES (v_new_id, p_full_name, p_document_id, v_clean_phone, v_clean_address, true, now(), now())
    ON CONFLICT (id) DO UPDATE SET
        full_name = EXCLUDED.full_name,
        document_id = EXCLUDED.document_id,
        phone_number = EXCLUDED.phone_number,
        address = EXCLUDED.address,
        is_active = true,
        updated_at = now();

    INSERT INTO public.user_roles (user_id, role_id)
    VALUES (v_new_id, v_role_id)
    ON CONFLICT (user_id, role_id) DO NOTHING;

    INSERT INTO public.usuarios (
        usuario, clave, nombre_apellido, rol, sub_rol, turno, cedula, email,
        institucion, telefono, direccion, user_id, id_user,
        dispositivo_vinculado_id, areas_ids, estado, created_at, updated_at
    ) VALUES (
        v_username,
        p_password,
        p_full_name,
        CASE
            WHEN p_role_name IN ('superadmin', 'fundador_dev') THEN 'Superadmin'
            WHEN p_role_name IN ('admin', 'module_admin', 'coordinador_general') THEN 'Admin'
            WHEN p_role_name IN ('supervisor', 'coordinador') THEN 'Supervisor'
            WHEN p_role_name = 'data_analyst' THEN 'Analista'
            ELSE 'Operador'
        END,
        COALESCE(NULLIF(p_sub_rol, ''), 'Operador/a'),
        COALESCE(NULLIF(p_turno, ''), 'Mañana'),
        p_document_id,
        v_clean_email,
        p_institucion,
        COALESCE(v_clean_phone, ''),
        COALESCE(v_clean_address, ''),
        v_new_id::text,
        'usr_' || SUBSTRING(REPLACE(v_new_id::text, '-', '') FROM 1 FOR 8),
        v_ext,
        p_areas,
        'Activo',
        now(),
        now()
    )
    ON CONFLICT (usuario) DO UPDATE SET
        email = EXCLUDED.email,
        nombre_apellido = EXCLUDED.nombre_apellido,
        cedula = EXCLUDED.cedula,
        rol = EXCLUDED.rol,
        sub_rol = EXCLUDED.sub_rol,
        turno = EXCLUDED.turno,
        institucion = EXCLUDED.institucion,
        telefono = EXCLUDED.telefono,
        direccion = EXCLUDED.direccion,
        dispositivo_vinculado_id = v_ext,
        areas_ids = p_areas,
        user_id = EXCLUDED.user_id,
        estado = 'Activo',
        updated_at = now();

    INSERT INTO public.briana_extensiones (usuario, extension, turno, fecha)
    VALUES (v_username, v_ext, COALESCE(NULLIF(p_turno, ''), 'Mañana'), now());

    RETURN jsonb_build_object('success', true, 'user_id', v_new_id, 'extension', v_ext, 'message', 'Usuario corporativo registrado exitosamente con extensión y áreas asignadas');
END;
$function$;

CREATE OR REPLACE FUNCTION public.nexus_admin_update_user(
    p_user_id uuid,
    p_full_name text,
    p_document_id text,
    p_role_name text,
    p_sub_rol text,
    p_turno text DEFAULT 'Mañana'::text,
    p_phone text DEFAULT ''::text,
    p_address text DEFAULT ''::text,
    p_institucion text DEFAULT ''::text,
    p_is_active boolean DEFAULT true,
    p_new_password text DEFAULT NULL::text,
    p_reset_cooldown boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $function$
DECLARE
    v_role_id UUID;
    v_user_email TEXT;
    v_clean_phone TEXT := NULLIF(TRIM(p_phone), '');
    v_clean_address TEXT := NULLIF(TRIM(p_address), '');
BEGIN
    SELECT email INTO v_user_email FROM auth.users WHERE id = p_user_id;
    IF v_user_email IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Usuario no encontrado');
    END IF;

    UPDATE public.profiles
    SET
        full_name = COALESCE(NULLIF(p_full_name, ''), full_name),
        document_id = COALESCE(NULLIF(p_document_id, ''), document_id),
        phone_number = v_clean_phone,
        address = v_clean_address,
        is_active = p_is_active,
        last_profile_edit_at = CASE WHEN p_reset_cooldown THEN NULL ELSE last_profile_edit_at END,
        profile_edit_count_week = CASE WHEN p_reset_cooldown THEN 0 ELSE profile_edit_count_week END,
        updated_at = now()
    WHERE id = p_user_id;

    IF p_new_password IS NOT NULL AND LENGTH(TRIM(p_new_password)) >= 6 THEN
        UPDATE auth.users
        SET encrypted_password = crypt(p_new_password, gen_salt('bf')),
            updated_at = now()
        WHERE id = p_user_id;

        UPDATE public.usuarios
        SET clave = p_new_password,
            updated_at = now()
        WHERE email = v_user_email OR user_id = p_user_id::text;
    END IF;

    IF p_role_name IS NOT NULL AND p_role_name <> '' THEN
        SELECT id INTO v_role_id FROM public.roles WHERE name = p_role_name LIMIT 1;
        IF v_role_id IS NOT NULL THEN
            DELETE FROM public.user_roles WHERE user_id = p_user_id;
            INSERT INTO public.user_roles (user_id, role_id) VALUES (p_user_id, v_role_id);
        END IF;
    END IF;

    UPDATE public.usuarios
    SET
        nombre_apellido = COALESCE(NULLIF(p_full_name, ''), nombre_apellido),
        cedula = COALESCE(NULLIF(p_document_id, ''), cedula),
        rol = CASE
            WHEN p_role_name IN ('superadmin', 'fundador_dev') THEN 'Superadmin'
            WHEN p_role_name IN ('admin', 'module_admin', 'coordinador_general') THEN 'Admin'
            WHEN p_role_name IN ('supervisor', 'coordinador') THEN 'Supervisor'
            WHEN p_role_name = 'data_analyst' THEN 'Analista'
            ELSE 'Operador'
        END,
        sub_rol = COALESCE(NULLIF(p_sub_rol, ''), sub_rol),
        turno = COALESCE(NULLIF(p_turno, ''), turno),
        telefono = COALESCE(v_clean_phone, ''),
        direccion = COALESCE(v_clean_address, ''),
        institucion = p_institucion,
        estado = CASE WHEN p_is_active THEN 'Activo' ELSE 'Inactivo' END,
        updated_at = now()
    WHERE email = v_user_email OR user_id = p_user_id::text;

    RETURN jsonb_build_object('success', true, 'message', 'Usuario actualizado con éxito');
END;
$function$;

CREATE OR REPLACE FUNCTION public.nexus_admin_update_user(
    p_user_id uuid,
    p_full_name text,
    p_document_id text,
    p_role_name text,
    p_sub_rol text,
    p_turno text DEFAULT 'Mañana'::text,
    p_phone text DEFAULT ''::text,
    p_address text DEFAULT ''::text,
    p_institucion text DEFAULT ''::text,
    p_is_active boolean DEFAULT true,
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
    v_clean_phone TEXT := NULLIF(TRIM(p_phone), '');
    v_clean_address TEXT := NULLIF(TRIM(p_address), '');
BEGIN
    SELECT email INTO v_user_email FROM auth.users WHERE id = p_user_id;
    IF v_user_email IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Usuario no encontrado');
    END IF;
    v_username := split_part(v_user_email, '@', 1);

    UPDATE public.profiles
    SET
        full_name = COALESCE(NULLIF(p_full_name, ''), full_name),
        document_id = COALESCE(NULLIF(p_document_id, ''), document_id),
        phone_number = v_clean_phone,
        address = v_clean_address,
        is_active = p_is_active,
        last_profile_edit_at = CASE WHEN p_reset_cooldown THEN NULL ELSE last_profile_edit_at END,
        profile_edit_count_week = CASE WHEN p_reset_cooldown THEN 0 ELSE profile_edit_count_week END,
        updated_at = now()
    WHERE id = p_user_id;

    IF p_new_password IS NOT NULL AND LENGTH(TRIM(p_new_password)) >= 6 THEN
        UPDATE auth.users
        SET encrypted_password = crypt(p_new_password, gen_salt('bf')),
            updated_at = now()
        WHERE id = p_user_id;

        UPDATE public.usuarios
        SET clave = p_new_password,
            updated_at = now()
        WHERE email = v_user_email OR user_id = p_user_id::text;
    END IF;

    IF p_role_name IS NOT NULL AND p_role_name <> '' THEN
        SELECT id INTO v_role_id FROM public.roles WHERE name = p_role_name LIMIT 1;
        IF v_role_id IS NOT NULL THEN
            DELETE FROM public.user_roles WHERE user_id = p_user_id;
            INSERT INTO public.user_roles (user_id, role_id) VALUES (p_user_id, v_role_id);
        END IF;
    END IF;

    UPDATE public.usuarios
    SET
        nombre_apellido = COALESCE(NULLIF(p_full_name, ''), nombre_apellido),
        cedula = COALESCE(NULLIF(p_document_id, ''), cedula),
        rol = CASE
            WHEN p_role_name IN ('superadmin', 'fundador_dev') THEN 'Superadmin'
            WHEN p_role_name IN ('admin', 'module_admin', 'coordinador_general') THEN 'Admin'
            WHEN p_role_name IN ('supervisor', 'coordinador') THEN 'Supervisor'
            WHEN p_role_name = 'data_analyst' THEN 'Analista'
            ELSE 'Operador'
        END,
        sub_rol = COALESCE(NULLIF(p_sub_rol, ''), sub_rol),
        turno = COALESCE(NULLIF(p_turno, ''), turno),
        telefono = COALESCE(v_clean_phone, ''),
        direccion = COALESCE(v_clean_address, ''),
        institucion = p_institucion,
        dispositivo_vinculado_id = COALESCE(NULLIF(p_extension, ''), dispositivo_vinculado_id),
        areas_ids = COALESCE(p_areas, areas_ids),
        estado = CASE WHEN p_is_active THEN 'Activo' ELSE 'Inactivo' END,
        updated_at = now()
    WHERE email = v_user_email OR user_id = p_user_id::text;

    IF p_extension IS NOT NULL AND p_extension <> '' THEN
        INSERT INTO public.briana_extensiones (usuario, extension, turno, fecha)
        VALUES (v_username, p_extension, COALESCE(NULLIF(p_turno, ''), 'Mañana'), now());
    END IF;

    RETURN jsonb_build_object('success', true, 'message', 'Usuario actualizado con éxito');
END;
$function$;
