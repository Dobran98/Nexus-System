import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@intranet/auth/server';
import {
  checkModuleAccessAsync,
  getServiceSupabase,
  getUserRbacContext,
  isFounderEmail,
} from '@/lib/rbac';

export const dynamic = 'force-dynamic';

// Mapea claves de rol Nexus al conjunto oficial de public.roles (migración 0016)
function mapRoleToDbRoleName(roleName: string): string {
  const key = String(roleName || '').toLowerCase().trim();
  if (key === 'operator' || key === 'multi_operator' || key === 'data_analyst') return 'analista_operador';
  if (key === 'coordinator') return 'coordinador';
  if (key === 'module_admin') return 'admin';
  return key || 'analista_operador';
}

// Helper unificado con RBAC + Gobernanza Dev
async function verifyAdminAuthorization(supabase: any, user: any) {
  const rbac = await getUserRbacContext(supabase, user);
  const access = await checkModuleAccessAsync('users', rbac, supabase);
  const isSuperAdmin = rbac.isSuperAdmin || rbac.isFundadorDev;
  const isModuleAdmin =
    rbac.normalizedRoles.includes('admin') ||
    rbac.normalizedRoles.includes('coordinador_general') ||
    rbac.roleNames.includes('module_admin');

  return {
    authorized: isSuperAdmin || isModuleAdmin || access.allowed,
    isSuperAdmin,
    isModuleAdmin,
    isSupervisorOrAbove: rbac.isSupervisorOrAbove,
    roleNames: rbac.roleNames,
    rbac,
  };
}

