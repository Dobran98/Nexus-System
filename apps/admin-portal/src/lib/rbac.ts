import { createClient } from '@supabase/supabase-js';
import {
  ALL_NEXUS_ROLES,
  DEFAULT_FLAGS,
  DEFAULT_MANUAL_PERMISSIONS,
  DEFAULT_MODAL_PERMISSIONS,
  getGovernanceConfigAsync,
  getModuleFlags,
  GovernanceConfig,
  ManualPermission,
  ModalPermission,
  ModuleFlag,
  NexusRoleKey,
} from '@/lib/moduleFlags';

const DEFAULT_SUPABASE_URL = 'https://pzkqjdkphcwmblbyorbr.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InB6a3FqZGtwaGN3bWJsYnlvcmJyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTM5NzE1NjEsImV4cCI6MjEwOTU0NzU2MX0.g2PTG7bzasuMj5Z_UoOrBmEDkLgUTTfT-pMtcs_EgoE';

const FOUNDER_USERNAMES = new Set(['brando', 'bralez', 'dobran', 'dobrando']);

export function isFounderEmail(email?: string | null): boolean {
  if (!email) return false;
  const clean = email.trim().toLowerCase();
  const localPart = clean.split('@')[0] || '';
  return FOUNDER_USERNAMES.has(localPart);
}

export const SUPERVISOR_AND_ABOVE_ROLES = [
  'fundador_dev',
  'superadmin',
  'admin',
  'module_admin',
  'coordinador_general',
  'coordinador',
  'supervisor',
];

export const ADMIN_AND_COORD_ROLES = [
  'fundador_dev',
  'superadmin',
  'admin',
  'module_admin',
  'coordinador_general',
  'coordinador',
];

export function getServiceSupabase(fallbackClient?: any) {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (serviceKey) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL;
    return createClient(url, serviceKey, { auth: { persistSession: false } });
  }
  if (fallbackClient) {
    return fallbackClient;
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY;
  return createClient(url, key, { auth: { persistSession: false } });
}

export interface UserRbacContext {
  userId: string;
  email: string;
  roleNames: string[];
  normalizedRoles: NexusRoleKey[];
  isFundadorDev: boolean;
  isSuperAdmin: boolean;
  isAdminOrCoord: boolean;
  isSupervisorOrAbove: boolean;
}

export function normalizeNexusRoleKeys(roleNames: string[], isFundadorDev = false): NexusRoleKey[] {
  const keys = new Set<NexusRoleKey>();
  if (isFundadorDev) keys.add('fundador_dev');

  for (const raw of roleNames) {
    const r = String(raw || '').trim().toLowerCase();
    if (!r) continue;
    if (r === 'fundador_dev') keys.add('fundador_dev');
    else if (r === 'superadmin') keys.add('superadmin');
    else if (r === 'admin' || r === 'module_admin') keys.add('admin');
    else if (r === 'coordinador_general') keys.add('coordinador_general');
    else if (r === 'coordinador') keys.add('coordinador');
    else if (r === 'supervisor') keys.add('supervisor');
    else if (['transitorio', 'visitante', 'transeunte', 'nomina_externa'].includes(r)) {
      keys.add('transitorio');
    } else if (['analista_operador', 'multi_operator', 'operator', 'data_analyst', 'auditor'].includes(r)) {
      keys.add('analista_operador');
    }
  }

  if (keys.size === 0) keys.add('analista_operador');
  return Array.from(keys);
}

function getRoleRank(key: NexusRoleKey): number {
  return ALL_NEXUS_ROLES.find((r) => r.key === key)?.rank ?? 10;
}

