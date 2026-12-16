import fs from 'fs';
import os from 'os';
import path from 'path';

const PRIMARY_FLAGS_FILE = path.join(process.cwd(), 'data', 'nexus_governance.json');
const TMP_FLAGS_FILE = path.join(os.tmpdir(), 'nexus_governance.json');
const GOVERNANCE_CACHE_TTL_MS = 10_000;

export type NexusRoleKey =
  | 'fundador_dev'
  | 'superadmin'
  | 'admin'
  | 'coordinador_general'
  | 'coordinador'
  | 'supervisor'
  | 'analista_operador'
  | 'transitorio';

export const ALL_NEXUS_ROLES: { key: NexusRoleKey; label: string; rank: number }[] = [
  { key: 'fundador_dev', label: 'Fundador Dev', rank: 60 },
  { key: 'superadmin', label: 'Superadmin', rank: 50 },
  { key: 'admin', label: 'Admin', rank: 40 },
  { key: 'coordinador_general', label: 'Coord. General', rank: 38 },
  { key: 'coordinador', label: 'Coordinador', rank: 30 },
  { key: 'supervisor', label: 'Supervisor', rank: 20 },
  { key: 'analista_operador', label: 'Analista - Operador', rank: 10 },
  { key: 'transitorio', label: 'Visitante / Transitorio', rank: 5 },
];

export interface ModuleFlag {
  id: string;
  name: string;
  category: string;
  route: string;
  status: 'public' | 'testing' | 'maintenance';
  minRole: NexusRoleKey;
  onlyFounderDev?: boolean;
  allowedRoles?: NexusRoleKey[];
  maintenance_message?: string;
  updated_by?: string;
  updated_at?: string;
}

export interface ModalPermission {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  onlyFounderDev: boolean;
  allowedRoles: NexusRoleKey[];
  updated_by?: string;
  updated_at?: string;
}

export interface ManualPermission {
  id: string;
  name: string;
  description: string;
  linkedModuleId?: string;
  linkedModalId?: string;
  enabled: boolean;
  syncWithTarget: boolean;
  onlyFounderDev: boolean;
  allowedRoles: NexusRoleKey[];
  updated_by?: string;
  updated_at?: string;
}

export interface GovernanceConfig {
  modules: Record<string, ModuleFlag>;
  modals: Record<string, ModalPermission>;
  manuals: Record<string, ManualPermission>;
}

const ALL_ROLE_KEYS: NexusRoleKey[] = ALL_NEXUS_ROLES.filter((r) => r.key !== 'transitorio').map((r) => r.key);

export const DEFAULT_FLAGS: Record<string, ModuleFlag> = {
  asys: {
    id: 'asys',
    name: 'ASYS — Asistencia & Guardias',
    category: 'Asistencia & RRHH',
    route: '/asistencia',
    status: 'public',
    minRole: 'analista_operador',
    onlyFounderDev: false,
    allowedRoles: [...ALL_ROLE_KEYS],
    maintenance_message: 'Módulo de Asistencia en sincronización programada.',
  },
  oriana: {
    id: 'oriana',
    name: 'ORIANA — Command Center',
    category: 'Gestión & Reportes',
    route: '/oriana',
    status: 'public',
    minRole: 'analista_operador',
    onlyFounderDev: false,
    allowedRoles: [...ALL_ROLE_KEYS],
    maintenance_message: 'Optimizando el motor de reportes comunales.',
  },
  briana: {
    id: 'briana',
    name: 'BRIANA — Telefonía Celular',
    category: 'Contact Center',
    route: '/llamadas',
    status: 'testing',
    minRole: 'fundador_dev',
    onlyFounderDev: true,
    allowedRoles: ['fundador_dev'],
    maintenance_message: 'Módulo de telefonía en calibración previa a apertura operativa.',
  },
  reclasificacion: {
    id: 'reclasificacion',
    name: 'Reclasificación & Triage',
    category: 'Auditoría de Calidad',
    route: '/reclasificacion',
    status: 'testing',
    minRole: 'fundador_dev',
    onlyFounderDev: true,
    allowedRoles: ['fundador_dev'],
    maintenance_message: 'Módulo en fase de desarrollo activo y validación de matriz de incidencias.',
  },
  elecciones: {
    id: 'elecciones',
    name: 'Sala Nacional Electoral',
    category: 'Procesos Electorales',
    route: '/elecciones',
    status: 'testing',
    minRole: 'fundador_dev',
    onlyFounderDev: true,
    allowedRoles: ['fundador_dev'],
    maintenance_message: 'Sala en calibración de franjas horarias y padrón electoral.',
  },
  jade: {
    id: 'jade',
    name: 'JADE — Control & Planificación',
    category: 'Misiones & Rendición',
    route: '/planificacion',
    status: 'testing',
    minRole: 'fundador_dev',
    onlyFounderDev: true,
    allowedRoles: ['fundador_dev'],
    maintenance_message: 'Integrando módulos de planificación territorial con la suite Nexus.',
  },
  ingest: {
    id: 'ingest',
    name: 'Ingesta Masiva de Datos',
    category: 'Infraestructura',
    route: '/ingest',
    status: 'testing',
    minRole: 'fundador_dev',
    onlyFounderDev: true,
    allowedRoles: ['fundador_dev'],
    maintenance_message: 'Herramienta reservada para carga masiva de lotes por el desarrollador.',
  },
  users: {
    id: 'users',
    name: 'Gestión Corporativa de Usuarios',
    category: 'Gobierno RBAC',
    route: '/users',
    status: 'public',
    minRole: 'coordinador_general',
    onlyFounderDev: false,
    allowedRoles: ['fundador_dev', 'superadmin', 'admin', 'coordinador_general'],
    maintenance_message: 'Consola administrativa de cuentas en mantenimiento temporal.',
  },
  profile: {
    id: 'profile',
    name: 'Mi Perfil & Cooldown (7 Días)',
    category: 'Ficha Personal Asys',
    route: '/profile',
    status: 'public',
    minRole: 'analista_operador',
    onlyFounderDev: false,
    allowedRoles: [...ALL_ROLE_KEYS],
    maintenance_message: 'Edición de ficha personal temporalmente deshabilitada.',
  },
};

