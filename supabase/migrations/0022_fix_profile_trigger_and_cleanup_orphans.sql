-- ============================================================================
-- Migración 0022:
--   1. Corrige triggers de public.profiles que revertían silenciosamente
--      is_active y document_id incluso cuando los modificaba un Admin RPC.
--   2. Endurece nexus_admin_update_user (con nexus.admin_bypass local) y
--      nexus_admin_get_users (verificando is_active + banned_until + estado).
--   3. Limpieza de integridad 1:1 Nexus ↔ ASYS:
--      - Vincula Kamily Arce (karce/user055) y preserva historial de
--        Cristian Flores, Stivenson Ascanio y Norlianys Ariza.
--      - Corrige las 39 filas activas con turno/estado desplazados.
--      - Sincroniza profiles.is_active = false para cuentas suspendidas
--        (banned_until > now()) y archiva sus marcaciones.
--      - Archiva (solo Dev) y remueve las 10 filas fantasma de public.usuarios
--        que no existen en auth.users (incluyendo Maria Goncalves, etc.).
--      - Archiva (solo Dev) y remueve todas las asistencias huérfanas de
--        ex-usuarios / suspendidos de public.asistencias.
-- ============================================================================

-- 1. Corregir trigger fn_enforce_profile_update_frequency para respetar bypass de Admin RPC
CREATE OR REPLACE FUNCTION public.fn_enforce_profile_update_frequency()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
    -- Permitir modificaciones administrativas ejecutadas desde RPCs SECURITY DEFINER de Nexus
    IF current_setting('nexus.admin_bypass', true) = 'on' THEN
        NEW.updated_at := timezone('utc', now());
        RETURN NEW;
    END IF;

    -- Bloqueo absoluto de campos protegidos para auto-edición de usuarios finales
    NEW.document_id := OLD.document_id;
    NEW.is_active   := OLD.is_active;

    -- Verificar cuota semanal solo cuando cambian campos de frecuencia limitada
    IF (NEW.phone_number IS DISTINCT FROM OLD.phone_number)
    OR (NEW.address      IS DISTINCT FROM OLD.address)
    THEN
        IF OLD.last_profile_edit_at IS NOT NULL
        AND OLD.last_profile_edit_at > (now() - INTERVAL '7 days')
        THEN
            RAISE EXCEPTION
                'Restricción de edición de perfil: se permite 1 actualización cada 7 días. '
                'Última edición: %. Próxima edición permitida: %.',
                OLD.last_profile_edit_at::DATE,
                (OLD.last_profile_edit_at + INTERVAL '7 days')::DATE;
        END IF;
        NEW.last_profile_edit_at    := now();
        NEW.profile_edit_count_week := COALESCE(OLD.profile_edit_count_week, 0) + 1;
    END IF;

    NEW.updated_at := timezone('utc', now());
    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.check_profile_cooldown_enforce()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    -- Permitir ediciones y liberaciones de cooldown desde Admin RPC
    IF current_setting('nexus.admin_bypass', true) = 'on' THEN
        NEW.updated_at := NOW();
        RETURN NEW;
    END IF;

    IF OLD.last_profile_edit_at IS NOT NULL THEN
        IF (OLD.phone_number IS DISTINCT FROM NEW.phone_number OR OLD.address IS DISTINCT FROM NEW.address) THEN
            IF (OLD.last_profile_edit_at + INTERVAL '7 days') > NOW() THEN
                RAISE EXCEPTION 'Restricción de Gobernanza: Debe transcurrir un período mínimo de 7 días continuos entre modificaciones de perfil personal.';
            END IF;
        END IF;
    END IF;

    IF (OLD.phone_number IS DISTINCT FROM NEW.phone_number OR OLD.address IS DISTINCT FROM NEW.address) THEN
        NEW.last_profile_edit_at = NOW();
        NEW.profile_edit_count_week = COALESCE(OLD.profile_edit_count_week, 0) + 1;
    END IF;

    NEW.updated_at = NOW();
    RETURN NEW;
END;
$function$;

-- 2. Actualizar nexus_admin_update_user activando nexus.admin_bypass local a la transacción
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
    v_archive_res JSONB := NULL;
