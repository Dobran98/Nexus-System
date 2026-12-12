import crypto from 'crypto';

export type ErrorSeverity = 'critical' | 'error' | 'warning';
export type ErrorSource = 'client' | 'api' | 'spa';
export type ErrorStatus = 'open' | 'investigating' | 'resolved' | 'ignored';

export interface ErrorLogRecord {
  id: number;
  fingerprint: string;
  module: string;
  route: string;
  action_trigger: string;
  error_message: string;
  error_stack: string;
  http_status: number | null;
  severity: ErrorSeverity;
  source: ErrorSource;
  occurrences: number;
  status: ErrorStatus;
  last_user_email: string;
  last_user_role: string;
  affected_users: string[];
  sample_context: Record<string, any>;
  resolution_notes: string;
  first_seen_at: string;
  last_seen_at: string;
  resolved_at: string | null;
  resolved_by: string;
}

export interface RecordErrorInput {
  module?: string;
  route?: string;
  actionTrigger?: string;
  message: string;
  stack?: string;
  httpStatus?: number | null;
  severity?: ErrorSeverity;
  source?: ErrorSource;
  userEmail?: string;
  userRole?: string;
  context?: Record<string, any>;
}

const SENSITIVE_KEYS = ['password', 'clave', 'token', 'secret', 'authorization', 'cookie', 'newpassword', 'p_password'];

export function sanitizeContext(obj: any, depth = 0): Record<string, any> {
  if (!obj || typeof obj !== 'object' || depth > 3) return {};
  const out: Record<string, any> = {};
  const entries = Object.entries(obj).slice(0, 20);
  for (const [k, v] of entries) {
    const kLow = k.toLowerCase();
    if (SENSITIVE_KEYS.some((s) => kLow.includes(s))) {
      out[k] = '[REDACTED]';
      continue;
    }
    if (v === null || v === undefined) {
      out[k] = v;
    } else if (typeof v === 'string') {
      out[k] = v.length > 300 ? v.slice(0, 300) + '…' : v;
    } else if (typeof v === 'number' || typeof v === 'boolean') {
      out[k] = v;
    } else if (Array.isArray(v)) {
      out[k] = `[Array(${v.length})]`;
    } else if (typeof v === 'object') {
      out[k] = sanitizeContext(v, depth + 1);
    }
  }
  return out;
}

export function inferModuleFromPath(routeOrAction: string): string {
  const s = String(routeOrAction || '').toLowerCase();
  if (s.includes('/asistencia') || s.includes('/asys') || s.startsWith('asys:')) return 'asys';
  if (s.includes('/oriana') || s.startsWith('oriana:')) return 'oriana';
  if (s.includes('/llamadas') || s.includes('/briana') || s.startsWith('briana:')) return 'briana';
  if (s.includes('/reclasificacion')) return 'reclasificacion';
  if (s.includes('/elecciones')) return 'elecciones';
  if (s.includes('/planificacion') || s.includes('jade')) return 'jade';
  if (s.includes('/users') || s.includes('/admin/users') || s.includes('/admin/usuarios')) return 'users';
  if (s.includes('/notificaciones')) return 'notificaciones';
  if (s.includes('/encuestas')) return 'encuestas';
  if (s.includes('/profile')) return 'profile';
  if (s.includes('/ingest') || s.includes('/campaigns/')) return 'ingest';
  if (s.includes('/module-flags') || s.includes('/lifecycle') || s.includes('/scoring')) return 'gobernanza';
  if (s.includes('/attendance')) return 'asys';
  if (s.includes('/auth') || s.includes('/login')) return 'auth';
  if (s === '/' || s === '') return 'lobby';
  return 'general';
}

export function normalizeMessageForFingerprint(message: string): string {
  return String(message || 'Error desconocido')
    .toLowerCase()
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>')
    .replace(/\b\d{4}-\d{2}-\d{2}(?:[t ]\d{2}:\d{2}:\d{2}(?:\.\d+)?z?)?\b/gi, '<date>')
    .replace(/\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/gi, '<email>')
    .replace(/\b\d{4,}\b/g, '<num>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 260);
}

export function buildErrorFingerprint(input: {
  module: string;
  actionTrigger: string;
  httpStatus?: number | null;
  message: string;
}): string {
  const normAction = String(input.actionTrigger || '')
    .toLowerCase()
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>')
    .replace(/\b\d{4,}\b/g, '<num>')
    .trim();
  const normMsg = normalizeMessageForFingerprint(input.message);
  const raw = `${input.module.toLowerCase()}|${normAction}|${input.httpStatus ?? ''}|${normMsg}`;
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 40);
}

// Buffer de respaldo en memoria si la migración 0014 aún no ha sido aplicada en Supabase
const g = globalThis as unknown as {
  __nexusErrorLogsMem?: Map<string, ErrorLogRecord>;
  __nexusErrorLogSeq?: number;
};

function getMemStore(): Map<string, ErrorLogRecord> {
  if (!g.__nexusErrorLogsMem) {
    g.__nexusErrorLogsMem = new Map<string, ErrorLogRecord>();
    g.__nexusErrorLogSeq = 1;
  }
  return g.__nexusErrorLogsMem;
}