export const DEFAULT_MODAL_PERMISSIONS: Record<string, ModalPermission> = {
  workstation_quick_actions: {
    id: 'workstation_quick_actions',
    name: 'Modal: Iniciar Estación de Trabajo',
    description: 'Despacho guiado paso a paso desde el Lobby principal',
    enabled: true,
    onlyFounderDev: false,
    allowedRoles: [...ALL_ROLE_KEYS],
  },
  manuales_modal: {
    id: 'manuales_modal',
    name: 'Modal: Manuales Operativos',
    description: 'Botón y visor de guías operativas en barra superior y módulos',
    enabled: true,
    onlyFounderDev: false,
    allowedRoles: [...ALL_ROLE_KEYS],
  },
  notificaciones_modal: {
    id: 'notificaciones_modal',
    name: 'Modal: Centro de Notificaciones',
    description: 'Campana de avisos, tareas pendientes y alertas en barra superior',
    enabled: true,
    onlyFounderDev: false,
    allowedRoles: [...ALL_ROLE_KEYS],
  },
  encuestas_modal: {
    id: 'encuestas_modal',
    name: 'Modal: Sondeos & Encuestas',
    description: 'Acceso al modal de encuestas operativas, respuestas, resultados e historial',
    enabled: true,
    onlyFounderDev: false,
    allowedRoles: [...ALL_ROLE_KEYS],
  },
  emitir_aviso_modal: {
    id: 'emitir_aviso_modal',
    name: 'Modal: Emitir Aviso Transversal',
    description: 'Difusión de comunicados institucionales desde la barra superior y /users',
    enabled: true,
    onlyFounderDev: false,
    allowedRoles: ['fundador_dev', 'superadmin', 'admin', 'coordinador_general', 'coordinador', 'supervisor'],
  },
  asys_admin_bridge_modal: {
    id: 'asys_admin_bridge_modal',
    name: 'Modal: Control Rápido ASYS (/users)',
    description: 'Puente de monitoreo y marcaje manual ASYS dentro de Gestión de Usuarios',
    enabled: true,
    onlyFounderDev: false,
    allowedRoles: ['fundador_dev', 'superadmin', 'admin', 'coordinador_general', 'coordinador', 'supervisor'],
  },
  module_governance_modal: {
    id: 'module_governance_modal',
    name: 'Modal: Consola Fundador Dev (Módulos y Modales)',
    description: 'Control centralizado de visibilidad por rol (Fundador Dev siempre tiene acceso)',
    enabled: true,
    onlyFounderDev: true,
    allowedRoles: ['fundador_dev'],
  },
  error_logs_modal: {
    id: 'error_logs_modal',
    name: 'Modal: Registro de Errores & Telemetría Dev',
    description: 'Monitor deduplicado de fallos, ocurrencias, rutas y acciones disparadoras',
    enabled: true,
    onlyFounderDev: true,
    allowedRoles: ['fundador_dev'],
  },
};