export async function getUserRbacContext(
  supabase: any,
  user: { id: string; email?: string | null }
): Promise<UserRbacContext> {
  const email = (user.email || '').toLowerCase();

  let roleNames: string[] = [];
  try {
    const { data: rolesData } = await (supabase.from('user_roles') as any)
      .select('roles!inner(name)')
      .eq('user_id', user.id);
    roleNames = (rolesData ?? []).map((r: any) => r.roles?.name as string).filter(Boolean);
  } catch {
    roleNames = [];
  }

  // Enriquecimiento y fallback desde tabla legacy `usuarios` (captura sub_rol Coordinador/Coordinador General incluso si user_roles tiene rol legacy)
  if (email) {
    try {
      const handle = email.split('@')[0];
      const safeEmail = email.replace(/["\\,]/g, '');
      const safeHandle = handle.replace(/["\\,]/g, '');
      const { data: legRows } = await (supabase.from('usuarios') as any)
        .select('email, usuario, rol, sub_rol')
        .or(`email.ilike."${safeEmail}",usuario.ilike."${safeHandle}"`)
        .limit(5);

      const leg =
        (legRows || []).find((r: any) => String(r.email || '').toLowerCase() === email) ||
        (legRows || []).find((r: any) => String(r.usuario || '').toLowerCase() === handle) ||
        (legRows || [])[0];

      if (leg) {
        const legRol = String(leg.rol || '').toLowerCase();
        const legSub = String(leg.sub_rol || '').toLowerCase();
        const combined = `${legRol} ${legSub}`;
        const addIfMissing = (r: string) => {
          if (!roleNames.includes(r)) roleNames.push(r);
        };
        if (combined.includes('fundador')) addIfMissing('fundador_dev');
        else if (combined.includes('superadmin')) addIfMissing('superadmin');
        else if (combined.includes('coordinador general')) addIfMissing('coordinador_general');
        else if (combined.includes('admin')) addIfMissing('admin');
        else if (combined.includes('coordinador')) addIfMissing('coordinador');
        else if (combined.includes('supervisor')) addIfMissing('supervisor');
        else if (combined.includes('transitorio') || combined.includes('visitante') || combined.includes('transeunte')) {
          addIfMissing('transitorio');
        } else if (roleNames.length === 0) addIfMissing('analista_operador');
      }
    } catch {}
  }

  const isFundadorDev = isFounderEmail(email) || roleNames.includes('fundador_dev');
  const isSuperAdmin = isFundadorDev || roleNames.includes('superadmin');
  const isAdminOrCoord = isSuperAdmin || roleNames.some((r) => ADMIN_AND_COORD_ROLES.includes(r));
  const isSupervisorOrAbove = isAdminOrCoord || roleNames.some((r) => SUPERVISOR_AND_ABOVE_ROLES.includes(r));
  const normalizedRoles = normalizeNexusRoleKeys(roleNames, isFundadorDev);

  return {
    userId: user.id,
    email,
    roleNames,
    normalizedRoles,
    isFundadorDev,
    isSuperAdmin,
    isAdminOrCoord,
    isSupervisorOrAbove,
  };
}

export function evaluateModuleAccess(
  flag: ModuleFlag | undefined,
  rbac: UserRbacContext
): boolean {
  if (!flag) return true;

  // Fundador Dev siempre conserva acceso total para probar y administrar
  if (rbac.isFundadorDev) {
    return true;
  }

  // Bloqueado exclusivamente para Fundador Dev (even if user is superadmin)
  if (flag.onlyFounderDev) {
    return false;
  }

  if (flag.status === 'maintenance') {
    return false;
  }

  if (flag.status === 'testing') {
    if (Array.isArray(flag.allowedRoles) && flag.allowedRoles.length > 0) {
      return rbac.normalizedRoles.some((roleKey) => flag.allowedRoles!.includes(roleKey));
    }
    return rbac.isSuperAdmin;
  }

  // Modo 'public': verificar matriz de roles explícitos o minRole
  if (Array.isArray(flag.allowedRoles) && flag.allowedRoles.length > 0) {
    return rbac.normalizedRoles.some((roleKey) => flag.allowedRoles!.includes(roleKey));
  }

  const userMaxRank = Math.max(...rbac.normalizedRoles.map(getRoleRank), 10);
  return userMaxRank >= getRoleRank(flag.minRole || 'analista_operador');
}

export function checkModuleAccess(
  moduleId: string,
  rbac: UserRbacContext,
  governance?: GovernanceConfig
): { allowed: boolean; flag?: ModuleFlag } {
  const flag = governance?.modules?.[moduleId] || getModuleFlags()[moduleId] || DEFAULT_FLAGS[moduleId];
  return {
    allowed: evaluateModuleAccess(flag, rbac),
    flag,
  };
}

export async function checkModuleAccessAsync(
  moduleId: string,
  rbac: UserRbacContext,
  supabase?: any
): Promise<{ allowed: boolean; flag?: ModuleFlag; governance: GovernanceConfig }> {
  const governance = await getGovernanceConfigAsync(supabase);
  const flag = governance.modules[moduleId] || DEFAULT_FLAGS[moduleId];
  return {
    allowed: evaluateModuleAccess(flag, rbac),
    flag,
    governance,
  };
}

export function canAccessModal(
  modalId: string,
  rbac: UserRbacContext,
  governance?: GovernanceConfig
): boolean {
  const modalCfg: ModalPermission | undefined =
    governance?.modals?.[modalId] || DEFAULT_MODAL_PERMISSIONS[modalId];

  // La consola de gobernanza y cualquier modal siempre están accesibles para Fundador Dev
  if (rbac.isFundadorDev) {
    return modalCfg ? modalCfg.enabled || modalId === 'module_governance_modal' : true;
  }

  if (!modalCfg || !modalCfg.enabled) {
    return false;
  }

  if (modalCfg.onlyFounderDev) {
    return false;
  }

  if (Array.isArray(modalCfg.allowedRoles)) {
    return rbac.normalizedRoles.some((r) => modalCfg.allowedRoles.includes(r));
  }

  return false;
}

export function canAccessManual(
  manualId: string,
  rbac: UserRbacContext,
  governance?: GovernanceConfig
): boolean {
  const manualCfg: ManualPermission | undefined =
    governance?.manuals?.[manualId] || DEFAULT_MANUAL_PERMISSIONS[manualId];

  if (!manualCfg || !manualCfg.enabled) {
    return false;
  }

  if (rbac.isFundadorDev) {
    return true;
  }

  if (manualCfg.onlyFounderDev) {
    return false;
  }

  // Si está sincronizado con su módulo o modal asociado, hereda su visibilidad efectiva
  if (manualCfg.syncWithTarget) {
    if (manualCfg.linkedModuleId) {
      const modAccess = checkModuleAccess(manualCfg.linkedModuleId, rbac, governance);
      if (!modAccess.allowed) {
        return false;
      }
    }
    if (manualCfg.linkedModalId) {
      if (!canAccessModal(manualCfg.linkedModalId, rbac, governance)) {
        return false;
      }
    }
  }

  if (Array.isArray(manualCfg.allowedRoles) && manualCfg.allowedRoles.length > 0) {
    return rbac.normalizedRoles.some((r) => manualCfg.allowedRoles.includes(r));
  }

  return false;
}

export function getAllowedManualIds(
  rbac: UserRbacContext,
  governance?: GovernanceConfig
): string[] {
  const keys = Object.keys(governance?.manuals || DEFAULT_MANUAL_PERMISSIONS);
  return keys.filter((id) => canAccessManual(id, rbac, governance));
}