BEGIN
    -- Habilitar bypass transaccional de triggers de auto-edición para operaciones de Admin
    PERFORM set_config('nexus.admin_bypass', 'on', true);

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

    -- 2. Bloqueo / Reactivación real en Supabase Auth + revocación inmediata de sesiones + archivo de historial
    IF p_is_active IS NOT NULL THEN
        IF p_is_active = false THEN
            UPDATE auth.users
            SET banned_until = '2099-12-31 23:59:59+00'::timestamptz,
                updated_at = now()
            WHERE id = p_user_id;
            DELETE FROM auth.sessions WHERE user_id = p_user_id;
            v_archive_res := public.nexus_archive_user_attendance(p_user_id, 'suspendido', 'Suspensión Nexus');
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
        'archived', v_archive_res,
        'message', CASE
            WHEN p_is_active = false THEN 'Acceso suspendido, sesiones revocadas e historial archivado solo para Dev'
            WHEN p_is_active = true AND NOT v_has_role AND p_full_name IS NULL THEN 'Acceso reactivado con éxito'
            ELSE 'Usuario actualizado y sincronizado en Nexus, ASYS y Oriana'
        END
    );
END;
$function$;

-- 3. Endurecer nexus_admin_get_users para validar profiles.is_active + auth.users.banned_until + usuarios.estado
CREATE OR REPLACE FUNCTION public.nexus_admin_get_users(p_search text DEFAULT ''::text, p_role text DEFAULT ''::text, p_status text DEFAULT ''::text)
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
            (
                COALESCE(p.is_active, true)
                AND (u.banned_until IS NULL OR u.banned_until <= now())
                AND LOWER(COALESCE(leg.estado, 'Activo')) <> 'inactivo'
            ) as is_active,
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
            AND (
                p_status = ''
                OR (
                    p_status = 'active'
                    AND COALESCE(p.is_active, true) = true
                    AND (u.banned_until IS NULL OR u.banned_until <= now())
                    AND LOWER(COALESCE(leg.estado, 'Activo')) <> 'inactivo'
                )
                OR (
                    p_status = 'inactive'
                    AND (
                        COALESCE(p.is_active, true) = false
                        OR (u.banned_until IS NOT NULL AND u.banned_until > now())
                        OR LOWER(COALESCE(leg.estado, 'Activo')) = 'inactivo'
                    )
                )
            )
        ORDER BY u.created_at DESC
    ) u_row;

    RETURN COALESCE(v_result, '[]'::jsonb);
END;
$function$;

-- 4. Reparación integral de datos y archivado histórico de fantasmas / suspendidos
DO $$
DECLARE
    rec RECORD;
    v_archive_id UUID;
    v_moved INT;
    v_kamily_id UUID;
    v_cristian_id UUID;
    v_stivenson_id UUID;
    v_norly_id UUID;