export const DEFAULT_MANUAL_PERMISSIONS: Record<string, ManualPermission> = {
  asys: {
    id: 'asys',
    name: 'Manual: ASYS — Asistencia & Guardias',
    description: 'Guía de marcaje QR/GPS, turnos, permisos y monitor de asistencia',
    linkedModuleId: 'asys',
    enabled: true,
    syncWithTarget: true,
    onlyFounderDev: false,
    allowedRoles: [...ALL_ROLE_KEYS],
  },
  oriana: {
    id: 'oriana',
    name: 'Manual: ORIANA — Command Center',
    description: 'Guía de reporte diario operativo, modos, campañas y validación',
    linkedModuleId: 'oriana',
    enabled: true,
    syncWithTarget: true,
    onlyFounderDev: false,
    allowedRoles: [...ALL_ROLE_KEYS],
  },
  briana: {
    id: 'briana',
    name: 'Manual: BRIANA — Telefonía Celular',
    description: 'Guía de vinculación Samsung SIM, WhatsApp y tipificación de llamadas',
    linkedModuleId: 'briana',
    enabled: true,
    syncWithTarget: true,
    onlyFounderDev: false,
    allowedRoles: [...ALL_ROLE_KEYS],
  },
  reclasificacion: {
    id: 'reclasificacion',
    name: 'Manual: Reclasificación & Triage',
    description: 'Guía de auditoría de incidencias, lotes comunales y matriz en cascada',
    linkedModuleId: 'reclasificacion',
    enabled: true,
    syncWithTarget: true,
    onlyFounderDev: false,
    allowedRoles: [...ALL_ROLE_KEYS],
  },
  jade: {
    id: 'jade',
    name: 'Manual: JADE — Planificación & Misiones',
    description: 'Guía de actividades territoriales, Classroom y rendición de cuentas',
    linkedModuleId: 'jade',
    enabled: true,
    syncWithTarget: true,
    onlyFounderDev: false,
    allowedRoles: [...ALL_ROLE_KEYS],
  },
  elecciones: {
    id: 'elecciones',
    name: 'Manual: Sala Nacional Electoral',
    description: 'Guía de cortes horarios (9 AM - 8 PM), mesas y reporte de incidencias',
    linkedModuleId: 'elecciones',
    enabled: true,
    syncWithTarget: true,
    onlyFounderDev: false,
    allowedRoles: [...ALL_ROLE_KEYS],
  },
  encuestas: {
    id: 'encuestas',
    name: 'Manual: Sondeos & Encuestas Operativas',
    description: 'Guía para responder, crear y analizar encuestas internas',
    linkedModalId: 'encuestas_modal',
    enabled: true,
    syncWithTarget: true,
    onlyFounderDev: false,
    allowedRoles: [...ALL_ROLE_KEYS],
  },
  gobernanza: {
    id: 'gobernanza',
    name: 'Manual: Gobernanza, Personal (/users) & RBAC',
    description: 'Guía administrativa de cuentas, roles, avisos transversales y feature flags',
    linkedModuleId: 'users',
    enabled: true,
    syncWithTarget: true,
    onlyFounderDev: false,
    allowedRoles: ['fundador_dev', 'superadmin', 'admin', 'coordinador_general'],
  },
};

let memoryGovernanceCache: { data: GovernanceConfig; fetchedAt: number } | null = null;

