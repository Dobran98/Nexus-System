-- ============================================================================
-- Migración 0020: Sincronización 1:1 Nexus ↔ ASYS ↔ Oriana + RPC Eliminar Usuario
-- Garantiza que Crear, Editar y Eliminar desde Gestión de Usuarios de Nexus
-- impacte en tiempo real a auth.users, profiles, user_roles, usuarios y extensiones.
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
        SELECT id INTO v_role_id FROM public.roles WHERE name IN ('analista_operador', 'multi_operator') LIMIT 1;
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

    IF v_role_id IS NOT NULL THEN
        INSERT INTO public.user_roles (user_id, role_id)
        VALUES (v_new_id, v_role_id)
        ON CONFLICT (user_id, role_id) DO NOTHING;
    END IF;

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
            WHEN p_role_name = 'coordinador' THEN 'Coordinador'
            WHEN p_role_name = 'supervisor' THEN 'Supervisor'
            WHEN p_role_name = 'data_analyst' THEN 'Analista'
            ELSE 'Operador'
        END,
        COALESCE(NULLIF(p_sub_rol, ''), 'Operador/a'),
        COALESCE(NULLIF(p_turno, ''), 'Mañana'),
        p_document_id,
        v_clean_email,
        COALESCE(NULLIF(TRIM(p_institucion), ''), 'Sede Central'),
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
        clave = EXCLUDED.clave,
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

    RETURN jsonb_build_object(
        'success', true,
        'user_id', v_new_id,
        'extension', v_ext,
        'message', 'Usuario corporativo registrado y sincronizado en Nexus, ASYS y Oriana.'
    );
END;
$function$;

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
    v_updated_legacy INT := 0;
    v_effective_rol TEXT;
    v_profile RECORD;
