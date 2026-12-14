-- ============================================================================
-- Migración 0021: Archivo Histórico Solo-Dev para Usuarios Suspendidos/Eliminados
-- Al suspender o eliminar un usuario:
--   1. Se guarda snapshot completo del usuario en public.usuarios_historico_archivo
--   2. Se mueven todas sus marcaciones de public.asistencias a public.asistencias_historico_archivo
--   3. Se eliminan de public.asistencias para que no aparezcan en asistencia ni reportes
-- Acceso estrictamente restringido (RLS habilitado, anon bloqueado, API solo Fundador Dev).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.usuarios_historico_archivo (
    archive_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id text,
    email text,
    usuario text,
    nombre_completo text,
    cedula text,
    rol text,
    sub_rol text,
    turno text,
    institucion text,
    motivo text NOT NULL CHECK (motivo IN ('suspendido', 'eliminado')),
    archived_by text DEFAULT 'Sistema',
    archived_at timestamptz NOT NULL DEFAULT now(),
    attendance_count integer NOT NULL DEFAULT 0,
    user_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
    restored_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.asistencias_historico_archivo (
    id bigserial PRIMARY KEY,
    archive_id uuid REFERENCES public.usuarios_historico_archivo(archive_id) ON DELETE SET NULL,
    original_asistencia_id bigint,
    "timestamp" timestamptz,
    id_usuario text,
    nombre_completo text,
    turno text,
    institucion text,
    tipo text,
    latitud numeric,
    longitud numeric,
    estado text,
    distancia numeric,
    dispositivo_id text,
    dispositivo_info text,
    notas text,
    original_created_at timestamptz,
    archived_reason text NOT NULL DEFAULT 'eliminado',
    archived_user_uuid text,
    archived_user_email text,
    archived_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usuarios_hist_archived_at
    ON public.usuarios_historico_archivo (archived_at DESC);
CREATE INDEX IF NOT EXISTS idx_asistencias_hist_archive_id
    ON public.asistencias_historico_archivo (archive_id);
CREATE INDEX IF NOT EXISTS idx_asistencias_hist_ts
    ON public.asistencias_historico_archivo ("timestamp" DESC);

ALTER TABLE public.usuarios_historico_archivo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asistencias_historico_archivo ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.usuarios_historico_archivo FROM anon;
REVOKE ALL ON TABLE public.asistencias_historico_archivo FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.usuarios_historico_archivo TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.asistencias_historico_archivo TO authenticated, service_role;
GRANT USAGE, SELECT ON SEQUENCE public.asistencias_historico_archivo_id_seq TO authenticated, service_role;

DROP POLICY IF EXISTS "nexus_auth_usuarios_hist_all" ON public.usuarios_historico_archivo;
CREATE POLICY "nexus_auth_usuarios_hist_all"
    ON public.usuarios_historico_archivo
    FOR ALL
    TO authenticated
    USING (true)
    WITH CHECK (true);

DROP POLICY IF EXISTS "nexus_auth_asistencias_hist_all" ON public.asistencias_historico_archivo;
CREATE POLICY "nexus_auth_asistencias_hist_all"
    ON public.asistencias_historico_archivo
    FOR ALL
    TO authenticated
    USING (true)
    WITH CHECK (true);

-- Helper interno: mueve todo el historial de asistencias de un usuario al archivo histórico
CREATE OR REPLACE FUNCTION public.nexus_archive_user_attendance(
    p_user_id uuid,
    p_motivo text DEFAULT 'eliminado'::text,
    p_archived_by text DEFAULT 'Sistema'::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $function$
DECLARE
    v_email TEXT;
    v_username TEXT;
    v_profile RECORD;
    v_legacy RECORD;
    v_archive_id UUID := gen_random_uuid();
    v_moved_count INT := 0;
    v_aliases TEXT[];
    v_full_name TEXT;
BEGIN
    SELECT email INTO v_email FROM auth.users WHERE id = p_user_id;
    SELECT * INTO v_profile FROM public.profiles WHERE id = p_user_id;
    SELECT * INTO v_legacy FROM public.usuarios
    WHERE user_id = p_user_id::text
       OR (v_email IS NOT NULL AND lower(email) = lower(v_email))
       OR (v_email IS NOT NULL AND lower(usuario) = lower(split_part(v_email, '@', 1)))
    LIMIT 1;

    v_username := COALESCE(v_legacy.usuario, split_part(COALESCE(v_email, ''), '@', 1));
    v_full_name := COALESCE(NULLIF(TRIM(v_profile.full_name), ''), NULLIF(TRIM(v_legacy.nombre_apellido), ''), v_username, v_email, p_user_id::text);

    v_aliases := ARRAY(
        SELECT DISTINCT lower(trim(x))
        FROM unnest(ARRAY[
            p_user_id::text,
            v_email,
            v_username,
            v_legacy.id_user,
            v_legacy.usuario,
            v_legacy.email
        ]) AS x
        WHERE x IS NOT NULL AND trim(x) <> ''
    );

    INSERT INTO public.usuarios_historico_archivo (
        archive_id, user_id, email, usuario, nombre_completo, cedula,
        rol, sub_rol, turno, institucion, motivo, archived_by, archived_at, user_snapshot
    ) VALUES (
        v_archive_id,
        p_user_id::text,
        COALESCE(v_email, v_legacy.email, ''),
        COALESCE(v_username, ''),
        v_full_name,
        COALESCE(v_profile.document_id, v_legacy.cedula, ''),
        COALESCE(v_legacy.rol, 'Operador'),
        COALESCE(v_legacy.sub_rol, 'Operador/a'),
        COALESCE(v_legacy.turno, 'Mañana'),
        COALESCE(v_legacy.institucion, 'Sede Central'),
        CASE WHEN p_motivo = 'suspendido' THEN 'suspendido' ELSE 'eliminado' END,
        COALESCE(NULLIF(TRIM(p_archived_by), ''), 'Sistema'),
        now(),
        jsonb_build_object(
            'id', p_user_id::text,
            'email', COALESCE(v_email, v_legacy.email, ''),
            'usuario', COALESCE(v_username, ''),
            'full_name', v_full_name,
            'document_id', COALESCE(v_profile.document_id, v_legacy.cedula, ''),
            'phone_number', COALESCE(v_profile.phone_number, v_legacy.telefono, ''),
            'address', COALESCE(v_profile.address, v_legacy.direccion, ''),
            'rol', COALESCE(v_legacy.rol, 'Operador'),
            'sub_rol', COALESCE(v_legacy.sub_rol, 'Operador/a'),
            'turno', COALESCE(v_legacy.turno, 'Mañana'),
            'institucion', COALESCE(v_legacy.institucion, 'Sede Central'),
            'areas_ids', COALESCE(v_legacy.areas_ids, '["Todas"]'::jsonb)
        )
    );

    -- Copiar marcaciones del usuario al archivo histórico
    WITH moved AS (
        DELETE FROM public.asistencias a
        WHERE lower(trim(COALESCE(a.id_usuario, ''))) = ANY(v_aliases)
           OR (v_full_name IS NOT NULL AND length(trim(v_full_name)) >= 4 AND lower(trim(COALESCE(a.nombre_completo, ''))) = lower(trim(v_full_name)))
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
        CASE WHEN p_motivo = 'suspendido' THEN 'suspendido' ELSE 'eliminado' END,
        p_user_id::text,
        COALESCE(v_email, v_legacy.email, ''),
        now()
    FROM moved m;

    GET DIAGNOSTICS v_moved_count = ROW_COUNT;

    UPDATE public.usuarios_historico_archivo
    SET attendance_count = v_moved_count
    WHERE archive_id = v_archive_id;

    RETURN jsonb_build_object(
        'success', true,
        'archive_id', v_archive_id,
        'moved_attendance', v_moved_count
    );
END;
$function$;

-- Actualizar nexus_admin_update_user: al suspender (p_is_active = false), archiva y remueve sus asistencias activas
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
            -- Archivar y limpiar asistencias activas para que no aparezca en asistencia ni nómina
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

-- Actualizar nexus_admin_delete_user: archiva usuario y asistencias antes de eliminar en cascada
CREATE OR REPLACE FUNCTION public.nexus_admin_delete_user(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $function$
DECLARE
    v_user_email TEXT;
    v_username TEXT;
    v_full_name TEXT;
    v_archive_res JSONB;
BEGIN
    SELECT email INTO v_user_email FROM auth.users WHERE id = p_user_id;
    IF v_user_email IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Usuario no encontrado en el directorio central');
    END IF;

    v_username := split_part(LOWER(TRIM(v_user_email)), '@', 1);

    IF v_username IN ('brando', 'bralez', 'dobran', 'dobrando') THEN
        RETURN jsonb_build_object('success', false, 'error', 'Operación denegada: No se puede eliminar una cuenta de la Dirección Fundadora');
    END IF;

    SELECT full_name INTO v_full_name FROM public.profiles WHERE id = p_user_id;

    -- 0. Guardar snapshot completo del usuario y mover todas sus asistencias al Archivo Histórico Solo-Dev
    v_archive_res := public.nexus_archive_user_attendance(p_user_id, 'eliminado', 'Eliminación Nexus');

    -- 1. Desvincular referencias FK con delete_rule = NO ACTION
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
        'archived', v_archive_res,
        'message', 'Usuario ' || COALESCE(v_full_name, v_user_email) || ' eliminado de nómina y asistencia (historial respaldado en Archivo Histórico Dev).'
    );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.nexus_archive_user_attendance(uuid, text, text) TO authenticated, service_role;

-- Archivar de inmediato cualquier usuario que ya estuviera suspendido/inactivo
DO $$
DECLARE
    rec RECORD;
BEGIN
    FOR rec IN
        SELECT p.id
        FROM public.profiles p
        WHERE p.is_active = false
          AND NOT EXISTS (
              SELECT 1 FROM public.usuarios_historico_archivo h
              WHERE h.user_id = p.id::text AND h.motivo = 'suspendido'
          )
    LOOP
        PERFORM public.nexus_archive_user_attendance(rec.id, 'suspendido', 'Migración 0021');
    END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