BEGIN
    PERFORM set_config('nexus.admin_bypass', 'on', true);

    -- 4a. Vincular Kamily Arce (karce / user055) con su cuenta real en auth.users
    SELECT id INTO v_kamily_id FROM auth.users WHERE lower(email) = 'kamrce@impress.com' LIMIT 1;
    IF v_kamily_id IS NOT NULL THEN
        UPDATE public.usuarios
        SET email = 'kamrce@impress.com',
            user_id = v_kamily_id::text,
            nombre_apellido = 'Kamily Arce',
            cedula = '32019971',
            turno = 'Tarde',
            estado = 'Activo',
            updated_at = now()
        WHERE lower(usuario) = 'karce' OR id_user = 'user055';
    END IF;

    -- 4b. Unificar asistencias históricas de 3 usuarios activos cuyos IDs legacy variaban en ortografía
    SELECT id INTO v_cristian_id FROM auth.users WHERE lower(email) = 'cristian@impress.com' LIMIT 1;
    IF v_cristian_id IS NOT NULL THEN
        UPDATE public.asistencias
        SET id_usuario = v_cristian_id::text, nombre_completo = 'Cristian Flores'
        WHERE lower(trim(coalesce(id_usuario,''))) = 'user079';
    END IF;

    SELECT id INTO v_stivenson_id FROM auth.users WHERE lower(email) = 'sascanio@impress.com' LIMIT 1;
    IF v_stivenson_id IS NOT NULL THEN
        UPDATE public.asistencias
        SET id_usuario = v_stivenson_id::text, nombre_completo = 'Stivenson Ascanio'
        WHERE lower(trim(coalesce(id_usuario,''))) = 'user119';
    END IF;

    SELECT id INTO v_norly_id FROM auth.users WHERE lower(email) = 'norly@impress.com' LIMIT 1;
    IF v_norly_id IS NOT NULL THEN
        UPDATE public.asistencias
        SET id_usuario = v_norly_id::text, nombre_completo = 'Norlianys Ariza'
        WHERE lower(trim(coalesce(id_usuario,''))) = 'user103';
    END IF;

    -- 4c. Reparar las 39 filas activas con columnas turno/estado desplazadas (Mañana/Tarde/Mixto en estado)
    UPDATE public.usuarios
    SET turno = CASE WHEN UPPER(COALESCE(turno, '')) = 'COMPLETO' OR COALESCE(TRIM(turno), '') = '' THEN estado ELSE turno END,
        estado = 'Activo',
        updated_at = now()
    WHERE estado IN ('Mañana', 'Tarde', 'Mixto');

    -- 4d. Alinear user_id = auth.users.id::text en todas las filas de public.usuarios con match en auth.users
    UPDATE public.usuarios u
    SET id_user = CASE
            WHEN COALESCE(TRIM(u.id_user), '') = '' AND u.user_id IS NOT NULL AND u.user_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-' THEN u.user_id
            ELSE u.id_user
        END,
        user_id = au.id::text,
        email = LOWER(TRIM(au.email)),
        updated_at = now()
    FROM auth.users au
    WHERE (u.email IS NOT NULL AND lower(u.email) = lower(au.email))
       OR (u.user_id = au.id::text);

    -- 4e. Sincronizar profiles.is_active = false para cuentas suspendidas (banned_until > now() o usuarios.estado = 'Inactivo')
    UPDATE public.profiles p
    SET is_active = false,
        updated_at = now()
    FROM auth.users au
    LEFT JOIN public.usuarios u ON (u.user_id = au.id::text OR lower(u.email) = lower(au.email))
    WHERE p.id = au.id
      AND (
          (au.banned_until IS NOT NULL AND au.banned_until > now())
          OR LOWER(COALESCE(u.estado, '')) = 'inactivo'
      );

    -- Asegurar banned_until también en quienes tenían estado = 'Inactivo'
    UPDATE auth.users au
    SET banned_until = COALESCE(au.banned_until, '2099-12-31 23:59:59+00'::timestamptz),
        updated_at = now()
    FROM public.profiles p
    WHERE p.id = au.id AND p.is_active = false AND (au.banned_until IS NULL OR au.banned_until <= now());

    -- Archivar snapshot + asistencias activas de todos los usuarios suspendidos/inactivos
    FOR rec IN
        SELECT p.id
        FROM public.profiles p
        WHERE p.is_active = false
          AND NOT EXISTS (
              SELECT 1 FROM public.usuarios_historico_archivo h
              WHERE h.user_id = p.id::text AND h.motivo = 'suspendido'
          )
    LOOP
        PERFORM public.nexus_archive_user_attendance(rec.id, 'suspendido', 'Limpieza Integridad 0022');
    END LOOP;

    -- 4f. Archivar y eliminar filas fantasma de public.usuarios que NO existen en auth.users
    --     (ej: Maria Goncalves, Andy Melean, Dayberth Sanoja, Denangel Ruth, Jose Ferrer,
    --          Kenyerley Bueno, Nesmary Machado, Sebastian Reveron, Stefany Soto, William Gihens)
    FOR rec IN
        SELECT u.*
        FROM public.usuarios u
        WHERE NOT EXISTS (
            SELECT 1 FROM auth.users au
            WHERE u.user_id = au.id::text
               OR (u.email IS NOT NULL AND lower(u.email) = lower(au.email))
        )
    LOOP
        v_archive_id := gen_random_uuid();

        INSERT INTO public.usuarios_historico_archivo (
            archive_id, user_id, email, usuario, nombre_completo, cedula,
            rol, sub_rol, turno, institucion, motivo, archived_by, archived_at, user_snapshot
        ) VALUES (
            v_archive_id,
            COALESCE(rec.user_id, rec.id_user, rec.usuario),
            COALESCE(rec.email, ''),
            COALESCE(rec.usuario, ''),
            COALESCE(NULLIF(TRIM(rec.nombre_apellido), ''), rec.usuario, 'Ex-usuario'),
            COALESCE(rec.cedula, ''),
            COALESCE(rec.rol, 'Operador'),
            COALESCE(rec.sub_rol, 'Operador/a'),
            COALESCE(rec.turno, 'Mañana'),
            COALESCE(rec.institucion, 'Sede Central'),
            'eliminado',
            'Limpieza Integridad 0022',
            now(),
            to_jsonb(rec)
        );

        WITH moved AS (
            DELETE FROM public.asistencias a
            WHERE (
                COALESCE(TRIM(rec.id_user), '') <> ''
                AND lower(trim(coalesce(a.id_usuario,''))) = lower(trim(rec.id_user))
                AND (
                    COALESCE(TRIM(rec.nombre_apellido),'') = ''
                    OR lower(trim(coalesce(a.nombre_completo,''))) LIKE '%' || lower(split_part(trim(rec.nombre_apellido), ' ', 1)) || '%'
                )
            )
            OR (
                COALESCE(TRIM(rec.usuario), '') <> ''
                AND lower(trim(coalesce(a.id_usuario,''))) = lower(trim(rec.usuario))
            )
            OR (
                length(trim(coalesce(rec.nombre_apellido,''))) >= 5
                AND lower(trim(coalesce(a.nombre_completo,''))) = lower(trim(rec.nombre_apellido))
            )
            RETURNING a.*
        )
        INSERT INTO public.asistencias_historico_archivo (
            archive_id, original_asistencia_id, "timestamp", id_usuario, nombre_completo,
            turno, institucion, tipo, latitud, longitud, estado, distancia,
            dispositivo_id, dispositivo_info, notas, original_created_at,
            archived_reason, archived_user_uuid, archived_user_email, archived_at
        )
        SELECT
            v_archive_id, m.id, m."timestamp", m.id_usuario, m.nombre_completo,
            m.turno, m.institucion, m.tipo, m.latitud, m.longitud, m.estado, m.distancia,
            m.dispositivo_id, m.dispositivo_info, m.notas, m.created_at,
            'eliminado',
            COALESCE(rec.user_id, rec.id_user, rec.usuario),
            COALESCE(rec.email, ''),
            now()
        FROM moved m;

        GET DIAGNOSTICS v_moved = ROW_COUNT;

        UPDATE public.usuarios_historico_archivo
        SET attendance_count = v_moved
        WHERE archive_id = v_archive_id;

        DELETE FROM public.usuarios WHERE usuario = rec.usuario;
    END LOOP;

    -- 4g. Archivar y limpiar todas las marcaciones huérfanas restantes en public.asistencias
    --     cuyo colaborador ya no existe o está suspendido/inactivo en Nexus
    FOR rec IN
        SELECT
            COALESCE(NULLIF(TRIM(a.nombre_completo), ''), COALESCE(NULLIF(TRIM(a.id_usuario), ''), 'Desconocido')) AS grp_name,
            MIN(a.id_usuario) AS sample_id,
            COUNT(*) AS cnt
        FROM public.asistencias a
        WHERE NOT EXISTS (
            SELECT 1
            FROM auth.users au
            JOIN public.profiles p ON p.id = au.id
            LEFT JOIN public.usuarios u ON (u.user_id = au.id::text OR (u.email IS NOT NULL AND lower(u.email) = lower(au.email)))
            WHERE p.is_active = true
              AND (au.banned_until IS NULL OR au.banned_until <= now())
              AND LOWER(COALESCE(u.estado, 'Activo')) <> 'inactivo'
              AND (
                  lower(trim(coalesce(a.id_usuario,''))) IN (
                      lower(au.id::text),
                      lower(coalesce(au.email,'')),
                      lower(split_part(coalesce(au.email,''), '@', 1)),
                      lower(coalesce(u.id_user,'')),
                      lower(coalesce(u.usuario,''))
                  )
                  OR (length(trim(coalesce(p.full_name,''))) >= 4 AND lower(trim(coalesce(a.nombre_completo,''))) = lower(trim(p.full_name)))
                  OR (length(trim(coalesce(u.nombre_apellido,''))) >= 4 AND lower(trim(coalesce(a.nombre_completo,''))) = lower(trim(u.nombre_apellido)))
              )
        )
        GROUP BY 1
    LOOP
        -- Reutilizar archivo existente por nombre si ya fue creado en pasos 4e/4f
        SELECT archive_id INTO v_archive_id
        FROM public.usuarios_historico_archivo
        WHERE lower(trim(nombre_completo)) = lower(trim(rec.grp_name))
        ORDER BY archived_at DESC
        LIMIT 1;

        IF v_archive_id IS NULL THEN
            v_archive_id := gen_random_uuid();
            INSERT INTO public.usuarios_historico_archivo (
                archive_id, user_id, email, usuario, nombre_completo, cedula,
                rol, sub_rol, turno, institucion, motivo, archived_by, archived_at, user_snapshot
            ) VALUES (
                v_archive_id,
                COALESCE(rec.sample_id, ''),
                '',
                COALESCE(rec.sample_id, ''),
                rec.grp_name,
                '',
                'Operador',
                'Ex-Colaborador',
                'N/A',
                'Sede Central',
                'eliminado',
                'Limpieza Histórica 0022',
                now(),
                jsonb_build_object('legacy_id', rec.sample_id, 'full_name', rec.grp_name, 'source', 'asistencias_orphan_cleanup')
            );
        END IF;

        WITH moved AS (
            DELETE FROM public.asistencias a
            WHERE COALESCE(NULLIF(TRIM(a.nombre_completo), ''), COALESCE(NULLIF(TRIM(a.id_usuario), ''), 'Desconocido')) = rec.grp_name
              AND NOT EXISTS (
                  SELECT 1
                  FROM auth.users au
                  JOIN public.profiles p ON p.id = au.id
                  LEFT JOIN public.usuarios u ON (u.user_id = au.id::text OR (u.email IS NOT NULL AND lower(u.email) = lower(au.email)))
                  WHERE p.is_active = true
                    AND (au.banned_until IS NULL OR au.banned_until <= now())
                    AND LOWER(COALESCE(u.estado, 'Activo')) <> 'inactivo'
                    AND (
                        lower(trim(coalesce(a.id_usuario,''))) IN (
                            lower(au.id::text),
                            lower(coalesce(au.email,'')),
                            lower(split_part(coalesce(au.email,''), '@', 1)),
                            lower(coalesce(u.id_user,'')),
                            lower(coalesce(u.usuario,''))
                        )
                        OR (length(trim(coalesce(p.full_name,''))) >= 4 AND lower(trim(coalesce(a.nombre_completo,''))) = lower(trim(p.full_name)))
                        OR (length(trim(coalesce(u.nombre_apellido,''))) >= 4 AND lower(trim(coalesce(a.nombre_completo,''))) = lower(trim(u.nombre_apellido)))
                    )
              )
            RETURNING a.*
        )
        INSERT INTO public.asistencias_historico_archivo (
            archive_id, original_asistencia_id, "timestamp", id_usuario, nombre_completo,
            turno, institucion, tipo, latitud, longitud, estado, distancia,
            dispositivo_id, dispositivo_info, notas, original_created_at,
            archived_reason, archived_user_uuid, archived_user_email, archived_at
        )
        SELECT
            v_archive_id, m.id, m."timestamp", m.id_usuario, m.nombre_completo,
            m.turno, m.institucion, m.tipo, m.latitud, m.longitud, m.estado, m.distancia,
            m.dispositivo_id, m.dispositivo_info, m.notas, m.created_at,
            'eliminado',
            COALESCE(rec.sample_id, ''),
            '',
            now()
        FROM moved m;

        GET DIAGNOSTICS v_moved = ROW_COUNT;

        UPDATE public.usuarios_historico_archivo
        SET attendance_count = COALESCE(attendance_count, 0) + v_moved
        WHERE archive_id = v_archive_id;
    END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