function upsertMemoryError(payload: {
  fingerprint: string;
  module: string;
  route: string;
  action_trigger: string;
  error_message: string;
  error_stack: string;
  http_status: number | null;
  severity: ErrorSeverity;
  source: ErrorSource;
  user_email: string;
  user_role: string;
  sample_context: Record<string, any>;
}): ErrorLogRecord {
  const store = getMemStore();
  const nowIso = new Date().toISOString();
  const existing = store.get(payload.fingerprint);

  if (existing) {
    existing.occurrences += 1;
    existing.last_seen_at = nowIso;
    if (payload.route) existing.route = payload.route;
    if (payload.error_stack) existing.error_stack = payload.error_stack;
    if (payload.user_email) {
      existing.last_user_email = payload.user_email;
      if (!existing.affected_users.includes(payload.user_email) && existing.affected_users.length < 15) {
        existing.affected_users.push(payload.user_email);
      }
    }
    if (payload.user_role) existing.last_user_role = payload.user_role;
    if (Object.keys(payload.sample_context).length > 0) existing.sample_context = payload.sample_context;
    if (existing.status === 'resolved') existing.status = 'open';
    return existing;
  }

  // Limitar a 200 errores únicos en memoria
  if (store.size >= 200) {
    const oldestKey = store.keys().next().value;
    if (oldestKey) store.delete(oldestKey);
  }

  const nextId = (g.__nexusErrorLogSeq = (g.__nexusErrorLogSeq || 0) + 1);
  const created: ErrorLogRecord = {
    id: nextId,
    fingerprint: payload.fingerprint,
    module: payload.module,
    route: payload.route,
    action_trigger: payload.action_trigger,
    error_message: payload.error_message,
    error_stack: payload.error_stack,
    http_status: payload.http_status,
    severity: payload.severity,
    source: payload.source,
    occurrences: 1,
    status: 'open',
    last_user_email: payload.user_email,
    last_user_role: payload.user_role,
    affected_users: payload.user_email ? [payload.user_email] : [],
    sample_context: payload.sample_context,
    resolution_notes: '',
    first_seen_at: nowIso,
    last_seen_at: nowIso,
    resolved_at: null,
    resolved_by: '',
  };
  store.set(payload.fingerprint, created);
  return created;
}

export function getMemoryErrorLogs(): ErrorLogRecord[] {
  return Array.from(getMemStore().values());
}

export function updateMemoryErrorLog(id: number, patch: Partial<ErrorLogRecord>): ErrorLogRecord | null {
  const store = getMemStore();
  let found: ErrorLogRecord | null = null;
  store.forEach((item) => {
    if (item.id === id) {
      Object.assign(item, patch);
      found = item;
    }
  });
  return found;
}

export function deleteMemoryErrorLog(id?: number, clearResolved = false): number {
  const store = getMemStore();
  let removed = 0;
  Array.from(store.entries()).forEach(([fp, item]) => {
    if (id !== undefined && item.id === id) {
      store.delete(fp);
      removed++;
    } else if (clearResolved && (item.status === 'resolved' || item.status === 'ignored')) {
      store.delete(fp);
      removed++;
    }
  });
  return removed;
}

export async function recordErrorLog(
  input: RecordErrorInput,
  supabase?: any
): Promise<{ persistedInDb: boolean; fingerprint: string; occurrences?: number }> {
  const cleanMsg = String(input.message || 'Error sin descripción').trim().slice(0, 1000);
  const route = String(input.route || '').trim().slice(0, 255);
  const actionTrigger = String(input.actionTrigger || route || 'unknown_action').trim().slice(0, 255);
  const moduleName = (input.module || inferModuleFromPath(`${route} ${actionTrigger}`)).toLowerCase().slice(0, 64);
  const httpStatus = typeof input.httpStatus === 'number' && Number.isFinite(input.httpStatus) ? input.httpStatus : null;
  const severity: ErrorSeverity =
    input.severity ||
    (httpStatus && httpStatus >= 500 ? 'critical' : httpStatus === 403 || httpStatus === 401 ? 'warning' : 'error');
  const source: ErrorSource = input.source || 'client';
  const stack = String(input.stack || '').trim().slice(0, 2000);
  const userEmail = String(input.userEmail || '').trim().toLowerCase().slice(0, 160);
  const userRole = String(input.userRole || '').trim().slice(0, 80);
  const sampleContext = sanitizeContext(input.context || {});

  const fingerprint = buildErrorFingerprint({
    module: moduleName,
    actionTrigger,
    httpStatus,
    message: cleanMsg,
  });

  if (supabase) {
    try {
      const { data, error } = await (supabase.rpc as any)('nexus_log_error', {
        p_fingerprint: fingerprint,
        p_module: moduleName,
        p_route: route,
        p_action_trigger: actionTrigger,
        p_error_message: cleanMsg,
        p_error_stack: stack,
        p_http_status: httpStatus,
        p_severity: severity,
        p_source: source,
        p_user_email: userEmail,
        p_user_role: userRole,
        p_sample_context: sampleContext,
      });

      if (!error && data) {
        return {
          persistedInDb: true,
          fingerprint,
          occurrences: data.occurrences ?? 1,
        };
      }
    } catch {
      // Fallback en memoria si la RPC 0014 aún no está desplegada en Supabase
    }
  }

  const mem = upsertMemoryError({
    fingerprint,
    module: moduleName,
    route,
    action_trigger: actionTrigger,
    error_message: cleanMsg,
    error_stack: stack,
    http_status: httpStatus,
    severity,
    source,
    user_email: userEmail,
    user_role: userRole,
    sample_context: sampleContext,
  });

  return {
    persistedInDb: false,
    fingerprint,
    occurrences: mem.occurrences,
  };
}