// ── GET: LISTADO DE USUARIOS CON FILTROS ──────────────────────────────────────
export async function GET(req: NextRequest) {
  try {
    const supabase = createSupabaseServerClient();
    const { data: authData, error: authError } = await supabase.auth.getUser();

    if (authError || !authData?.user) {
      return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const mode = searchParams.get('mode') || '';

    const authStatus = await verifyAdminAuthorization(supabase, authData.user);
    if (!authStatus.authorized) {
      // Permitir directorio ligero de destinatarios para Supervisor/Coordinador (Emitir Aviso)
      if (mode === 'directory' && authStatus.isSupervisorOrAbove) {
        const db = getServiceSupabase(supabase);
        const { data: dirRows } = await (db.from('usuarios') as any)
          .select('user_id, email, nombre_apellido, rol, sub_rol, estado')
          .order('nombre_apellido', { ascending: true });
        const visibleDir = (dirRows || [])
          .filter((u: any) => String(u.estado || 'Activo').toLowerCase() !== 'inactivo')
          .filter((u: any) => !isFounderEmail(u.email) && !String(u.rol || '').toLowerCase().includes('superadmin'))
          .map((u: any) => ({
            user_id: u.user_id || u.email,
            email: u.email || '',
            full_name: u.nombre_apellido || u.email || 'Usuario',
            role_name: u.rol || 'Operador',
            sub_rol: u.sub_rol || '',
          }))
          .filter((u: any) => u.email);
        return NextResponse.json({ success: true, users: visibleDir });
      }
      return NextResponse.json({ error: 'Acceso restringido: Se requieren privilegios de Administrador o Coordinador General' }, { status: 403 });
    }

    const search = searchParams.get('search') || '';
    const role = searchParams.get('role') || '';
    const status = searchParams.get('status') || '';

    const { data: users, error: rpcError } = await (supabase.rpc as any)('nexus_admin_get_users', {
      p_search: search,
      p_role: role,
      p_status: status
    });

    if (rpcError) {
      console.error('Error in nexus_admin_get_users RPC:', rpcError);
      return NextResponse.json({ error: rpcError.message }, { status: 500 });
    }

    let userList: any[] = Array.isArray(users) ? users : [];

    // Stealth Governance: Si el usuario consultante NO es SuperAdmin,
    // ocultar absolutamente todo rastro de perfiles superadmin (Brando, cuentas fundador)
    if (!authStatus.isSuperAdmin) {
      userList = userList.filter((u: any) => {
        const uEmail = String(u.email || '').toLowerCase();
        const uRole = String(u.role_name || '').toLowerCase();
        const uSubRol = String(u.sub_rol || '').toLowerCase();
        const uName = String(u.full_name || '').toLowerCase();
        const isTargetSuper = uRole === 'superadmin' || 
                              uRole === 'fundador_dev' ||
                              uSubRol.includes('superadmin') || 
                              uSubRol.includes('fundador') ||
                              isFounderEmail(uEmail) ||
                              uName.includes('brando');
        return !isTargetSuper;
      });
    }

    // Enriquecer con foto_url desde la tabla legacy `usuarios`
    try {
      const { data: legacyFotos } = await (supabase.from('usuarios') as any)
        .select('email, usuario, foto_url');
      if (Array.isArray(legacyFotos)) {
        const fotoMapByEmail = new Map<string, string>();
        const fotoMapByUser = new Map<string, string>();
        for (const row of legacyFotos) {
          if (row.foto_url) {
            if (row.email) fotoMapByEmail.set(String(row.email).toLowerCase(), row.foto_url);
            if (row.usuario) fotoMapByUser.set(String(row.usuario).toLowerCase(), row.foto_url);
          }
        }
        userList = userList.map((u: any) => {
          const byEmail = u.email ? fotoMapByEmail.get(String(u.email).toLowerCase()) : '';
          const byUser = u.legacy_username ? fotoMapByUser.get(String(u.legacy_username).toLowerCase()) : '';
          return {
            ...u,
            foto_url: byEmail || byUser || ''
          };
        });
      }
    } catch {
      // fallback silencioso si no existe columna o falla consulta
    }

    // Calcular estadísticas de resumen
    const stats = {
      total: userList.length,
      active: userList.filter((u: any) => u.is_active).length,
      inactive: userList.filter((u: any) => !u.is_active).length,
      admins: userList.filter((u: any) => u.role_name === 'module_admin').length,
      supervisors: userList.filter((u: any) => u.role_name === 'supervisor').length,
      operators: userList.filter((u: any) => ['multi_operator', 'data_analyst', 'auditor'].includes(u.role_name)).length,
    };

    if (authStatus.isSuperAdmin) {
      stats.admins = userList.filter((u: any) => ['superadmin', 'module_admin'].includes(u.role_name)).length;
    }

    return NextResponse.json({
      success: true,
      users: userList,
      stats,
      isSuperAdmin: authStatus.isSuperAdmin,
      isFundadorDev: authStatus.rbac.isFundadorDev,
    });
  } catch (err: any) {
    console.error('GET /api/admin/users error:', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

// ── POST: CREAR NUEVO USUARIO ────────────────────────────────────────────────
export async function POST(req: NextRequest) {
  try {
    const supabase = createSupabaseServerClient();
    const { data: authData, error: authError } = await supabase.auth.getUser();

    if (authError || !authData?.user) {
      return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
    }

    const authStatus = await verifyAdminAuthorization(supabase, authData.user);
    if (!authStatus.authorized) {
      return NextResponse.json({ error: 'Acceso restringido: Se requieren privilegios de Administrador o Coordinador General' }, { status: 403 });
    }

    const body = await req.json();
    const {
      email,
      password,
      fullName,
      documentId,
      roleName = 'multi_operator',
      subRol = 'Operador/a',
      turno = 'Mañana',
      phoneNumber = '',
      address = '',
      institucion = '',
      extension = '',
      areas = ['Todas'],
    } = body;

    if (!email || !password || !fullName || !documentId) {
      return NextResponse.json({ error: 'Todos los campos obligatorios deben completarse' }, { status: 400 });
    }

    // Blindaje Stealth: Solo un SuperAdmin puede conceder o crear a otro SuperAdmin
    if (roleName === 'superadmin' || String(subRol || '').toLowerCase().includes('superadmin')) {
      if (!authStatus.isSuperAdmin) {
        return NextResponse.json({ 
          error: 'Operación no permitida: Solo la Dirección Fundadora puede conceder el rol o cargo de SuperAdmin.' 
        }, { status: 403 });
      }
    }

    const ALLOWED_EMAIL_DOMAINS = ['@impress.com', '@gmail.com'];
    const cleanEmail = email.trim().toLowerCase();
    const [localPart] = cleanEmail.split('@');
    if (!localPart || !ALLOWED_EMAIL_DOMAINS.some((domain) => cleanEmail.endsWith(domain))) {
      return NextResponse.json(
        { error: 'El correo debe pertenecer a un dominio autorizado (@impress.com o @gmail.com)' },
        { status: 400 }
      );
    }

    if (password.length < 6) {
      return NextResponse.json({ error: 'La contraseña debe contener al menos 6 caracteres' }, { status: 400 });
    }

    // Regla estricta de Gobierno RBAC:
    if (roleName === 'fundador_dev') {
      return NextResponse.json({ error: 'El rol Fundador Dev es exclusivo e inmutable del creador del sistema.' }, { status: 403 });
    }
    if (roleName === 'superadmin' && !authStatus.isSuperAdmin) {
      return NextResponse.json({ error: 'Solo un Superadministrador puede crear o asignar nuevas credenciales de SuperAdmin.' }, { status: 403 });
    }

    const dbRoleName = mapRoleToDbRoleName(roleName);
    const resolvedSubRol =
      subRol.trim() ||
      (roleName === 'coordinador_general'
        ? 'Coordinador General'
        : roleName === 'coordinador'
          ? 'Coordinador de Área'
          : roleName === 'supervisor'
            ? 'Supervisor de Sala'
            : 'Analista - Operador');

    const { data: result, error: rpcError } = await (supabase.rpc as any)('nexus_admin_create_user', {
      p_email: cleanEmail,
      p_password: password,
      p_full_name: fullName.trim(),
      p_document_id: documentId.trim(),
      p_role_name: dbRoleName,
      p_sub_rol: resolvedSubRol,
      p_turno: turno,
      p_phone: phoneNumber.trim(),
      p_address: address.trim(),
      p_institucion: institucion.trim(),
      p_extension: extension ? extension.trim() : '',
      p_areas: Array.isArray(areas) ? areas : ['Todas'],
    });

    if (rpcError) {
      console.error('Error in nexus_admin_create_user RPC:', rpcError);
      return NextResponse.json({ error: rpcError.message }, { status: 500 });
    }

    if (!result?.success) {
      return NextResponse.json({ error: result?.error || 'No se pudo crear el usuario' }, { status: 400 });
    }

    // Guardar foto_url si fue proporcionada
    if (body.fotoUrl && typeof body.fotoUrl === 'string' && body.fotoUrl.trim()) {
      try {
        await (supabase.from('usuarios') as any)
          .update({ foto_url: body.fotoUrl.trim() })
          .or(`email.eq.${cleanEmail},usuario.eq.${cleanEmail.split('@')[0]}`);
      } catch (fotoErr) {
        console.warn('Advertencia guardando foto_url en POST:', fotoErr);
      }
    }

    // Emisión automática de notificación de bienvenida al nuevo colaborador
    try {
      await (supabase.from('nexus_notificaciones') as any).insert({
        user_id: result.user_id || null,
        user_email: cleanEmail,
        titulo: 'Bienvenido/a al Ecosistema Nexus',
        descripcion: `Tu cuenta corporativa ha sido habilitada con el rol ${roleName} (${subRol}) en el turno ${turno}. Extensión asignada: ${result.extension || 'Configurada'}.`,
        modulo: 'sistema',
        tipo: 'sistema',
        prioridad: 'alta',
        estado: 'pendiente',
      });
    } catch (notifErr) {
      console.warn('Advertencia emitiendo notificación inicial:', notifErr);
    }

    return NextResponse.json({
      success: true,
      message: result.message,
      userId: result.user_id,
      extension: result.extension,
    });
  } catch (err: any) {
    console.error('POST /api/admin/users error:', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

// ── PATCH: EDITAR USUARIO / CAMBIAR ROL / RESETEAR CLAVE / LIBERAR COOLDOWN ──
export async function PATCH(req: NextRequest) {
  try {
    const supabase = createSupabaseServerClient();
    const { data: authData, error: authError } = await supabase.auth.getUser();

    if (authError || !authData?.user) {
      return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
    }

    const authStatus = await verifyAdminAuthorization(supabase, authData.user);
    if (!authStatus.authorized) {
      return NextResponse.json({ error: 'Acceso restringido: Se requieren privilegios de Administrador o Coordinador General' }, { status: 403 });
    }

    const body = await req.json();
    const {
      userId,
      fullName,
      documentId,
      roleName,
      subRol,
      turno,
      phoneNumber,
      address,
      institucion,
      isActive,
      newPassword = null,
      resetCooldown = false,
      extension = null,
      areas = null,
    } = body;

    const resolvedIsActive: boolean | null = isActive !== undefined && isActive !== null ? Boolean(isActive) : null;

    // Evitar auto-suspensión accidental
    if (userId === authData.user.id && resolvedIsActive === false) {
      return NextResponse.json({ error: 'No puedes suspender tu propia cuenta activa.' }, { status: 400 });
    }

    // Regla estricta de Gobierno RBAC:
    if (roleName === 'fundador_dev') {
      return NextResponse.json({ error: 'El rol Fundador Dev no puede ser asignado ni modificado por terceros.' }, { status: 403 });
    }
    if (roleName === 'superadmin' && !authStatus.isSuperAdmin) {
      return NextResponse.json({ error: 'Solo un Superadministrador puede promover o modificar credenciales de SuperAdmin.' }, { status: 403 });
    }

    if (!userId) {
      return NextResponse.json({ error: 'Identificador de usuario (userId) requerido' }, { status: 400 });
    }

    const serviceSb = getServiceSupabase(supabase);
    let targetAuthEmail = '';
    try {
      const { data: targetAuthData } = await serviceSb.auth.admin.getUserById(userId);
      targetAuthEmail = String(targetAuthData?.user?.email || '').toLowerCase();
    } catch {
      targetAuthEmail = '';
    }
    if (!targetAuthEmail) {
      try {
        const { data: legTarget } = await (serviceSb.from('usuarios') as any)
          .select('email')
          .eq('user_id', userId)
          .limit(1);
        targetAuthEmail = String(legTarget?.[0]?.email || '').toLowerCase();
      } catch {}
    }

    // Blindaje Stealth para PATCH:
    // Si el solicitante no es SuperAdmin, no puede promover a nadie a superadmin
    // ni puede editar perfiles de fundadores/superadmins.
    if (!authStatus.isSuperAdmin) {
      if (roleName === 'superadmin' || String(subRol || '').toLowerCase().includes('superadmin')) {
        return NextResponse.json({ 
          error: 'Operación denegada: Solo la Dirección Fundadora puede otorgar el rango o cargo SuperAdmin.' 
        }, { status: 403 });
      }

      const { data: targetRoles } = await (supabase.from('user_roles') as any)
        .select('roles!inner(name)')
        .eq('user_id', userId);
      const targetRoleNames: string[] = (targetRoles ?? []).map((r: any) => r.roles?.name as string).filter(Boolean);

      if (
        targetRoleNames.includes('superadmin') ||
        targetRoleNames.includes('fundador_dev') ||
        isFounderEmail(targetAuthEmail)
      ) {
        return NextResponse.json({ 
          error: 'Operación denegada: No posee privilegios suficientes para modificar este perfil administrativo reservado.' 
        }, { status: 403 });
      }
    }

    const dbRoleName = roleName ? mapRoleToDbRoleName(roleName) : '';
    const trimmedSubRol = subRol ? subRol.trim() : '';
    const effectivePatchSubRol =
      trimmedSubRol && trimmedSubRol.toLowerCase() !== 'operador/a'
        ? trimmedSubRol
        : dbRoleName === 'coordinador_general'
          ? 'Coordinador General'
          : dbRoleName === 'coordinador'
            ? 'Coordinador de Área'
            : dbRoleName === 'supervisor'
              ? 'Supervisor de Sala'
              : dbRoleName === 'admin'
                ? 'Coordinador General - Admin'
                : dbRoleName === 'superadmin'
                  ? 'Superadmin'
                  : trimmedSubRol;

    // Proteger cuentas fundadoras contra suspensión
    if (resolvedIsActive === false && isFounderEmail(targetAuthEmail)) {
      return NextResponse.json(
        { error: 'Operación denegada: No se puede suspender una cuenta de la Dirección Fundadora.' },
        { status: 403 }
      );
    }

    const { data: result, error: rpcError } = await (supabase.rpc as any)('nexus_admin_update_user', {
      p_user_id: userId,
      p_full_name: fullName !== undefined && fullName !== null ? String(fullName).trim() : null,
      p_document_id: documentId !== undefined && documentId !== null ? String(documentId).trim() : null,
      p_role_name: dbRoleName || null,
      p_sub_rol: effectivePatchSubRol || null,
      p_turno: turno !== undefined && turno !== null ? String(turno).trim() : null,
      p_phone: phoneNumber !== undefined && phoneNumber !== null ? String(phoneNumber).trim() : null,
      p_address: address !== undefined && address !== null ? String(address).trim() : null,
      p_institucion: institucion !== undefined && institucion !== null ? String(institucion).trim() : null,
      p_is_active: resolvedIsActive,
      p_new_password: newPassword && newPassword.trim().length >= 6 ? newPassword.trim() : null,
      p_reset_cooldown: !!resetCooldown,
      p_extension: extension !== undefined && extension !== null ? String(extension).trim() : null,
      p_areas: areas ? areas : null,
    });

    if (rpcError) {
      console.error('Error in nexus_admin_update_user RPC:', rpcError);
      return NextResponse.json({ error: rpcError.message }, { status: 500 });
    }

    if (!result?.success) {
      return NextResponse.json({ error: result?.error || 'No se pudo actualizar el usuario' }, { status: 400 });
    }

    // Actualizar foto_url si viene definida en el payload
    if (body.fotoUrl !== undefined) {
      try {
        if (targetAuthEmail) {
          await (serviceSb.from('usuarios') as any)
            .update({ foto_url: body.fotoUrl ? String(body.fotoUrl).trim() : '' })
            .or(`email.eq.${targetAuthEmail},usuario.eq.${targetAuthEmail.split('@')[0]}`);
        }
      } catch (fotoErr) {
        console.warn('Advertencia actualizando foto_url en PATCH:', fotoErr);
      }
    }

    // Emisión automática de notificación de actualización
    try {
      if (targetAuthEmail) {
        let msg = 'Tu perfil corporativo ha sido actualizado por la Administración.';
        if (newPassword) msg = 'Tu contraseña ha sido restablecida exitosamente por un Administrador de Nexus.';
        if (resetCooldown) msg = 'Tu restricción semanal de 7 días (cooldown) ha sido liberada por la Administración.';

        await (serviceSb.from('nexus_notificaciones') as any).insert({
          user_id: userId,
          user_email: targetAuthEmail,
          titulo: newPassword ? 'Actualización de Seguridad' : 'Actualización de Perfil',
          descripcion: msg,
          modulo: 'sistema',
          tipo: 'sistema',
          prioridad: 'alta',
          estado: 'pendiente',
        });
      }
    } catch (e) {
      // Ignorar fallback silencioso
    }

    return NextResponse.json({
      success: true,
      message: result.message,
    });
  } catch (err: any) {
    console.error('PATCH /api/admin/users error:', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

// ── DELETE: ELIMINAR USUARIO EN CASCADA (NEXUS + ASYS + ORIANA + EXTENSIONES) ─
export async function DELETE(req: NextRequest) {
  try {
    const supabase = createSupabaseServerClient();
    const { data: authData, error: authError } = await supabase.auth.getUser();

    if (authError || !authData?.user) {
      return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
    }

    const authStatus = await verifyAdminAuthorization(supabase, authData.user);
    if (!authStatus.authorized) {
      return NextResponse.json(
        { error: 'Acceso restringido: Se requieren privilegios de Administrador o Coordinador General' },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const body = await req.json().catch(() => ({}));
    const userId = String(body?.userId || searchParams.get('userId') || '').trim();

    if (!userId) {
      return NextResponse.json({ error: 'Identificador de usuario (userId) requerido' }, { status: 400 });
    }

    if (userId === authData.user.id) {
      return NextResponse.json({ error: 'No puedes eliminar tu propia cuenta activa.' }, { status: 400 });
    }

    const serviceSb = getServiceSupabase(supabase);
    let targetEmail = '';
    try {
      const { data: targetAuthData } = await serviceSb.auth.admin.getUserById(userId);
      targetEmail = String(targetAuthData?.user?.email || '').toLowerCase();
    } catch {
      targetEmail = '';
    }
    if (!targetEmail) {
      try {
        const { data: legTarget } = await (serviceSb.from('usuarios') as any)
          .select('email')
          .eq('user_id', userId)
          .limit(1);
        targetEmail = String(legTarget?.[0]?.email || '').toLowerCase();
      } catch {}
    }

    if (isFounderEmail(targetEmail)) {
      return NextResponse.json(
        { error: 'Operación denegada: No se puede eliminar una cuenta de la Dirección Fundadora.' },
        { status: 403 }
      );
    }

    // Blindaje Stealth: solo SuperAdmin/Fundador puede eliminar a otro SuperAdmin
    if (!authStatus.isSuperAdmin) {
      const { data: targetRoles } = await (supabase.from('user_roles') as any)
        .select('roles!inner(name)')
        .eq('user_id', userId);
      const targetRoleNames: string[] = (targetRoles ?? []).map((r: any) => r.roles?.name as string).filter(Boolean);
      if (targetRoleNames.includes('superadmin') || targetRoleNames.includes('fundador_dev')) {
        return NextResponse.json(
          { error: 'Operación denegada: Solo la Dirección Fundadora puede eliminar un Superadmin.' },
          { status: 403 }
        );
      }
    }

    const { data: result, error: rpcError } = await (supabase.rpc as any)('nexus_admin_delete_user', {
      p_user_id: userId,
    });

    if (rpcError) {
      console.error('Error in nexus_admin_delete_user RPC:', rpcError);
      return NextResponse.json({ error: rpcError.message }, { status: 500 });
    }

    if (!result?.success) {
      return NextResponse.json({ error: result?.error || 'No se pudo eliminar el usuario' }, { status: 400 });
    }

    return NextResponse.json({
      success: true,
      message: result.message || 'Usuario eliminado y sincronizado en todos los módulos.',
    });
  } catch (err: any) {
    console.error('DELETE /api/admin/users error:', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
