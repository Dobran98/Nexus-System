import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@intranet/auth/server';
import { getServiceSupabase, getUserRbacContext } from '@/lib/rbac';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const supabase = createSupabaseServerClient();
    const { data: authData, error: authError } = await supabase.auth.getUser();

    if (authError || !authData?.user) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const email = authData.user.email || '';
    const userId = authData.user.id;

    // Obtener notificaciones directas y globales
    const { data, error } = await (supabase
      .from('nexus_notificaciones') as any)
      .select('*')
      .or(`user_email.eq.${email},user_id.eq.${userId},user_email.eq.global@impress.com`)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Error fetching notifications:', error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const notificaciones = data || [];
    const pendientes = notificaciones.filter((n: any) => n.estado === 'pendiente');
    const completadas = notificaciones.filter((n: any) => n.estado === 'completada');

    return NextResponse.json({
      success: true,
      total: notificaciones.length,
      pendientesCount: pendientes.length,
      completadasCount: completadas.length,
      notificaciones,
    });
  } catch (error: any) {
    console.error('API /api/notificaciones GET error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const supabase = createSupabaseServerClient();
    const { data: authData, error: authError } = await supabase.auth.getUser();

    if (authError || !authData?.user) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const body = await req.json();
    const { id, estado = 'completada', notas_resolucion = '' } = body;

    if (!id) {
      return NextResponse.json({ error: 'ID de notificación requerido' }, { status: 400 });
    }

    const nowIso = new Date().toISOString();
    const updatePayload: any = {
      estado,
      updated_at: nowIso,
    };

    if (estado === 'completada') {
      updatePayload.completada_en = nowIso;
      updatePayload.notas_resolucion = notas_resolucion;
    }

    const safeEmail = String(authData.user.email || '').trim().replace(/["\\,]/g, '');
    const { data, error } = await (supabase
      .from('nexus_notificaciones') as any)
      .update(updatePayload)
      .eq('id', id)
      .or(`user_id.eq.${authData.user.id},user_email.ilike."${safeEmail}",user_email.eq.global@impress.com`)
      .select()
      .maybeSingle();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    if (!data) {
      return NextResponse.json({ error: 'Notificación no encontrada o sin permiso para actualizarla' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      notificacion: data,
      message: 'Actividad reportada como cumplida exitosamente',
    });
  } catch (error: any) {
    console.error('API /api/notificaciones PATCH error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const supabase = createSupabaseServerClient();
    const { data: authData, error: authError } = await supabase.auth.getUser();

    if (authError || !authData?.user) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const rbac = await getUserRbacContext(supabase, authData.user);
    if (!rbac.isSupervisorOrAbove) {
      return NextResponse.json({ error: 'Acceso restringido: Solo Supervisores o superiores pueden emitir avisos.' }, { status: 403 });
    }

    const body = await req.json();
    const {
      titulo,
      descripcion,
      modulo = 'sistema',
      tipo = 'aviso',
      prioridad = 'media',
      enlace = '/',
      target_type = 'user', // 'global' | 'user' | 'role'
      target_email,
      target_user_id,
      target_role,
      popup,
      metadata: bodyMetadata,
    } = body;

    if (!titulo || !descripcion) {
      return NextResponse.json({ error: 'Título y descripción requeridos' }, { status: 400 });
    }

    const resolvedPopup = Boolean(popup ?? bodyMetadata?.popup ?? (prioridad === 'urgente'));
    const metadata = {
      ...(bodyMetadata || {}),
      popup: resolvedPopup,
      broadcast: target_type === 'global',
      target_type,
      author_email: authData.user.email,
      created_by_user_id: authData.user.id,
    };

    // 1. Envío Global a toda la plataforma
    if (target_type === 'global') {
      const { data, error } = await (supabase
        .from('nexus_notificaciones') as any)
        .insert({
          user_id: null,
          user_email: 'global@impress.com',
          titulo,
          descripcion,
          modulo,
          tipo: tipo || 'aviso_global',
          prioridad,
          enlace,
          estado: 'pendiente',
          metadata,
        })
        .select()
        .single();

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }

      return NextResponse.json({
        success: true,
        broadcast: true,
        notificacion: data,
        message: 'Aviso global emitido a todos los usuarios de la plataforma.',
      });
    }

    // 2. Envío por Rol Específico (soporta alias españoles + legacy y funciona sin service_role)
    if (target_type === 'role' && target_role) {
      const db = getServiceSupabase(supabase);
      const roleAliasMap: Record<string, string[]> = {
        analista_operador: ['analista_operador', 'multi_operator', 'operator'],
        multi_operator: ['analista_operador', 'multi_operator', 'operator'],
        supervisor: ['supervisor'],
        coordinador: ['coordinador', 'coordinator'],
        coordinador_general: ['coordinador_general', 'module_admin', 'admin'],
        admin: ['admin', 'module_admin', 'coordinador_general'],
        module_admin: ['admin', 'module_admin', 'coordinador_general'],
        superadmin: ['superadmin'],
        fundador_dev: ['fundador_dev'],
        data_analyst: ['data_analyst', 'analista'],
        auditor: ['auditor'],
      };
      const targetKey = String(target_role).toLowerCase().trim();
      const candidateRoles = roleAliasMap[targetKey] || [targetKey];

      const recipients = new Map<string, { user_id: string | null; user_email: string }>();

      // 2a. Buscar en user_roles (usando sesión autenticada o service_role)
      try {
        const { data: roleUsers } = await (db
          .from('user_roles') as any)
          .select('user_id, roles!inner(name)')
          .in('roles.name', candidateRoles);

        const emailById = new Map<string, string>();
        try {
          const { data: authList } = await db.auth.admin.listUsers({ perPage: 1000 });
          for (const au of authList?.users || []) {
            if (au.id && au.email) emailById.set(au.id, au.email);
          }
        } catch {
          // Sin service_role: se complementará con tabla usuarios
        }

        for (const ru of roleUsers || []) {
          if (!ru.user_id) continue;
          const em = emailById.get(ru.user_id) || '';
          recipients.set(em ? em.toLowerCase() : ru.user_id, { user_id: ru.user_id, user_email: em });
        }
      } catch (roleErr) {
        console.warn('Advertencia consultando user_roles en notificaciones:', roleErr);
      }

      // 2b. Complementar desde tabla legacy usuarios (garantiza envío incluso sin service_role o sin user_roles)
      try {
        const { data: allLegacy } = await (db
          .from('usuarios') as any)
          .select('user_id, email, rol, sub_rol, estado');

        for (const u of allLegacy || []) {
          if (String(u.estado || 'Activo').toLowerCase() === 'inactivo') continue;
          const uEmail = String(u.email || '').trim();
          const comb = `${u.rol || ''} ${u.sub_rol || ''}`.toLowerCase();
          const matchesTarget =
            (targetKey === 'analista_operador' || targetKey === 'multi_operator')
              ? (!comb.includes('superadmin') && !comb.includes('fundador') && !comb.includes('admin') && !comb.includes('coordinador') && !comb.includes('supervisor'))
              : targetKey === 'supervisor'
                ? comb.includes('supervisor')
                : targetKey === 'coordinador'
                  ? (comb.includes('coordinador') && !comb.includes('coordinador general'))
                  : (targetKey === 'coordinador_general' || targetKey === 'admin' || targetKey === 'module_admin')
                    ? (comb.includes('coordinador general') || (comb.includes('admin') && !comb.includes('superadmin')))
                    : targetKey === 'superadmin'
                      ? comb.includes('superadmin')
                      : comb.includes(targetKey);

          if (matchesTarget && (uEmail || u.user_id)) {
            const key = uEmail ? uEmail.toLowerCase() : String(u.user_id);
            if (!recipients.has(key)) {
              recipients.set(key, { user_id: u.user_id || null, user_email: uEmail });
            } else if (uEmail && !recipients.get(key)?.user_email) {
              recipients.set(key, { user_id: recipients.get(key)!.user_id || u.user_id || null, user_email: uEmail });
            }
          }
        }
      } catch (legErr) {
        console.warn('Advertencia consultando usuarios en notificaciones:', legErr);
      }

      const notificationsToInsert = Array.from(recipients.values()).map((r) => ({
        user_id: r.user_id,
        user_email: r.user_email,
        titulo,
        descripcion,
        modulo,
        tipo,
        prioridad,
        enlace,
        estado: 'pendiente',
        metadata,
      }));

      if (notificationsToInsert.length > 0) {
        const { error: insErr } = await (db.from('nexus_notificaciones') as any).insert(notificationsToInsert);
        if (insErr) {
          return NextResponse.json({ error: insErr.message }, { status: 500 });
        }
      }

      return NextResponse.json({
        success: true,
        count: notificationsToInsert.length,
        message:
          notificationsToInsert.length > 0
            ? `Aviso segmentado enviado a ${notificationsToInsert.length} usuarios con rol ${target_role}.`
            : `No se encontraron usuarios activos con el rol ${target_role}.`,
      });
    }

    // 3. Envío Individual a Usuario Específico
    const targetUserEmail = target_email || authData.user.email;
    const targetUserId = target_user_id || (target_email ? null : authData.user.id);

    const { data, error } = await (supabase
      .from('nexus_notificaciones') as any)
      .insert({
        user_id: targetUserId,
        user_email: targetUserEmail,
        titulo,
        descripcion,
        modulo,
        tipo,
        prioridad,
        enlace,
        estado: 'pendiente',
        metadata,
      })
      .select()
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      notificacion: data,
      message: `Aviso enviado directamente a ${targetUserEmail}.`,
    });
  } catch (error: any) {
    console.error('API /api/notificaciones POST error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