BEGIN
    SELECT email INTO v_user_email FROM auth.users WHERE id = p_user_id;
    IF v_user_email IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Usuario no encontrado');
    END IF;
    v_username := split_part(LOWER(TRIM(v_user_email)), '@', 1);

    -- 1. Actualizar perfil institucional (o crearlo si faltaba)
    INSERT INTO public.profiles (id, full_name, document_id, phone_number, address, is_active, created_at, updated_at)
    VALUES (
        p_user_id,
        COALESCE(NULLIF(TRIM(p_full_name), ''), v_username),
        NULLIF(TRIM(p_document_id), ''),
        NULLIF(TRIM(p_phone), ''),
        NULLIF(TRIM(p_address), ''),
        COALESCE(p_is_active, true),
        now(),
        now()
    )
    ON CONFLICT (id) DO UPDATE SET
        full_name = COALESCE(NULLIF(TRIM(p_full_name), ''), public.profiles.full_name),
        document_id = COALESCE(NULLIF(TRIM(p_document_id), ''), public.profiles.document_id),
        phone_number = CASE WHEN p_phone IS NOT NULL THEN NULLIF(TRIM(p_phone), '') ELSE public.profiles.phone_number END,
        address = CASE WHEN p_address IS NOT NULL THEN NULLIF(TRIM(p_address), '') ELSE public.profiles.address END,
        is_active = COALESCE(p_is_active, public.profiles.is_active),
        last_profile_edit_at = CASE WHEN p_reset_cooldown THEN NULL ELSE public.profiles.last_profile_edit_at END,
        profile_edit_count_week = CASE WHEN p_reset_cooldown THEN 0 ELSE public.profiles.profile_edit_count_week END,
        updated_at = now();

    SELECT * INTO v_profile FROM public.profiles WHERE id = p_user_id;

    -- 1b. Sincronizar metadata en auth.users
    IF p_full_name IS NOT NULL OR p_document_id IS NOT NULL THEN
        UPDATE auth.users
        SET raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb)
            || CASE WHEN p_full_name IS NOT NULL AND TRIM(p_full_name) <> '' THEN jsonb_build_object('full_name', TRIM(p_full_name)) ELSE '{}'::jsonb END
            || CASE WHEN p_document_id IS NOT NULL AND TRIM(p_document_id) <> '' THEN jsonb_build_object('document_id', TRIM(p_document_id)) ELSE '{}'::jsonb END,
            updated_at = now()
        WHERE id = p_user_id;
    END IF;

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
        WHERE lower(email) = lower(v_user_email) OR user_id = p_user_id::text OR lower(usuario) = lower(v_username);
    END IF;

    -- 4. Cambio de rol oficial en user_roles solo si se envió p_role_name
    IF v_has_role THEN
        SELECT id INTO v_role_id FROM public.roles WHERE name = p_role_name LIMIT 1;
        IF v_role_id IS NOT NULL THEN
            DELETE FROM public.user_roles WHERE user_id = p_user_id;
            INSERT INTO public.user_roles (user_id, role_id) VALUES (p_user_id, v_role_id);
        END IF;
    END IF;

    v_effective_rol := CASE
        WHEN p_role_name IN ('superadmin', 'fundador_dev') THEN 'Superadmin'
        WHEN p_role_name IN ('admin', 'module_admin', 'coordinador_general') THEN 'Admin'
        WHEN p_role_name = 'coordinador' THEN 'Coordinador'
        WHEN p_role_name = 'supervisor' THEN 'Supervisor'
        WHEN p_role_name = 'data_analyst' THEN 'Analista'
        ELSE 'Operador'
    END;

    -- 5. Sincronizar tabla compartida public.usuarios (ASYS, Oriana, Briana, etc.)
    UPDATE public.usuarios
    SET
        user_id = p_user_id::text,
        email = LOWER(TRIM(v_user_email)),
        nombre_apellido = COALESCE(NULLIF(TRIM(p_full_name), ''), nombre_apellido),
        cedula = COALESCE(NULLIF(TRIM(p_document_id), ''), cedula),
        rol = CASE WHEN v_has_role THEN v_effective_rol ELSE rol END,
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
    WHERE user_id = p_user_id::text OR lower(email) = lower(v_user_email) OR lower(usuario) = lower(v_username);

    GET DIAGNOSTICS v_updated_legacy = ROW_COUNT;

    -- Si por alguna razón el usuario no tenía fila en public.usuarios, crearla sincronizada
    IF v_updated_legacy = 0 THEN
        INSERT INTO public.usuarios (
            usuario, clave, nombre_apellido, rol, sub_rol, turno, cedula, email,
            institucion, telefono, direccion, user_id, id_user,
            dispositivo_vinculado_id, areas_ids, estado, created_at, updated_at
        ) VALUES (
            v_username,
            COALESCE(NULLIF(TRIM(p_new_password), ''), 'NexusSync2026!'),
            COALESCE(NULLIF(TRIM(p_full_name), ''), v_profile.full_name, v_username),
            CASE WHEN v_has_role THEN v_effective_rol ELSE 'Operador' END,
            COALESCE(NULLIF(TRIM(p_sub_rol), ''), 'Operador/a'),
            COALESCE(NULLIF(TRIM(p_turno), ''), 'Mañana'),
            COALESCE(NULLIF(TRIM(p_document_id), ''), v_profile.document_id, ''),
            LOWER(TRIM(v_user_email)),
            COALESCE(NULLIF(TRIM(p_institucion), ''), 'Sede Central'),
            COALESCE(TRIM(p_phone), v_profile.phone_number, ''),
            COALESCE(TRIM(p_address), v_profile.address, ''),
            p_user_id::text,
            'usr_' || SUBSTRING(REPLACE(p_user_id::text, '-', '') FROM 1 FOR 8),
            COALESCE(NULLIF(TRIM(p_extension), ''), ''),
            COALESCE(p_areas, '["Todas"]'::jsonb),
            CASE WHEN COALESCE(p_is_active, true) THEN 'Activo' ELSE 'Inactivo' END,
            now(),
            now()
        )
        ON CONFLICT (usuario) DO UPDATE SET
            user_id = EXCLUDED.user_id,
            email = EXCLUDED.email,
            nombre_apellido = EXCLUDED.nombre_apellido,
            rol = EXCLUDED.rol,
            sub_rol = EXCLUDED.sub_rol,
            turno = EXCLUDED.turno,
            estado = EXCLUDED.estado,
            updated_at = now();
    END IF;

    IF p_extension IS NOT NULL AND TRIM(p_extension) <> '' THEN
        INSERT INTO public.briana_extensiones (usuario, extension, turno, fecha)
        VALUES (v_username, TRIM(p_extension), COALESCE(NULLIF(TRIM(p_turno), ''), 'Mañana'), now());
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'message', CASE
            WHEN p_is_active = false THEN 'Acceso suspendido y sesiones revocadas con éxito'
            WHEN p_is_active = true AND NOT v_has_role AND p_full_name IS NULL THEN 'Acceso reactivado con éxito'
            ELSE 'Usuario actualizado y sincronizado en Nexus, ASYS y Oriana'
        END
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.nexus_admin_delete_user(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $function$
DECLARE
    v_user_email TEXT;
    v_username TEXT;
    v_full_name TEXT;
BEGIN
    SELECT email INTO v_user_email FROM auth.users WHERE id = p_user_id;
    IF v_user_email IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Usuario no encontrado en el directorio central');
    END IF;

    v_username := split_part(LOWER(TRIM(v_user_email)), '@', 1);

    -- Protección absoluta de cuentas fundadoras
    IF v_username IN ('brando', 'bralez', 'dobran', 'dobrando') THEN
        RETURN jsonb_build_object('success', false, 'error', 'Operación denegada: No se puede eliminar una cuenta de la Dirección Fundadora');
    END IF;

    SELECT full_name INTO v_full_name FROM public.profiles WHERE id = p_user_id;

    -- 1. Desvincular referencias FK con delete_rule = NO ACTION para evitar bloqueos al borrar
    DELETE FROM public.call_assignments WHERE operator_id = p_user_id;
    DELETE FROM public.call_interactions WHERE operator_id = p_user_id;
    DELETE FROM public.incidents WHERE reporter_id = p_user_id;
    DELETE FROM public.oriana_reports WHERE analyst_id = p_user_id;

    -- 2. Eliminar de tablas compartidas de módulos (ASYS, Oriana, Briana)
    DELETE FROM public.briana_extensiones WHERE lower(usuario) = lower(v_username);
    DELETE FROM public.usuarios
    WHERE user_id = p_user_id::text
       OR lower(email) = lower(v_user_email)
       OR lower(usuario) = lower(v_username);

    -- 3. Revocar sesiones y eliminar identidad en Nexus / Supabase Auth
    DELETE FROM auth.sessions WHERE user_id = p_user_id;
    DELETE FROM public.user_roles WHERE user_id = p_user_id;
    DELETE FROM public.profiles WHERE id = p_user_id;
    DELETE FROM auth.users WHERE id = p_user_id;

    RETURN jsonb_build_object(
        'success', true,
        'message', 'Usuario ' || COALESCE(v_full_name, v_user_email) || ' eliminado de Nexus, ASYS, Oriana y todos los módulos vinculados.'
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.nexus_admin_get_users(
    p_search text DEFAULT ''::text,
    p_role text DEFAULT ''::text,
    p_status text DEFAULT ''::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $function$
DECLARE
    v_result JSONB;
BEGIN
    SELECT jsonb_agg(u_row) INTO v_result
    FROM (
        SELECT 
            u.id,
            u.email,
            COALESCE(p.full_name, leg.nombre_apellido, split_part(u.email, '@', 1)) as full_name,
            COALESCE(NULLIF(p.document_id, ''), NULLIF(leg.cedula, ''), 'V-' || SUBSTRING(REPLACE(u.id::text, '-', '') FROM 1 FOR 8)) as document_id,
            COALESCE(NULLIF(p.phone_number, ''), NULLIF(leg.telefono, ''), '') as phone_number,
            COALESCE(NULLIF(p.address, ''), NULLIF(leg.direccion, ''), '') as address,
            COALESCE(p.is_active, true) as is_active,
            p.last_profile_edit_at,
            COALESCE(r.name, 'analista_operador') as role_name,
            COALESCE(NULLIF(leg.sub_rol, ''), 'Operador/a') as sub_rol,
            COALESCE(NULLIF(leg.turno, ''), 'Mañana') as turno,
            COALESCE(NULLIF(leg.institucion, ''), 'Sede Central') as institucion,
            COALESCE(leg.usuario, split_part(u.email, '@', 1)) as legacy_username,
            COALESCE(ext.extension, leg.dispositivo_vinculado_id, '110' || LPAD((ABS(hashtext(u.email)) % 90 + 10)::text, 2, '0')) as extension,
            COALESCE(leg.areas_ids, '["Todas"]'::jsonb) as areas_ids,
            u.created_at,
            u.last_sign_in_at
        FROM auth.users u
        LEFT JOIN public.profiles p ON u.id = p.id
        LEFT JOIN (
            SELECT DISTINCT ON (user_id) user_id, role_id 
            FROM public.user_roles
        ) ur ON u.id = ur.user_id
        LEFT JOIN public.roles r ON ur.role_id = r.id
        LEFT JOIN LATERAL (
            SELECT *
            FROM public.usuarios lu
            WHERE lu.user_id = u.id::text
               OR (lu.email IS NOT NULL AND lower(lu.email) = lower(u.email))
               OR lower(lu.usuario) = lower(split_part(u.email, '@', 1))
            ORDER BY (lu.user_id = u.id::text) DESC, lu.updated_at DESC NULLS LAST
            LIMIT 1
        ) leg ON true
        LEFT JOIN (
            SELECT DISTINCT ON (usuario) usuario, extension 
            FROM public.briana_extensiones 
            ORDER BY usuario, id DESC
        ) ext ON lower(ext.usuario) = lower(COALESCE(leg.usuario, split_part(u.email, '@', 1)))
        WHERE 
            (p_search = '' OR 
             u.email ILIKE '%' || p_search || '%' OR 
             COALESCE(p.full_name, leg.nombre_apellido, '') ILIKE '%' || p_search || '%' OR 
             COALESCE(p.document_id, leg.cedula, '') ILIKE '%' || p_search || '%' OR
             COALESCE(leg.usuario, '') ILIKE '%' || p_search || '%' OR
             COALESCE(ext.extension, '') ILIKE '%' || p_search || '%')
            AND (p_role = '' OR r.name = p_role OR (p_role IN ('multi_operator', 'analista_operador') AND r.name IN ('multi_operator', 'analista_operador', 'data_analyst')))
            AND (p_status = '' OR (p_status = 'active' AND COALESCE(p.is_active, true) = true) OR (p_status = 'inactive' AND COALESCE(p.is_active, true) = false))
        ORDER BY u.created_at DESC
    ) u_row;

    RETURN COALESCE(v_result, '[]'::jsonb);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.nexus_admin_delete_user(uuid) TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';