function mergeGovernanceConfig(raw?: Partial<GovernanceConfig> | null): GovernanceConfig {
  const modules: Record<string, ModuleFlag> = {};
  for (const key of Object.keys(DEFAULT_FLAGS)) {
    const def = DEFAULT_FLAGS[key];
    const incoming = raw?.modules?.[key];
    modules[key] = incoming
      ? {
          ...def,
          ...incoming,
          allowedRoles: Array.isArray(incoming.allowedRoles) ? incoming.allowedRoles : def.allowedRoles,
        }
      : { ...def };
  }

  const modals: Record<string, ModalPermission> = {};
  for (const key of Object.keys(DEFAULT_MODAL_PERMISSIONS)) {
    const def = DEFAULT_MODAL_PERMISSIONS[key];
    const incoming = raw?.modals?.[key];
    modals[key] = incoming
      ? {
          ...def,
          ...incoming,
          allowedRoles: Array.isArray(incoming.allowedRoles) ? incoming.allowedRoles : def.allowedRoles,
        }
      : { ...def };
  }

  const manuals: Record<string, ManualPermission> = {};
  for (const key of Object.keys(DEFAULT_MANUAL_PERMISSIONS)) {
    const def = DEFAULT_MANUAL_PERMISSIONS[key];
    const incoming = raw?.manuals?.[key];
    manuals[key] = incoming
      ? {
          ...def,
          ...incoming,
          syncWithTarget: incoming.syncWithTarget !== undefined ? Boolean(incoming.syncWithTarget) : def.syncWithTarget,
          allowedRoles: Array.isArray(incoming.allowedRoles) ? incoming.allowedRoles : def.allowedRoles,
        }
      : { ...def };
  }

  return { modules, modals, manuals };
}

function readLocalGovernanceFallback(): GovernanceConfig {
  for (const candidate of [TMP_FLAGS_FILE, PRIMARY_FLAGS_FILE]) {
    try {
      if (fs.existsSync(candidate)) {
        const parsed = JSON.parse(fs.readFileSync(candidate, 'utf-8'));
        if (parsed && (parsed.modules || parsed.modals)) {
          return mergeGovernanceConfig(parsed);
        }
      }
    } catch {
      // probar siguiente ruta
    }
  }
  return mergeGovernanceConfig(null);
}

function writeLocalGovernanceFallback(cfg: GovernanceConfig) {
  for (const candidate of [PRIMARY_FLAGS_FILE, TMP_FLAGS_FILE]) {
    try {
      fs.mkdirSync(path.dirname(candidate), { recursive: true });
      fs.writeFileSync(candidate, JSON.stringify(cfg, null, 2), 'utf-8');
      return;
    } catch {
      // ignore read-only fs in Vercel
    }
  }
}

export async function getGovernanceConfigAsync(supabase?: any): Promise<GovernanceConfig> {
  if (memoryGovernanceCache && Date.now() - memoryGovernanceCache.fetchedAt < GOVERNANCE_CACHE_TTL_MS) {
    return memoryGovernanceCache.data;
  }

  if (supabase) {
    try {
      const { data, error } = await (supabase.from('nexus_governance_config') as any)
        .select('payload')
        .eq('config_key', 'governance_v1')
        .maybeSingle();

      if (!error && data?.payload) {
        const merged = mergeGovernanceConfig(data.payload);
        memoryGovernanceCache = { data: merged, fetchedAt: Date.now() };
        return merged;
      }
    } catch {
      // fallback si tabla aún no existe o red restringida
    }
  }

  const localCfg = readLocalGovernanceFallback();
  memoryGovernanceCache = { data: localCfg, fetchedAt: Date.now() };
  return localCfg;
}

export async function saveGovernanceConfigAsync(
  cfg: GovernanceConfig,
  updatedBy: string,
  supabase?: any
): Promise<{ ok: boolean; persistedInDb: boolean; config: GovernanceConfig }> {
  const merged = mergeGovernanceConfig(cfg);
  memoryGovernanceCache = { data: merged, fetchedAt: Date.now() };
  writeLocalGovernanceFallback(merged);

  let persistedInDb = false;
  if (supabase) {
    try {
      const { error } = await (supabase.from('nexus_governance_config') as any).upsert(
        {
          config_key: 'governance_v1',
          payload: merged,
          updated_by: updatedBy,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'config_key' }
      );
      if (!error) persistedInDb = true;
    } catch {
      persistedInDb = false;
    }
  }

  return { ok: true, persistedInDb, config: merged };
}

export function getModuleFlags(): Record<string, ModuleFlag> {
  if (memoryGovernanceCache) return memoryGovernanceCache.data.modules;
  const local = readLocalGovernanceFallback();
  memoryGovernanceCache = { data: local, fetchedAt: Date.now() };
  return local.modules;
}

export function saveModuleFlags(flags: Record<string, ModuleFlag>): boolean {
  const current = memoryGovernanceCache?.data || readLocalGovernanceFallback();
  const next = mergeGovernanceConfig({ modules: flags, modals: current.modals, manuals: current.manuals });
  memoryGovernanceCache = { data: next, fetchedAt: Date.now() };
  writeLocalGovernanceFallback(next);
  return true;
}
