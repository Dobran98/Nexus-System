import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@intranet/auth/server';
import {
  ALL_NEXUS_ROLES,
  getGovernanceConfigAsync,
  saveGovernanceConfigAsync,
  NexusRoleKey,
} from '@/lib/moduleFlags';
import { canAccessModal, getAllowedManualIds, getUserRbacContext } from '@/lib/rbac';

export const dynamic = 'force-dynamic';

// ── GET: CONSULTAR ESTADO DE MÓDULOS Y PERMISOS DE MODALES ────────────────────
export async function GET() {
  try {
    const supabase = createSupabaseServerClient();
    const { data: authData } = await supabase.auth.getUser();

    let isFundadorDev = false;
    let isSuperAdmin = false;
    let canEdit = false;

    const governance = await getGovernanceConfigAsync(supabase);
    const allowedModals: Record<string, boolean> = {};
    let allowedManuals: string[] = [];

    if (authData?.user) {
      const rbac = await getUserRbacContext(supabase, authData.user);
      isFundadorDev = rbac.isFundadorDev;
      isSuperAdmin = rbac.isSuperAdmin;
      canEdit = isFundadorDev || canAccessModal('module_governance_modal', rbac, governance);
      for (const modalId of Object.keys(governance.modals || {})) {
        allowedModals[modalId] = canAccessModal(modalId, rbac, governance);
      }
      allowedManuals = getAllowedManualIds(rbac, governance);
    }

    return NextResponse.json({
      success: true,
      flags: governance.modules,
      modals: governance.modals,
      manuals: governance.manuals,
      roles: ALL_NEXUS_ROLES,
      allowed_modals: allowedModals,
      allowed_manuals: allowedManuals,
      can_edit: canEdit,
      is_fundador_dev: isFundadorDev,
      is_super_admin: isSuperAdmin,
    });
  } catch (error: any) {
    console.error('Error en GET /api/admin/module-flags:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

// ── POST: ACTUALIZAR MÓDULOS, MODALES O PRESETS (SOLO FUNDADOR DEV / AUTORIZADO) ──
export async function POST(req: NextRequest) {
  try {
    const supabase = createSupabaseServerClient();
    const { data: authData, error: authError } = await supabase.auth.getUser();

    if (authError || !authData?.user) {
      return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
    }

    const rbac = await getUserRbacContext(supabase, authData.user);
    const governance = await getGovernanceConfigAsync(supabase);

    if (!rbac.isFundadorDev && !canAccessModal('module_governance_modal', rbac, governance)) {
      return NextResponse.json(
        { error: 'Acceso restringido: Solo el Fundador Dev autorizado puede modificar módulos y modales.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const actor = rbac.isFundadorDev ? 'Fundador Dev' : rbac.email;
    const nowIso = new Date().toISOString();

    // 1. Preset rápido: Dejar SOLO ASYS y ORIANA visibles para Operadores
    if (body.action === 'preset_asys_oriana') {
      const allRoles = ALL_NEXUS_ROLES.map((r) => r.key);
      const nextModules = { ...governance.modules };

      for (const id of Object.keys(nextModules)) {
        if (id === 'asys' || id === 'oriana') {
          nextModules[id] = {
            ...nextModules[id],
            status: 'public',
            onlyFounderDev: false,
            allowedRoles: allRoles,
            updated_by: actor,
            updated_at: nowIso,
          };
        } else if (id === 'users') {
          nextModules[id] = {
            ...nextModules[id],
            status: 'public',
            onlyFounderDev: false,
            allowedRoles: ['fundador_dev', 'superadmin', 'admin', 'coordinador_general'],
            updated_by: actor,
            updated_at: nowIso,
          };
        } else if (id === 'profile') {
          nextModules[id] = {
            ...nextModules[id],
            status: 'public',
            onlyFounderDev: false,
            allowedRoles: ['fundador_dev', 'superadmin', 'admin', 'coordinador_general', 'coordinador', 'supervisor', 'analista_operador'],
            updated_by: actor,
            updated_at: nowIso,
          };
        } else {
          nextModules[id] = {
            ...nextModules[id],
            status: 'testing',
            onlyFounderDev: true,
            allowedRoles: ['fundador_dev'],
            updated_by: actor,
            updated_at: nowIso,
          };
        }
      }

      const saved = await saveGovernanceConfigAsync(
        { modules: nextModules, modals: governance.modals, manuals: governance.manuals },
        actor,
        supabase
      );
      return NextResponse.json({
        success: true,
        persistedInDb: saved.persistedInDb,
        message: 'Operación configurada: solo ASYS y Oriana visibles para operadores (módulos y manuales sincronizados).',
        flags: saved.config.modules,
        modals: saved.config.modals,
        manuals: saved.config.manuals,
      });
    }

    // 2. Actualizar Permisos de un Manual
    if (body.type === 'manual') {
      const { manualId, enabled, syncWithTarget, onlyFounderDev, allowedRoles } = body;
      const existing = governance.manuals?.[manualId];
      if (!existing) {
        return NextResponse.json({ error: 'Manual no encontrado' }, { status: 404 });
      }

      const nextRoles: NexusRoleKey[] = Array.isArray(allowedRoles)
        ? (Array.from(new Set(['fundador_dev', ...allowedRoles])) as NexusRoleKey[])
        : existing.allowedRoles;

      const updatedManual = {
        ...existing,
        enabled: enabled !== undefined ? Boolean(enabled) : existing.enabled,
        syncWithTarget: syncWithTarget !== undefined ? Boolean(syncWithTarget) : existing.syncWithTarget,
        onlyFounderDev: onlyFounderDev !== undefined ? Boolean(onlyFounderDev) : existing.onlyFounderDev,
        allowedRoles: nextRoles,
        updated_by: actor,
        updated_at: nowIso,
      };

      const nextGov = {
        modules: governance.modules,
        modals: governance.modals,
        manuals: { ...governance.manuals, [manualId]: updatedManual },
      };

      const saved = await saveGovernanceConfigAsync(nextGov, actor, supabase);
      return NextResponse.json({
        success: true,
        persistedInDb: saved.persistedInDb,
        message: `Visibilidad de "${updatedManual.name}" actualizada.`,
        manual: updatedManual,
        manuals: saved.config.manuals,
      });
    }

    // 3. Actualizar Permisos de un Modal
    if (body.type === 'modal') {
      const { modalId, enabled, onlyFounderDev, allowedRoles } = body;
      const existing = governance.modals[modalId];
      if (!existing) {
        return NextResponse.json({ error: 'Modal no encontrado' }, { status: 404 });
      }

      const nextRoles: NexusRoleKey[] = Array.isArray(allowedRoles)
        ? Array.from(new Set(['fundador_dev', ...allowedRoles])) as NexusRoleKey[]
        : existing.allowedRoles;

      const updatedModal = {
        ...existing,
        enabled: enabled !== undefined ? Boolean(enabled) : existing.enabled,
        onlyFounderDev: onlyFounderDev !== undefined ? Boolean(onlyFounderDev) : existing.onlyFounderDev,
        allowedRoles: nextRoles,
        updated_by: actor,
        updated_at: nowIso,
      };

      const nextGov = {
        modules: governance.modules,
        modals: { ...governance.modals, [modalId]: updatedModal },
        manuals: governance.manuals,
      };

      const saved = await saveGovernanceConfigAsync(nextGov, actor, supabase);
      return NextResponse.json({
        success: true,
        persistedInDb: saved.persistedInDb,
        message: `Permisos del modal "${updatedModal.name}" actualizados.`,
        modal: updatedModal,
        modals: saved.config.modals,
      });
    }

    // 4. Actualizar Módulo
    const { moduleId, status, onlyFounderDev, allowedRoles, message } = body;
    const existingMod = governance.modules[moduleId];
    if (!existingMod) {
      return NextResponse.json({ error: 'Módulo no encontrado' }, { status: 404 });
    }
    if (status && !['public', 'testing', 'maintenance'].includes(status)) {
      return NextResponse.json({ error: 'Estado de módulo inválido' }, { status: 400 });
    }

    const nextModRoles: NexusRoleKey[] = Array.isArray(allowedRoles)
      ? Array.from(new Set(['fundador_dev', ...allowedRoles])) as NexusRoleKey[]
      : existingMod.allowedRoles || ['fundador_dev'];

    const nextStatus = status || existingMod.status;
    const nextOnlyFounderDev =
      onlyFounderDev !== undefined
        ? Boolean(onlyFounderDev)
        : nextStatus === 'public'
          ? false
          : Boolean(existingMod.onlyFounderDev);

    const updatedMod = {
      ...existingMod,
      status: nextStatus,
      onlyFounderDev: nextOnlyFounderDev,
      allowedRoles: nextModRoles,
      maintenance_message: message !== undefined ? message : existingMod.maintenance_message,
      updated_by: actor,
      updated_at: nowIso,
    };

    const nextGov = {
      modules: { ...governance.modules, [moduleId]: updatedMod },
      modals: governance.modals,
      manuals: governance.manuals,
    };

    const saved = await saveGovernanceConfigAsync(nextGov, actor, supabase);
    return NextResponse.json({
      success: true,
      persistedInDb: saved.persistedInDb,
      message: `Configuración de "${updatedMod.name}" guardada.`,
      module: updatedMod,
      flags: saved.config.modules,
    });
  } catch (error: any) {
    console.error('Error en POST /api/admin/module-flags:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
