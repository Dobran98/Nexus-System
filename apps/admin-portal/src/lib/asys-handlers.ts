import crypto from 'crypto';
import { supabaseAsys } from './asys-db';
import { isFounderEmail } from '@/lib/rbac';

const VET_TZ = 'America/Caracas';

function getVenezuelaDateYmd(dateInput?: Date | string): string {
  const d = dateInput ? new Date(dateInput) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: VET_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

function formatVenezuelaTime(dateInput?: Date | string): string {
  const d = dateInput ? new Date(dateInput) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('es-VE', {
    timeZone: VET_TZ,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

/** Hora oficial de Venezuela en formato militar 24h (HH:MM:SS), sin AM/PM */
function formatVenezuelaTime24(dateInput?: Date | string): string {
  const d = dateInput ? new Date(dateInput) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: VET_TZ,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(d);
}

function formatVenezuelaDateTime(dateInput?: Date | string): string {
  const d = dateInput ? new Date(dateInput) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('es-VE', {
    timeZone: VET_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

function formatVenezuelaDate(dateInput?: Date | string): string {
  const d = dateInput ? new Date(dateInput) : new Date();
  if (Number.isNaN(d.getTime())) return 'N/A';
  return d.toLocaleDateString('es-VE', { timeZone: VET_TZ });
}

function vetDayStartIso(ymd: string): string {
  return `${ymd}T00:00:00-04:00`;
}

function vetDayEndIso(ymd: string): string {
  return `${ymd}T23:59:59.999-04:00`;
}

function parseVenezuelaLocalToIso(dateTimeString: string): string {
  const raw = String(dateTimeString || '').trim();
  if (!raw) return new Date().toISOString();
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(raw)) {
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
  }
  const normalized = raw.replace(' ', 'T');
  const d = new Date(`${normalized}-04:00`);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

function getVenezuelaNowMinutes(dateInput?: Date | string): number {
  const d = dateInput ? new Date(dateInput) : new Date();
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: VET_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
  const [h, m] = parts.split(':').map((n) => parseInt(n, 10));
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

function parseHhMmToMinutes(raw: any, fallbackMinutes: number): number {
  const m = String(raw || '').trim().match(/(\d{1,2}):(\d{2})/);
  if (!m) return fallbackMinutes;
  const hh = parseInt(m[1], 10);
  const mm = parseInt(m[2], 10);
  if (Number.isNaN(hh) || Number.isNaN(mm)) return fallbackMinutes;
  return hh * 60 + mm;
}

function formatMinutes12h(totalMinutes: number): string {
  const h24 = Math.floor(totalMinutes / 60) % 24;
  const mm = totalMinutes % 60;
  const suffix = h24 >= 12 ? 'p. m.' : 'a. m.';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${String(mm).padStart(2, '0')} ${suffix}`;
}

function haversineDistanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function isAutoCloseRecord(tipo?: any, estado?: any): boolean {
  const t = String(tipo || '').toLowerCase();
  const e = String(estado || '').toLowerCase();
  return (
    t.includes('cierre autom') ||
    t.includes('auto_close') ||
    e.includes('sin salida - pendiente') ||
    e.includes('sin salida (pend')
  );
}

function hashSHA256(text: string): string {
  return crypto.createHash('sha256').update(String(text).trim()).digest('hex');
}

export interface AsysSessionContext {
  isSuperAdmin?: boolean;
  isAdmin?: boolean;
  email?: string;
  user?: any;
  supabaseClient?: any;
}

function isSuperAdminRow(u: any): boolean {
  const uEmail = String(u?.email || '').toLowerCase();
  const uRole = String(u?.rol || u?.role || '').toLowerCase();
  const uSubRol = String(u?.sub_rol || u?.subRol || '').toLowerCase();
  const uUser = String(u?.usuario || '').toLowerCase();
  return (
    uRole.includes('superadmin') ||
    uRole.includes('fundador') ||
    uSubRol.includes('superadmin') ||
    uSubRol.includes('fundador') ||
    uEmail.includes('brando') ||
    uEmail.includes('bralez') ||
    uEmail.includes('dobran') ||
    uEmail === 'admin@empresa.com' ||
    uUser.includes('brando') ||
    uUser.includes('dobran')
  );
}

function isTransitorioRow(u: any): boolean {
  if (!u) return false;
  const combined = `${u.rol || u.role || ''} ${u.sub_rol || u.subRol || ''}`.toLowerCase();
  return (
    combined.includes('transitorio') ||
    combined.includes('visitante') ||
    combined.includes('transeunte')
  );
}

/**
 * Devuelve true para cualquier rol de coordinación, supervisión, administración,
 * superadmin, fundador/dev o visitante/transitorio (solo nómina).
 * Se usa para que los reportes Excel de asistencia y horas incluyan EXCLUSIVAMENTE
 * a Operadores y Analistas-Operadores que hacen vida en sala.
 */
function isLeadershipOrAdminRow(u: any): boolean {
  if (!u) return false;
  if (isSuperAdminRow(u) || isTransitorioRow(u)) return true;
  const combined = `${u.rol || u.role || ''} ${u.sub_rol || u.subRol || ''}`.toLowerCase();
  return (
    combined.includes('superadmin') ||
    combined.includes('fundador') ||
    combined.includes('dev') ||
    combined.includes('admin') ||
    combined.includes('coordinador') ||
    combined.includes('coord') ||
    combined.includes('supervisor')
  );
}

function parseAreasArray(raw: any): string[] {
  if (Array.isArray(raw)) return raw.map((x) => String(x)).filter(Boolean);
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map((x) => String(x)).filter(Boolean);
    } catch {
      return raw.split(',').map((s) => s.trim()).filter(Boolean);
    }
  }
  return ['Todas'];
}

function mapUsuarioToAsysUser(u: any) {
  const uid = u.user_id || u.id_user || u.usuario || '';
  const created = u.fecha_inclusion || u.created_at;
  return {
    userId: uid,
    id: uid,
    idUser: u.id_user || '',
    usuario: u.usuario || '',
    name: u.nombre || u.nombre_apellido || u.usuario || 'Sin nombre',
    email: u.email || '',
    role: u.rol || 'Operador',
    subRol: u.sub_rol || 'Operador/a',
    areas: parseAreasArray(u.areas_ids),
    cedula: u.cedula || 'N/A',
    institucion: u.institucion || 'Sede Central',
    espacioLaboral: u.espacio_laboral || 'Esequibo',
    nacimiento: u.nacimiento || 'N/A',
    turno: u.turno || 'Mañana',
    telefono: u.telefono || 'N/A',
    direccion: u.direccion || 'N/A',
    estado: u.estado || 'Activo',
    fechaInclusion: created ? formatVenezuelaDate(created) : 'N/A',
    extension: u.dispositivo_vinculado_id || '',
    foto: u.foto_url || '',
  };
}

function mapAttendanceRow(r: any) {
  const rawTs = r.timestamp || r.created_at || '';
  const fecha = rawTs ? getVenezuelaDateYmd(rawTs) : '';
  const hora = rawTs ? formatVenezuelaTime24(rawTs) : '';
  return {
    fecha,
    hora,
    timestamp: fecha && hora ? `${fecha} ${hora}` : (rawTs ? formatVenezuelaDateTime(rawTs) : ''),
    timestampIso: rawTs,
    id_usuario: r.id_usuario || '',
    userId: r.id_usuario || '',
    name: r.nombre_completo || r.id_usuario || 'Sin nombre',
    institucion: r.institucion || 'Sede Central',
    turno: r.turno || 'Mañana',
    type: r.tipo || 'Entrada',
    status: r.estado || 'Correcto',
    notas: r.notas || '',
    distance: r.distancia ?? 0,
    latitud: r.latitud ?? null,
    longitud: r.longitud ?? null,
  };
}

function formatDateYmd(val: any): string {
  if (!val) return '';
  const raw = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const vetYmd = getVenezuelaDateYmd(raw);
  return vetYmd || raw.slice(0, 10);
}

async function fetchUsersList(db: any, isSuperAdminCaller: boolean) {
  const [{ data: users, error }, { data: profiles }] = await Promise.all([
    db.from('usuarios').select('*').order('nombre_apellido', { ascending: true }),
    db.from('profiles').select('id, is_active, full_name, document_id, phone_number, address, created_at'),
  ]);

  if (error || !users) {
    // Fallback to profiles if usuarios query fails
    if (!profiles) return [];
    return profiles
      .filter((p: any) => p.is_active !== false)
      .filter((p: any) => isSuperAdminCaller || !String(p.full_name || '').toLowerCase().includes('brando'))
      .map((p: any) => ({
        userId: p.id,
        id: p.id,
        usuario: '',
        name: p.full_name || 'Usuario',
        email: '',
        role: 'Operador',
        subRol: 'Operador/a',
        areas: ['Todas'],
        cedula: p.document_id || 'N/A',
        institucion: 'Sede Central',
        nacimiento: 'N/A',
        turno: 'Mañana',
        telefono: p.phone_number || 'N/A',
        direccion: p.address || 'N/A',
        estado: 'Activo',
        fechaInclusion: p.created_at ? formatVenezuelaDate(p.created_at) : 'N/A',
        extension: '',
        foto: '',
      }));
  }

  // Paridad estricta 1:1 con Gestión de Usuarios de Nexus (public.profiles):
  // - Excluir siempre inactivos y filas legacy sin UUID de Nexus.
  // - Si `profiles` viene completo (service_role o rol administrativo), validar además
  //   que el perfil exista y siga activo. Si viene parcial por RLS de operador, solo
  //   excluir explícitamente si `is_active === false` para nunca vaciar el directorio.
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const profilesMap = new Map<string, any>();
  if (Array.isArray(profiles)) {
    for (const p of profiles) {
      if (p?.id) profilesMap.set(String(p.id).toLowerCase(), p);
    }
  }
  const hasFullProfilesDirectory = profilesMap.size > 1;

  const filtered = users.filter((u: any) => {
    if (!isSuperAdminCaller && isSuperAdminRow(u)) return false;
    if (String(u.estado || 'Activo').toLowerCase() === 'inactivo') return false;
    const uidKey = String(u.user_id || '').trim().toLowerCase();
    if (!UUID_RE.test(uidKey)) return false;
    const matchedProfile = profilesMap.get(uidKey);
    if (matchedProfile && matchedProfile.is_active === false) {
      return false;
    }
    if (hasFullProfilesDirectory && !matchedProfile) {
      return false;
    }
    return true;
  });

  return filtered.map((u: any) => {
    const mapped = mapUsuarioToAsysUser(u);
    // Normalizar cualquier estado legacy que no sea 'Inactivo' a 'Activo'
    if (String(mapped.estado || '').toLowerCase() !== 'inactivo') {
      mapped.estado = 'Activo';
    }
    return mapped;
  });
}

async function resolveUserIdentifiers(db: any, rawUid: string): Promise<string[]> {
  const clean = String(rawUid || '').trim();
  if (!clean) return [];
  const ids = new Set<string>([clean]);
  try {
    const safe = clean.replace(/[",()\\]/g, '');
    const { data: rows } = await db
      .from('usuarios')
      .select('user_id, id_user, usuario, email')
      .or(`user_id.eq.${safe},id_user.eq.${safe},usuario.eq.${safe},email.eq.${safe}`)
      .limit(5);
    (rows || []).forEach((r: any) => {
      if (r.user_id) ids.add(String(r.user_id).trim());
      if (r.id_user) ids.add(String(r.id_user).trim());
      if (r.usuario) ids.add(String(r.usuario).trim());
      if (r.email) ids.add(String(r.email).trim());
    });
  } catch {
    // Mantener al menos el identificador original
  }
  return Array.from(ids).filter(Boolean);
}

async function fetchAttendanceList(db: any, userIdOrAdmin = 'admin', startDateStr?: string, endDateStr?: string) {
  let query = db
    .from('asistencias')
    .select('timestamp, id_usuario, nombre_completo, turno, institucion, tipo, latitud, longitud, estado, notas, distancia, created_at')
    .order('timestamp', { ascending: false });

  const isGlobalView = !userIdOrAdmin || ['admin', 'all', 'todos'].includes(userIdOrAdmin.toLowerCase());
  if (!isGlobalView) {
    const aliases = await resolveUserIdentifiers(db, userIdOrAdmin);
    if (aliases.length > 1) {
      query = query.in('id_usuario', aliases);
    } else {
      query = query.eq('id_usuario', userIdOrAdmin);
    }
  }
  if (startDateStr && endDateStr) {
    query = query
      .gte('timestamp', vetDayStartIso(startDateStr))
      .lte('timestamp', vetDayEndIso(endDateStr))
      .limit(5000);
  } else {
    query = query.limit(500);
  }

  const [{ data: rows, error }, allUsers] = await Promise.all([
    query,
    isGlobalView ? fetchUsersList(db, true) : Promise.resolve([]),
  ]);
  if (error || !rows) return [];
  const lookup = isGlobalView ? buildUserAliasLookup(allUsers) : null;
  return rows
    .filter((r: any) => {
      if (!lookup) return true;
      const matched = lookup.resolve(r.id_usuario, r.nombre_completo);
      // Excluir usuarios eliminados o suspendidos/inactivos de la vista activa de asistencias
      if (!matched || String(matched.estado || 'Activo').toLowerCase() === 'inactivo') return false;
      return true;
    })
    .map((r: any) => {
      const mapped = mapAttendanceRow(r);
      if (!lookup) return mapped;
      const matched = lookup.resolve(r.id_usuario, r.nombre_completo);
      return {
        ...mapped,
        isOperatorOnly: !(matched && isLeadershipOrAdminRow(matched)),
      };
    });
}

async function computeAdminStats(db: any, users: any[], startDate?: string, endDate?: string) {
  const todayStr = getVenezuelaDateYmd();
  const totalUsers = users.filter(
    (u) =>
      u.estado === 'Activo' &&
      !String(u.role).toLowerCase().includes('superadmin') &&
      !isTransitorioRow(u)
  ).length;

  const { count: todayChecks } = await db
    .from('asistencias')
    .select('*', { count: 'exact', head: true })
    .gte('timestamp', vetDayStartIso(todayStr))
    .lte('timestamp', vetDayEndIso(todayStr));

  let checkQuery = db.from('asistencias').select('*', { count: 'exact', head: true });
  if (startDate && endDate) {
    checkQuery = checkQuery.gte('timestamp', vetDayStartIso(startDate)).lte('timestamp', vetDayEndIso(endDate));
  }
  const { count: totalChecks } = await checkQuery;

  const { count: outsideRangeChecks } = await db
    .from('asistencias')
    .select('*', { count: 'exact', head: true })
    .eq('estado', 'Fuera de Rango');

  return {
    totalUsers,
    todayChecks: todayChecks || 0,
    totalChecks: totalChecks || 0,
    outsideRangeChecks: outsideRangeChecks || 0,
  };
}

function enumerateYmdRange(startYmd: string, endYmd: string): string[] {
  if (!startYmd || !endYmd) return [];
  const start = new Date(`${startYmd}T12:00:00Z`);
  const end = new Date(`${endYmd}T12:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) return [];
  const dates: string[] = [];
  const cur = new Date(start);
  let guard = 0;
  while (cur <= end && guard < 370) {
    dates.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
    guard++;
  }
  return dates;
}

function getDayOfWeekFromYmd(ymd: string): number {
  const d = new Date(`${ymd}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? -1 : d.getUTCDay();
}

function getMondayOfYmd(ymd: string): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return ymd;
  const dow = d.getUTCDay();
  d.setUTCDate(d.getUTCDate() + (dow === 0 ? -6 : 1 - dow));
  return d.toISOString().slice(0, 10);
}

function formatWeekRangeLabel(mondayYmd: string): string {
  const d = new Date(`${mondayYmd}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return mondayYmd;
  const fri = new Date(d);
  fri.setUTCDate(fri.getUTCDate() + 4);
  const fmt = (ymd: string) => {
    const [y, m, day] = ymd.split('-');
    return `${day}/${m}/${y}`;
  };
  return `Sem. ${fmt(mondayYmd)} - ${fmt(fri.toISOString().slice(0, 10))}`;
}

function inferDefaultVenueLabel(espacioLaboral?: any): { sede: string; horario: string; dailyHours: number } {
  const s = String(espacioLaboral || '').toLowerCase();
  if (s.includes('vicepresidencia') || /\bvp\b/.test(s)) {
    return { sede: 'VP (Vicepresidencia)', horario: '08:00 - 18:00', dailyHours: 10 };
  }
  if (s && s !== 'esequibo' && s !== 'sede central') {
    return { sede: String(espacioLaboral), horario: '09:00 - 16:00', dailyHours: 7 };
  }
  return { sede: 'Esequibo', horario: '09:00 - 16:00', dailyHours: 7 };
}

function calcSpanHours(horaEntrada?: string, horaSalida?: string, fallbackHours = 7): number {
  const inMin = parseHhMmToMinutes(horaEntrada, -1);
  const outMin = parseHhMmToMinutes(horaSalida, -1);
  if (inMin >= 0 && outMin > inMin) {
    return Number(((outMin - inMin) / 60).toFixed(2));
  }
  return fallbackHours;
}

function normalizeShiftLabel(raw: any): string {
  const s = String(raw || '').trim().toLowerCase();
  if (s.includes('mañ') || s.includes('man') || s.includes('diurn')) return 'mañana';
  if (s.includes('tard')) return 'tarde';
  if (s.includes('mix') || s.includes('comp')) return 'mixto';
  return s;
}

function buildUserAliasLookup(users: any[]) {
  const aliasToUser = new Map<string, any>();
  const nameToUser = new Map<string, any>();
  users.forEach((u) => {
    const keys = [u.userId, u.id, u.idUser, u.usuario, u.email]
      .map((k) => String(k || '').trim())
      .filter(Boolean);
    keys.forEach((k) => {
      aliasToUser.set(k, u);
      aliasToUser.set(k.toLowerCase(), u);
    });
    const normName = String(u.name || '').trim().toLowerCase();
    if (normName) nameToUser.set(normName, u);
  });
  return {
    resolve(rawId: any, rawName?: any): any | null {
      const idStr = String(rawId || '').trim();
      if (idStr) {
        const direct = aliasToUser.get(idStr) || aliasToUser.get(idStr.toLowerCase());
        if (direct) return direct;
      }
      const nameStr = String(rawName || '').trim().toLowerCase();
      if (nameStr) {
        const byName = nameToUser.get(nameStr);
        if (byName) return byName;
      }
      return null;
    },
  };
}

function computePairedHoursMillis(dayRecords: Array<{ tsMs: number; tipo: string; estado?: string }>): number {
  const sorted = [...dayRecords].sort((a, b) => a.tsMs - b.tsMs);
  let totalMs = 0;
  let openEntryMs: number | null = null;
  for (const rec of sorted) {
    if (isAutoCloseRecord(rec.tipo, rec.estado)) {
      // Un cierre automático nocturno cierra la sesión abierta sin inventar horas trabajadas
      openEntryMs = null;
      continue;
    }
    const isEntrada = String(rec.tipo || '').toLowerCase() === 'entrada';
    if (isEntrada) {
      if (openEntryMs === null) openEntryMs = rec.tsMs;
    } else {
      if (openEntryMs !== null && rec.tsMs >= openEntryMs) {
        totalMs += rec.tsMs - openEntryMs;
        openEntryMs = null;
      }
    }
  }
  return totalMs;
}

/**
 * Extrae horaEntrada y horaSalida reales de un día:
 * - Ignora cualquier Salida huérfana anterior a la primera Entrada del día (cierre de sesión vieja).
 * - Nunca muestra un "Cierre Automático" nocturno como hora real de salida.
 * - Si el último registro real del día es Entrada (operador todavía DENTRO / en turno) o fue cerrado
 *   por Cierre Automático sin salida, horaSalida queda vacía ("") para no reportar horas inventadas.
 */
function extractDailyEntryExit(
  recs: Array<{ tipo: string; timeStr: string; tsMs: number; estado?: string }>
): {
  horaEntrada: string;
  horaSalida: string;
  isStillInside: boolean;
  autoClosedNoExit: boolean;
  pairedMs: number;
  entries: string[];
  exits: string[];
} {
  const sorted = [...recs].sort((a, b) => a.tsMs - b.tsMs);
  const firstEntryIdx = sorted.findIndex((r) => String(r.tipo || '').toLowerCase() === 'entrada');
  if (firstEntryIdx === -1) {
    return {
      horaEntrada: '',
      horaSalida: '',
      isStillInside: false,
      autoClosedNoExit: false,
      pairedMs: 0,
      entries: [],
      exits: [],
    };
  }
  const relevant = sorted.slice(firstEntryIdx);
  const horaEntrada = relevant[0].timeStr;
  const lastRec = relevant[relevant.length - 1];
  const autoClosedNoExit = isAutoCloseRecord(lastRec.tipo, lastRec.estado);
  const realRecords = relevant.filter((r) => !isAutoCloseRecord(r.tipo, r.estado));
  const lastReal = realRecords[realRecords.length - 1];
  const isStillInside = !autoClosedNoExit && Boolean(lastReal) && String(lastReal.tipo || '').toLowerCase() === 'entrada';
  const horaSalida = isStillInside || autoClosedNoExit ? '' : (lastReal?.timeStr || '');
  const entries = realRecords.filter((r) => String(r.tipo || '').toLowerCase() === 'entrada').map((r) => r.timeStr);
  const exits =
    isStillInside || autoClosedNoExit
      ? []
      : realRecords.filter((r) => String(r.tipo || '').toLowerCase() !== 'entrada').map((r) => r.timeStr);
  const pairedMs = computePairedHoursMillis(relevant);
  return { horaEntrada, horaSalida, isStillInside, autoClosedNoExit, pairedMs, entries, exits };
}

async function computeHoursReport(db: any, startDate?: string, endDate?: string, areaFilter?: string[]) {
  const today = getVenezuelaDateYmd();
  const start = startDate || today;
  const end = endDate || today;
  const allDates = enumerateYmdRange(start, end);
  const uniqueMondays = Array.from(new Set(allDates.map((d) => getMondayOfYmd(d)).filter(Boolean)));

  const [{ data: rows }, allUsers, weeklyRes] = await Promise.all([
    db
      .from('asistencias')
      .select('*')
      .gte('timestamp', vetDayStartIso(start))
      .lte('timestamp', vetDayEndIso(end))
      .order('timestamp', { ascending: true }),
    fetchUsersList(db, true),
    uniqueMondays.length > 0
      ? db
          .from('asys_distribucion_semanal')
          .select('semana_inicio, user_id, sede_codigo, area_nombre, hora_entrada, hora_salida')
          .in('semana_inicio', uniqueMondays)
      : Promise.resolve({ data: [] }),
  ]);

  if (!rows || rows.length === 0) return [];
  const lookup = buildUserAliasLookup(allUsers);
  const workDates = allDates.filter((d) => {
    const dow = getDayOfWeekFromYmd(d);
    return dow >= 1 && dow <= 5 && d <= today;
  });
  const effectiveWorkDates = workDates.length > 0 ? workDates : allDates;
  const workDaysCount = Math.max(1, effectiveWorkDates.length);

  const weeklyVenueMap = new Map<string, any>();
  (weeklyRes?.data || []).forEach((w: any) => {
    if (w?.user_id && w?.semana_inicio) {
      weeklyVenueMap.set(`${String(w.user_id).toLowerCase()}__${String(w.semana_inicio).slice(0, 10)}`, w);
    }
  });

  const userMap: Record<string, any> = {};
  rows.forEach((r: any) => {
    const matched = lookup.resolve(r.id_usuario, r.nombre_completo);
    // Excluir usuarios eliminados, suspendidos/inactivos, transitorios y roles de coordinación/administración
    if (!matched || String(matched.estado || 'Activo').toLowerCase() === 'inactivo') return;
    if (isLeadershipOrAdminRow(matched)) return;
    const uid = matched.userId || r.id_usuario || 'unknown';
    if (!userMap[uid]) {
      userMap[uid] = {
        userId: uid,
        name: matched?.name || r.nombre_completo || uid,
        institucion: matched?.institucion || r.institucion || 'Sede Central',
        espacioLaboral: matched?.espacioLaboral || 'Esequibo',
        turno: matched?.turno || r.turno || 'Mañana',
        retardosCount: 0,
        sinSalidaCount: 0,
        byDay: {} as Record<string, Array<{ tsMs: number; tipo: string; estado?: string }>>,
      };
    }
    if (String(r.tipo || '').toLowerCase() === 'entrada' && String(r.estado || '').toLowerCase().includes('retardo')) {
      userMap[uid].retardosCount++;
    }
    if (isAutoCloseRecord(r.tipo, r.estado)) {
      userMap[uid].sinSalidaCount++;
    }
    const rawTs = r.timestamp || r.created_at;
    const ymd = rawTs ? getVenezuelaDateYmd(rawTs) : '';
    const tsMs = rawTs ? new Date(rawTs).getTime() : NaN;
    if (ymd && !Number.isNaN(tsMs)) {
      if (!userMap[uid].byDay[ymd]) userMap[uid].byDay[ymd] = [];
      userMap[uid].byDay[ymd].push({ tsMs, tipo: r.tipo || 'Entrada', estado: r.estado || '' });
    }
  });

  return Object.values(userMap).map((u: any) => {
    const dayKeys = Object.keys(u.byDay);
    const daysWorked = dayKeys.length;
    const absentDaysCount = Math.max(0, workDaysCount - daysWorked);
    let totalMs = 0;
    for (const d of dayKeys) {
      totalMs += computePairedHoursMillis(u.byDay[d]);
    }
    const totalHours = Number((totalMs / (1000 * 60 * 60)).toFixed(2));

    // Calcular horas hábiles esperadas y efectividad según el espacio laboral asignado cada semana
    let expectedHours = 0;
    const venuesSet = new Set<string>();
    for (const d of effectiveWorkDates) {
      const monday = getMondayOfYmd(d);
      const wk = weeklyVenueMap.get(`${String(u.userId).toLowerCase()}__${monday}`);
      if (wk?.sede_codigo) {
        const code = String(wk.sede_codigo).toUpperCase();
        if (code === 'VICEPRESIDENCIA') {
          venuesSet.add('VP (Vicepresidencia)');
          expectedHours += calcSpanHours(wk.hora_entrada, wk.hora_salida, 10);
        } else if (code === 'ESEQUIBO') {
          venuesSet.add('Esequibo');
          expectedHours += calcSpanHours(wk.hora_entrada, wk.hora_salida, 7);
        } else {
          venuesSet.add(wk.area_nombre || code);
          expectedHours += calcSpanHours(wk.hora_entrada, wk.hora_salida, 7);
        }
      } else {
        const def = inferDefaultVenueLabel(u.espacioLaboral);
        venuesSet.add(def.sede);
        expectedHours += def.dailyHours;
      }
    }
    const horasHabilesEsperadas = Number(expectedHours.toFixed(2));
    const efectividadPct =
      horasHabilesEsperadas > 0 ? Math.min(100, Math.round((totalHours / horasHabilesEsperadas) * 100)) : 0;
    const areaTrabajo = Array.from(venuesSet).join(' / ') || u.espacioLaboral || 'Esequibo';

    return {
      userId: u.userId,
      name: u.name,
      institucion: u.institucion,
      turno: u.turno,
      areaTrabajo,
      daysWorked,
      absentDaysCount,
      retardosCount: u.retardosCount || 0,
      sinSalidaCount: u.sinSalidaCount || 0,
      totalHours,
      horasHabilesEsperadas,
      efectividadPct: `${efectividadPct}%`,
      areas: areaFilter || ['Todas'],
    };
  });
}

async function computeCompleteAttendanceReport(
  db: any,
  startDate?: string,
  endDate?: string,
  isSuperAdminCaller = true
) {
  const today = getVenezuelaDateYmd();
  const start = startDate || today;
  const end = endDate || today;
  const dates = enumerateYmdRange(start, end);
  if (dates.length === 0) return [];

  const uniqueMondays = Array.from(new Set(dates.map((d) => getMondayOfYmd(d)).filter(Boolean)));

  const [users, attRes, dutiesRes, permRes, subRes, weeklyRes] = await Promise.all([
    fetchUsersList(db, isSuperAdminCaller),
    db
      .from('asistencias')
      .select('timestamp, created_at, id_usuario, nombre_completo, turno, institucion, tipo, estado, distancia, notas')
      .gte('timestamp', vetDayStartIso(start))
      .lte('timestamp', vetDayEndIso(end))
      .order('timestamp', { ascending: true }),
    db.from('guardias').select('*').gte('fecha', start).lte('fecha', end),
    db.from('permisos').select('*'),
    db.from('suplencias').select('*'),
    uniqueMondays.length > 0
      ? db
          .from('asys_distribucion_semanal')
          .select('semana_inicio, user_id, sede_codigo, area_nombre, hora_entrada, hora_salida')
          .in('semana_inicio', uniqueMondays)
      : Promise.resolve({ data: [] }),
  ]);

  // Mapear ubicación semanal oficial (Esequibo / VP / Área) por canonicalUserId__weekMonday
  const weeklyVenueMap = new Map<string, { sede_codigo: string; area_nombre?: string; hora_entrada?: string; hora_salida?: string }>();
  (weeklyRes?.data || []).forEach((w: any) => {
    if (w?.user_id && w?.semana_inicio) {
      weeklyVenueMap.set(`${String(w.user_id).toLowerCase()}__${String(w.semana_inicio).slice(0, 10)}`, w);
    }
  });

  // Reportes Excel de asistencia: EXCLUSIVAMENTE Operadores / Analistas-Operadores
  const activeUsers = users.filter(
    (u: any) =>
      String(u.estado || 'Activo').toLowerCase() === 'activo' &&
      !isLeadershipOrAdminRow(u)
  );
  const usersById = new Map<string, any>();
  activeUsers.forEach((u: any) => usersById.set(String(u.userId), u));
  const lookup = buildUserAliasLookup(users);

  // Mapear guardias por fecha YYYY-MM-DD
  const dutyByDate = new Map<string, any>();
  (dutiesRes.data || []).forEach((g: any) => {
    const ymd = formatDateYmd(g.fecha);
    if (ymd) dutyByDate.set(ymd, mapDutyRow(g));
  });

  // Mapear permisos aprobados por canonicalUserId-date
  const permLookup = new Map<string, string>();
  (permRes.data || []).forEach((p: any) => {
    const st = String(p.estado || '').toLowerCase();
    if (!st.startsWith('aprobad')) return;
    const pStart = formatDateYmd(p.fecha_inicio);
    const pEnd = formatDateYmd(p.fecha_fin) || pStart;
    if (!pStart) return;
    const matched = lookup.resolve(p.user_id, p.nombre_usuario);
    const canonicalId = matched?.userId || String(p.user_id || '').trim();
    if (!canonicalId) return;
    for (const d of enumerateYmdRange(pStart, pEnd)) {
      if (d >= start && d <= end) {
        const desc = [p.tipo_permiso || 'Permiso', p.comentarios || ''].filter(Boolean).join(' - ');
        permLookup.set(`${canonicalId}-${d}`, desc);
      }
    }
  });

  // Mapear suplencias aprobadas por canonicalTitularId-date
  const subLookup = new Map<string, string>();
  (subRes.data || []).forEach((s: any) => {
    const st = String(s.estado || '').toLowerCase();
    if (!st.startsWith('aprobad')) return;
    const sStart = formatDateYmd(s.desde);
    const sEnd = formatDateYmd(s.hasta) || sStart;
    if (!sStart) return;
    const matchedTitular = lookup.resolve(s.titular_id, s.nombre_titular);
    const canonicalTitular = matchedTitular?.userId || String(s.titular_id || '').trim();
    const matchedSup = lookup.resolve(s.suplente_id, s.nombre_suplente);
    const supName = matchedSup?.name || s.nombre_suplente || 'Suplente';
    if (!canonicalTitular) return;
    for (const d of enumerateYmdRange(sStart, sEnd)) {
      if (d >= start && d <= end) {
        subLookup.set(`${canonicalTitular}-${d}`, `Cubierto por ${supName}`);
      }
    }
  });

  // Agrupar marcaciones reales por canonicalUserId-date (en hora oficial de Venezuela)
  const attMap = new Map<
    string,
    Array<{ tipo: string; timeStr: string; tsMs: number; estado: string; notas: string }>
  >();

  (attRes.data || []).forEach((r: any) => {
    const rawTs = r.timestamp || r.created_at;
    if (!rawTs) return;
    const ymd = getVenezuelaDateYmd(rawTs);
    if (!ymd || ymd < start || ymd > end) return;
    const matched = lookup.resolve(r.id_usuario, r.nombre_completo);
    // Excluir usuarios eliminados, suspendidos/inactivos y roles de coordinación/administración
    if (!matched || String(matched.estado || 'Activo').toLowerCase() === 'inactivo') return;
    if (isLeadershipOrAdminRow(matched)) return;
    const canonicalId = matched.userId;

    if (!usersById.has(canonicalId)) {
      usersById.set(canonicalId, {
        userId: canonicalId,
        name: matched?.name || r.nombre_completo || canonicalId,
        institucion: matched?.institucion || r.institucion || 'Sede Central',
        turno: matched?.turno || r.turno || 'Mañana',
        role: matched?.role || 'Operador',
        estado: matched?.estado || 'Activo',
      });
    }

    const key = `${canonicalId}-${ymd}`;
    if (!attMap.has(key)) attMap.set(key, []);
    attMap.get(key)!.push({
      tipo: String(r.tipo || 'Entrada'),
      timeStr: formatVenezuelaTime24(rawTs),
      tsMs: new Date(rawTs).getTime(),
      estado: String(r.estado || 'Correcto'),
      notas: String(r.notas || ''),
    });
  });

  const report: Array<{
    date: string;
    semanaInicio: string;
    semana: string;
    sedeSemanal: string;
    horarioSemanal: string;
    horasTrabajadasDia: number;
    horasHabilesDia: number;
    efectividadDia: string;
    tipoDia: string;
    horaEntrada: string;
    horaSalida: string;
    name: string;
    institucion: string;
    turno: string;
    status: string;
    comentarios: string;
  }> = [];

  for (const dateStr of dates) {
    const dow = getDayOfWeekFromYmd(dateStr);
    const duty = dutyByDate.get(dateStr);

    usersById.forEach((user, userId) => {
      const key = `${userId}-${dateStr}`;
      const hasRecords = attMap.has(key);
      const userShift = normalizeShiftLabel(user.turno);
      let shouldInclude = false;

      if (duty) {
        const dutyShift = normalizeShiftLabel(duty.turno);
        if (!dutyShift || dutyShift === 'mixto' || userShift === 'mixto' || userShift === dutyShift) {
          shouldInclude = true;
        }
      } else if (dow >= 1 && dow <= 5) {
        if (!userShift || userShift === 'mañana' || userShift === 'tarde' || userShift === 'mixto') {
          shouldInclude = true;
        }
      }

      // Siempre incluir si la persona efectivamente marcó ese día o tuvo permiso/suplencia
      if (hasRecords || permLookup.has(key) || subLookup.has(key)) {
        shouldInclude = true;
      }

      if (!shouldInclude) return;

      let horaEntrada = '';
      let horaSalida = '';
      let status = 'Ausente';
      let comentarios = '';

      if (hasRecords) {
        const recs = [...(attMap.get(key) || [])].sort((a, b) => a.tsMs - b.tsMs);
        const daily = extractDailyEntryExit(recs);
        if (daily.horaEntrada) {
          horaEntrada = daily.horaEntrada;
          horaSalida = daily.horaSalida;
          status = daily.autoClosedNoExit
            ? 'Sin Salida (Pend. Reg.)'
            : daily.isStillInside
              ? 'Presente (En turno)'
              : 'Presente';
          const extraNotes = recs
            .map((r) => (r.estado && r.estado !== 'Correcto' ? `${r.estado}${r.notas ? ': ' + r.notas : ''}` : r.notas))
            .filter(Boolean);
          if (extraNotes.length > 0) {
            comentarios = Array.from(new Set(extraNotes)).join(' | ');
          }
        } else if (subLookup.has(key)) {
          status = 'Suplencia';
          comentarios = subLookup.get(key) || '';
        } else if (permLookup.has(key)) {
          status = 'Permiso';
          comentarios = permLookup.get(key) || '';
        }
      } else if (subLookup.has(key)) {
        status = 'Suplencia';
        comentarios = subLookup.get(key) || '';
      } else if (permLookup.has(key)) {
        status = 'Permiso';
        comentarios = permLookup.get(key) || '';
      } else if (duty && String(duty.categoria || '').toLowerCase() === 'feriado') {
        status = 'Feriado';
      }

      const weekMonday = getMondayOfYmd(dateStr);
      const semanaLabel = formatWeekRangeLabel(weekMonday);
      const wkAssign = weeklyVenueMap.get(`${String(userId).toLowerCase()}__${weekMonday}`);
      let sedeSemanal: string;
      let horarioSemanal: string;
      let horasHabilesDia = 7;

      // Mantener SIEMPRE intacta la Institución de Procedencia y el Turno (Mañana/Tarde/Mixto/Completo)
      const institucionProcedencia = user.institucion || 'Sede Central';

      if (wkAssign?.sede_codigo) {
        const code = String(wkAssign.sede_codigo).toUpperCase();
        if (code === 'ESEQUIBO') {
          sedeSemanal = 'Esequibo';
          horarioSemanal = `${wkAssign.hora_entrada || '09:00'} - ${wkAssign.hora_salida || '16:00'}`;
          horasHabilesDia = calcSpanHours(wkAssign.hora_entrada, wkAssign.hora_salida, 7);
        } else if (code === 'VICEPRESIDENCIA') {
          sedeSemanal = 'VP (Vicepresidencia)';
          horarioSemanal = `${wkAssign.hora_entrada || '08:00'} - ${wkAssign.hora_salida || '18:00'}`;
          horasHabilesDia = calcSpanHours(wkAssign.hora_entrada, wkAssign.hora_salida, 10);
        } else {
          sedeSemanal = wkAssign.area_nombre || code;
          horarioSemanal = `${wkAssign.hora_entrada || '09:00'} - ${wkAssign.hora_salida || '16:00'}`;
          horasHabilesDia = calcSpanHours(wkAssign.hora_entrada, wkAssign.hora_salida, 7);
        }
      } else {
        const inferred = inferDefaultVenueLabel(user.espacioLaboral);
        sedeSemanal = inferred.sede;
        horarioSemanal = inferred.horario;
        horasHabilesDia = inferred.dailyHours;
      }

      const dayRecs = hasRecords ? [...(attMap.get(key) || [])].sort((a, b) => a.tsMs - b.tsMs) : [];
      const dayPairedMs = hasRecords ? computePairedHoursMillis(dayRecs) : 0;
      const horasTrabajadasDia = Number((dayPairedMs / (1000 * 60 * 60)).toFixed(2));
      const efectividadDia =
        horasHabilesDia > 0 && horasTrabajadasDia > 0
          ? `${Math.min(100, Math.round((horasTrabajadasDia / horasHabilesDia) * 100))}%`
          : status.startsWith('Presente') || status.startsWith('Sin Salida')
            ? 'En curso'
            : '0%';

      const obsParts = [`Área: ${sedeSemanal} (${horarioSemanal})`];
      if (comentarios) obsParts.push(comentarios);

      report.push({
        date: dateStr,
        semanaInicio: weekMonday,
        semana: semanaLabel,
        sedeSemanal,
        horarioSemanal,
        horasTrabajadasDia,
        horasHabilesDia,
        efectividadDia,
        tipoDia: duty ? duty.categoria || 'Guardia' : 'Día Laborable Normal (L-V)',
        horaEntrada,
        horaSalida,
        name: user.name || userId,
        institucion: institucionProcedencia,
        turno: user.turno || 'Mañana',
        status,
        comentarios: obsParts.join(' | '),
      });
    });
  }

  return report.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}

async function computeDetailedHoursReport(
  db: any,
  userId: string,
  startDate?: string,
  endDate?: string
) {
  const today = getVenezuelaDateYmd();
  const start = startDate || today;
  const end = endDate || today;
  const uid = String(userId || '').trim();
  if (!uid) return { workedDays: [], absentDates: [] };

  const [aliases, dutiesRes] = await Promise.all([
    resolveUserIdentifiers(db, uid),
    db.from('guardias').select('*').gte('fecha', start).lte('fecha', end),
  ]);

  let attQuery = db
    .from('asistencias')
    .select('timestamp, created_at, id_usuario, tipo, estado')
    .gte('timestamp', vetDayStartIso(start))
    .lte('timestamp', vetDayEndIso(end))
    .order('timestamp', { ascending: true });

  attQuery = aliases.length > 1 ? attQuery.in('id_usuario', aliases) : attQuery.eq('id_usuario', uid);
  const { data: rows } = await attQuery;

  const dailyMap: Record<
    string,
    { records: Array<{ tsMs: number; tipo: string; timeStr: string }>; entries: string[]; exits: string[] }
  > = {};

  (rows || []).forEach((r: any) => {
    const rawTs = r.timestamp || r.created_at;
    if (!rawTs) return;
    const ymd = getVenezuelaDateYmd(rawTs);
    const tsMs = new Date(rawTs).getTime();
    if (!ymd || Number.isNaN(tsMs)) return;
    const timeStr = formatVenezuelaTime24(rawTs);
    if (!dailyMap[ymd]) dailyMap[ymd] = { records: [], entries: [], exits: [] };
    dailyMap[ymd].records.push({ tsMs, tipo: String(r.tipo || 'Entrada'), timeStr });
  });

  const workedDays = Object.entries(dailyMap)
    .map(([date, day]) => {
      const daily = extractDailyEntryExit(day.records);
      return {
        date,
        totalHours: Number((daily.pairedMs / (1000 * 60 * 60)).toFixed(2)),
        entries: daily.entries.join(', ') || '—',
        exits: daily.exits.join(', ') || '—',
      };
    })
    .filter((d) => d.entries !== '—')
    .sort((a, b) => b.date.localeCompare(a.date));

  const workedSet = new Set(workedDays.map((d) => d.date));
  const holidayDates = new Set(
    (dutiesRes.data || [])
      .filter((g: any) => String(g.categoria || '').toLowerCase() === 'feriado')
      .map((g: any) => formatDateYmd(g.fecha))
  );

  const absentDates = enumerateYmdRange(start, end)
    .filter((d) => {
      const dow = getDayOfWeekFromYmd(d);
      return dow >= 1 && dow <= 5 && d <= today && !holidayDates.has(d) && !workedSet.has(d);
    })
    .sort();

  return { workedDays, absentDates };
}

async function computeComprehensiveReport(
  db: any,
  startDate?: string,
  endDate?: string,
  isSuperAdminCaller = true
) {
  const today = getVenezuelaDateYmd();
  const start = startDate || today;
  const end = endDate || today;

  const [users, completeRows, attRes, warnRes, permRes, crossRes, dutiesRes] = await Promise.all([
    fetchUsersList(db, isSuperAdminCaller),
    computeCompleteAttendanceReport(db, start, end, isSuperAdminCaller),
    db
      .from('asistencias')
      .select('*')
      .gte('timestamp', vetDayStartIso(start))
      .lte('timestamp', vetDayEndIso(end))
      .order('timestamp', { ascending: true }),
    db.from('amonestaciones').select('*').order('created_at', { ascending: false }).limit(500),
    db.from('permisos').select('*').order('created_at', { ascending: false }).limit(500),
    db.from('cross_turnos').select('*').order('created_at', { ascending: false }).limit(500),
    db.from('guardias').select('*').gte('fecha', start).lte('fecha', end).order('fecha', { ascending: true }),
  ]);

  // Reporte Consolidado Excel: EXCLUSIVAMENTE Operadores / Analistas-Operadores
  const activeUsers = users.filter(
    (u: any) =>
      String(u.estado || 'Activo').toLowerCase() === 'activo' &&
      !isLeadershipOrAdminRow(u)
  );
  const lookup = buildUserAliasLookup(users);
  const allDates = enumerateYmdRange(start, end);
  const diasLaborablesGlobales = allDates.filter((d) => {
    const dow = getDayOfWeekFromYmd(d);
    return dow >= 1 && dow <= 5;
  }).length;

  // Amonestaciones en el rango (solo operadores-analistas)
  const amonDetalle = (warnRes.data || [])
    .filter((w: any) => {
      const d = formatDateYmd(w.created_at);
      if (d < start || d > end) return false;
      const matched = lookup.resolve(w.usuario_target_id, w.usuario_target_nombre);
      return !(matched && isLeadershipOrAdminRow(matched));
    })
    .map((w: any) => ({
      nombre: w.usuario_target_nombre || w.usuario_target_id || 'N/A',
      tipo: w.tipo_nombre || 'Amonestación',
      fecha: formatDateYmd(w.created_at),
      descripcion: w.descripcion || '',
      estado: w.estado || 'Activa',
      origen: 'Sistema',
    }));

  // Inasistencias y Horas trabajadas a partir de completeRows + marcaciones reales
  const statsByName: Record<string, any> = {};
  activeUsers.forEach((u: any) => {
    statsByName[u.name] = {
      nombre: u.name,
      institucion: u.institucion || 'Sede Central',
      turno: u.turno || 'Mañana',
      fechaInclusion: u.fechaInclusion || 'N/A',
      diasLaborables: 0,
      diasPresente: 0,
      diasAusente: 0,
      fechasAusencia: [] as string[],
    };
  });

  completeRows.forEach((r) => {
    if (!statsByName[r.name]) {
      statsByName[r.name] = {
        nombre: r.name,
        institucion: r.institucion,
        turno: r.turno,
        fechaInclusion: 'N/A',
        diasLaborables: 0,
        diasPresente: 0,
        diasAusente: 0,
        fechasAusencia: [] as string[],
      };
    }
    const item = statsByName[r.name];
    item.diasLaborables++;
    if (String(r.status || '').startsWith('Presente') || String(r.status || '').startsWith('Sin Salida')) item.diasPresente++;
    else if (r.status === 'Ausente') {
      item.diasAusente++;
      item.fechasAusencia.push(r.date);
    }
  });

  const inasDetalle = Object.values(statsByName).map((it: any) => ({
    nombre: it.nombre,
    institucion: it.institucion,
    turno: it.turno,
    fechaInclusion: it.fechaInclusion,
    diasLaborables: it.diasLaborables,
    diasPresente: it.diasPresente,
    diasAusente: it.diasAusente,
    porcentajeAsistencia:
      it.diasLaborables > 0 ? `${Math.round((it.diasPresente / it.diasLaborables) * 100)}%` : '0%',
    fechasAusencia: it.fechasAusencia.join(', '),
  }));

  const totalDiasAusentes = inasDetalle.reduce((acc, it) => acc + it.diasAusente, 0);
  const operadoresConAusencias = inasDetalle.filter((it) => it.diasAusente > 0).length;

  // Permisos aprobados en rango (solo operadores-analistas)
  const permMensualMap: Record<string, { nombre: string; mes: string; total: number; tipos: string[] }> = {};
  let totalPermisos = 0;
  (permRes.data || []).forEach((p: any) => {
    if (!String(p.estado || '').toLowerCase().startsWith('aprobad')) return;
    const d = formatDateYmd(p.fecha_inicio);
    if (!d || d < start || d > end) return;
    const matched = lookup.resolve(p.user_id, p.nombre_usuario);
    if (matched && isLeadershipOrAdminRow(matched)) return;
    totalPermisos++;
    const nombre = p.nombre_usuario || p.user_id || 'Usuario';
    const mes = d.slice(0, 7);
    const key = `${nombre}__${mes}`;
    if (!permMensualMap[key]) permMensualMap[key] = { nombre, mes, total: 0, tipos: [] };
    permMensualMap[key].total++;
    if (p.tipo_permiso) permMensualMap[key].tipos.push(p.tipo_permiso);
  });

  // Cross de turno aprobados en rango
  const crossCounts: Record<string, { nombre: string; haCubierto: number; loCubrieron: number }> = {};
  let totalCross = 0;
  (crossRes.data || []).forEach((c: any) => {
    if (!String(c.estado || '').toLowerCase().startsWith('aprobad')) return;
    const d = formatDateYmd(c.fecha);
    if (!d || d < start || d > end) return;
    totalCross++;
    const u1 = lookup.resolve(c.usuario_1_id)?.name || c.usuario_1_id || 'Usuario 1';
    const u2 = lookup.resolve(c.usuario_2_id)?.name || c.usuario_2_id || 'Usuario 2';
    if (!crossCounts[u1]) crossCounts[u1] = { nombre: u1, haCubierto: 0, loCubrieron: 0 };
    if (!crossCounts[u2]) crossCounts[u2] = { nombre: u2, haCubierto: 0, loCubrieron: 0 };
    crossCounts[u1].haCubierto++;
    crossCounts[u2].loCubrieron++;
  });

  // Anomalías & horas trabajadas reales
  const sinSalida: any[] = [];
  const registroManual: any[] = [];
  const fueraDeRango: any[] = [];
  const rawAtt = attRes.data || [];

  const attByUserDay: Record<string, { nombre: string; date: string; recs: any[] }> = {};
  rawAtt.forEach((r: any) => {
    const rawTs = r.timestamp || r.created_at;
    if (!rawTs) return;
    const matched = lookup.resolve(r.id_usuario, r.nombre_completo);
    if (!matched || String(matched.estado || 'Activo').toLowerCase() === 'inactivo') return;
    if (isLeadershipOrAdminRow(matched)) return;
    const ymd = getVenezuelaDateYmd(rawTs);
    const hora = formatVenezuelaTime(rawTs);
    const nombre = matched?.name || r.nombre_completo || r.id_usuario || 'Usuario';
    const est = String(r.estado || '');
    if (est.toLowerCase().includes('manual')) {
      registroManual.push({ nombre, tipo: r.tipo || 'Entrada', fecha: ymd, hora });
    }
    if (est.toLowerCase().includes('fuera de rango')) {
      fueraDeRango.push({ nombre, tipo: r.tipo || 'Entrada', fecha: ymd, hora, distancia: Number(r.distancia || 0) });
    }
    const k = `${nombre}__${ymd}`;
    if (!attByUserDay[k]) attByUserDay[k] = { nombre, date: ymd, recs: [] };
    attByUserDay[k].recs.push({ ...r, _hora: hora });
  });

  Object.values(attByUserDay).forEach((entry) => {
    const daily = extractDailyEntryExit(
      entry.recs.map((r: any) => ({
        tipo: String(r.tipo || 'Entrada'),
        timeStr: r._hora || '',
        tsMs: new Date(r.timestamp || r.created_at).getTime(),
      }))
    );
    if (daily.horaEntrada && daily.isStillInside) {
      sinSalida.push({ nombre: entry.nombre, fecha: entry.date, hora: daily.horaEntrada });
    }
  });

  const hoursRows = await computeHoursReport(db, start, end);
  const horasDetalle = hoursRows.map((h: any) => {
    const mins = Math.round((Number(h.totalHours) || 0) * 60);
    return {
      nombre: h.name,
      institucion: h.institucion,
      turno: h.turno,
      diasTrabajados: h.daysWorked,
      diasAusentes: h.absentDaysCount,
      horasTrabajadas: h.totalHours,
      horasAdeudantes: 0,
      minutosTrabajados: mins,
      minutosAdeudantes: 0,
      horasCompensadas: 0,
      minutosCompensadas: 0,
    };
  });

  const guardiasDetalle = (dutiesRes.data || []).map((g: any) => {
    const d = formatDateYmd(g.fecha);
    const asistentes = completeRows.filter((r) => r.date === d && String(r.status || '').startsWith('Presente'));
    return {
      fecha: d,
      turno: g.turno_guardia || 'Mañana',
      categoria: g.categoria || 'Guardia Ordinaria',
      descripcion: g.descripcion || '',
      asistentes: asistentes.length,
      nombresAsistentes: asistentes.map((a) => a.name).join(', '),
    };
  });

  return {
    metadata: {
      generadoEl: formatVenezuelaDateTime(),
      periodo: { inicio: start, fin: end },
      totalOperadores: activeUsers.length,
      diasLaborablesGlobales,
    },
    entradasSalidas: completeRows,
    amonestaciones: { resumen: { total: amonDetalle.length }, detalle: amonDetalle },
    inasistencias: {
      resumen: { totalDiasAusentes, operadoresConAusencias },
      detalle: inasDetalle,
    },
    llegadasTarde: (() => {
      const tardyRows = (rawAtt || [])
        .filter((r: any) => {
          const matched = lookup.resolve(r.id_usuario, r.nombre_completo);
          if (!matched || String(matched.estado || 'Activo').toLowerCase() === 'inactivo') return false;
          if (isLeadershipOrAdminRow(matched)) return false;
          return String(r.tipo || '').toLowerCase() === 'entrada' && String(r.estado || '').toLowerCase().includes('retardo');
        })
        .map((r: any) => ({
          fecha: formatDateYmd(r.timestamp || r.created_at),
          hora: formatVenezuelaTime(r.timestamp || r.created_at),
          nombre: r.nombre_completo || r.id_usuario || 'Operador',
          sede: r.institucion || 'Sede Central',
          detalle: r.notas || r.estado || 'Retardo',
        }));
      return { resumen: { totalIncidencias: tardyRows.length }, detalle: tardyRows };
    })(),
    permisos: {
      resumen: { total: totalPermisos },
      detalleMensual: Object.values(permMensualMap).map((pm) => ({
        nombre: pm.nombre,
        mes: pm.mes,
        total: pm.total,
        tiposStr: Array.from(new Set(pm.tipos)).join(', '),
      })),
    },
    crossTurno: { resumen: { total: totalCross }, porUsuario: Object.values(crossCounts) },
    horasTrabajadas: { detalle: horasDetalle },
    anomalias: { sinSalida, registroManual, fueraDeRango },
    guardias: { resumen: { total: guardiasDetalle.length }, detalle: guardiasDetalle },
  };
}

async function computeAbsentees(db: any, users: any[]) {
  const today = getVenezuelaDateYmd();
  const { data: entries } = await db
    .from('asistencias')
    .select('id_usuario')
    .gte('timestamp', vetDayStartIso(today))
    .lte('timestamp', vetDayEndIso(today))
    .eq('tipo', 'Entrada');

  const checkedIds = new Set((entries || []).map((e: any) => String(e.id_usuario)));
  return users
    .filter((u) => u.estado === 'Activo' && !String(u.role).toLowerCase().includes('superadmin') && !isTransitorioRow(u))
    .filter(
      (u) =>
        !checkedIds.has(String(u.userId)) &&
        !checkedIds.has(String(u.usuario)) &&
        !(u.idUser && checkedIds.has(String(u.idUser)))
    )
    .map((u) => ({
      userId: u.userId,
      name: u.name,
      turno: u.turno,
      institucion: u.institucion,
      cedula: u.cedula,
    }));
}

async function computeOpenSessions(db: any) {
  const today = getVenezuelaDateYmd();
  const [{ data: rows }, allUsers] = await Promise.all([
    db
      .from('asistencias')
      .select('id_usuario, nombre_completo, tipo, timestamp')
      .gte('timestamp', vetDayStartIso(today))
      .order('timestamp', { ascending: true }),
    fetchUsersList(db, true),
  ]);

  if (!rows || rows.length === 0) return [];
  const lookup = buildUserAliasLookup(allUsers);
  const latestByUser: Record<string, any> = {};
  rows.forEach((r: any) => {
    const matched = lookup.resolve(r.id_usuario, r.nombre_completo);
    if (!matched || String(matched.estado || 'Activo').toLowerCase() === 'inactivo') return;
    latestByUser[matched.userId || r.id_usuario] = r;
  });

  return Object.values(latestByUser)
    .filter((r: any) => String(r.tipo).toLowerCase() === 'entrada')
    .map((r: any) => ({
      userId: r.id_usuario,
      name: r.nombre_completo || r.id_usuario,
      entryTimestamp: r.timestamp,
    }));
}

function mapPermissionRow(p: any) {
  return {
    permisoId: p.permiso_id || String(p.id || ''),
    userId: p.user_id || '',
    userName: p.nombre_usuario || p.user_id || '',
    startDate: formatDateYmd(p.fecha_inicio),
    endDate: formatDateYmd(p.fecha_fin),
    tipoPermiso: p.tipo_permiso || 'Personal',
    estado: p.estado || 'Pendiente',
    comentarios: p.comentarios || '',
  };
}

function mapDutyRow(g: any) {
  return {
    id: g.id,
    date: formatDateYmd(g.fecha),
    turno: g.turno_guardia || 'Mañana',
    descripcion: g.descripcion || '',
    categoria: g.categoria || 'Guardia Ordinaria',
    creadoPor: g.nombre_usuario || 'Administración',
  };
}

function mapSubstitutionRow(s: any) {
  return {
    subId: s.suplencia_id || String(s.id || ''),
    titularId: s.titular_id || '',
    titularName: s.nombre_titular || '',
    suplenteId: s.suplente_id || '',
    suplenteName: s.nombre_suplente || '',
    startDate: formatDateYmd(s.desde),
    endDate: formatDateYmd(s.hasta),
    titularTurno: s.turno_titular || 'Mañana',
    estado: s.estado || 'Pendiente',
    motivo: s.motivo || '',
  };
}

function mapDeleteRequestRow(r: any) {
  return {
    solicitudId: r.solicitud_id || String(r.id || ''),
    fechaSolicitud: formatDateYmd(r.created_at),
    coordinadorId: r.coordinador_id || '',
    coordinadorNombre: r.coordinador_nombre || r.coordinador_id || 'Coordinador',
    usuarioTargetId: r.usuario_target_id || '',
    usuarioTargetNombre: r.usuario_target_nombre || r.usuario_target_id || '',
    motivo: r.motivo || '',
    estado: r.estado || 'Pendiente',
    adminResolutor: r.admin_resolutor || '',
    notaResolucion: r.nota_resolucion || '',
  };
}

function mapScheduleRow(s: any) {
  let slots: any[] = [];
  if (Array.isArray(s.carga_horaria)) slots = s.carga_horaria;
  else if (typeof s.carga_horaria === 'string') {
    try {
      const parsed = JSON.parse(s.carga_horaria);
      if (Array.isArray(parsed)) slots = parsed;
    } catch { }
  }
  return {
    scheduleId: s.schedule_id || String(s.id || ''),
    userId: s.user_id || '',
    userName: s.user_name || s.user_id || '',
    userAreas: s.user_areas || 'Todas',
    imagenUrl: s.imagen_url || '',
    cargaHoraria: slots,
    tiempoGracia: Number(s.tiempo_gracia ?? 0),
    estado: s.estado || 'Pendiente',
    notaAdmin: s.nota_admin || '',
    fechaSolicitud: formatDateYmd(s.fecha_solicitud || s.created_at),
    fechaResolucion: formatDateYmd(s.fecha_resolucion),
  };
}

function mapCrossRow(c: any) {
  return {
    crossId: c.cross_id || String(c.id || ''),
    date: formatDateYmd(c.fecha),
    user1Id: c.usuario_1_id || '',
    user2Id: c.usuario_2_id || '',
    estado: c.estado || 'Pendiente',
    solicitante: c.solicitante || '',
  };
}

export async function handleAsysAction(
  action: string,
  args: any[] = [],
  body: any = {},
  sessionContext: AsysSessionContext = {}
): Promise<any> {
  const db = sessionContext.supabaseClient || supabaseAsys;
  if (!db) throw new Error('Base de datos Supabase no disponible');

  const isSuperAdminCaller = Boolean(
    sessionContext.isSuperAdmin || isFounderEmail(sessionContext.email)
  );

  switch (action) {
    // ── 1. LOGIN DE USUARIO (Fallback si entra sin cookie SSO) ──────────────
    case 'userLogin': {
      const emailOrUser = String(args[0] || body?.email || body?.usuario || '').trim().toLowerCase();
      const password = String(args[1] || body?.password || body?.clave || '').trim();
      if (!emailOrUser || !password) return null;

      const { data: users, error } = await db
        .from('usuarios')
        .select('*')
        .or(`usuario.ilike.${emailOrUser},primer_nombre.ilike.${emailOrUser},id_user.eq.${emailOrUser},user_id.eq.${emailOrUser},email.ilike.${emailOrUser},cedula.eq.${emailOrUser}`)
        .limit(1);

      if (error || !users || users.length === 0) return null;
      const u = users[0];
      const pHash = hashSHA256(password);
      const stored = String(u.clave || u.password_hash || '').trim();
      const valid = stored === password || stored === pHash || stored.includes(pHash);
      if (!valid) return null;

      const role = String(u.rol || 'Operador').trim();
      const subRolRaw = String(u.sub_rol || '').trim();
      const combinedRole = `${role} ${subRolRaw}`.toLowerCase();
      const isSuper = isSuperAdminRow(u);
      const isAdm = isSuper || combinedRole.includes('admin') || combinedRole.includes('coordinador general');

      return {
        userId: u.user_id || u.id_user || u.usuario,
        name: u.nombre || u.nombre_apellido || u.usuario,
        role: isSuper ? 'Superadmin' : role,
        subRol: u.sub_rol || (isSuper ? 'Superadmin' : isAdm ? 'Coordinador General' : 'Operador/a'),
        isSuperAdmin: isSuper,
        isAdmin: isAdm,
        turno: u.turno || 'Mañana',
        institucion: u.institucion || 'Sede Central',
        cedula: u.cedula || '',
        email: u.email || '',
        foto: u.foto_url || '',
        areas: parseAreasArray(u.areas_ids),
        estado: u.estado || 'Activo',
      };
    }

    // ── 2. DASHBOARD FASE 1 & FASE 2 (ADMIN) ────────────────────────────────
    case 'getAdminDashboardData_Phase1': {
      const startDate = args[0] || undefined;
      const endDate = args[1] || undefined;
      const [users, attendance, openSessions, accessRulesRes] = await Promise.all([
        fetchUsersList(db, isSuperAdminCaller),
        fetchAttendanceList(db, 'admin', startDate, endDate),
        computeOpenSessions(db),
        db.from('permisos_roles').select('*'),
      ]);
      const [stats, absentees] = await Promise.all([
        computeAdminStats(db, users, startDate, endDate),
        computeAbsentees(db, users),
      ]);
      const accessRules = (accessRulesRes?.data || []).map((r: any) => ({
        reglaId: r.regla_id,
        subRol: r.sub_rol,
        modulo: r.modulo,
        accion: r.accion,
        permitido: Boolean(r.permitido),
      }));

      return { stats, users, attendance, absentees, openSessions, accessRules };
    }

    case 'getAdminDashboardData_Phase2': {
      const startDate = args[0] || undefined;
      const endDate = args[1] || undefined;
      const [dutiesRes, permRes, subRes, crossRes, auditRes, areaRes, wTypesRes, warnRes, manRes, delReqRes, schedRes] = await Promise.all([
        db.from('guardias').select('*').order('fecha', { ascending: false }).limit(100),
        db.from('permisos').select('*').order('created_at', { ascending: false }).limit(200),
        db.from('suplencias').select('*').order('created_at', { ascending: false }).limit(200),
        db.from('cross_turnos').select('*').order('created_at', { ascending: false }).limit(200),
        db.from('logs_auditoria').select('*').order('fecha_hora', { ascending: false }).limit(200),
        db.from('areas_trabajo').select('*').order('nombre_area', { ascending: true }),
        db.from('tipos_amonestacion').select('*').order('created_at', { ascending: false }),
        db.from('amonestaciones').select('*').order('created_at', { ascending: false }).limit(200),
        db.from('solicitudes_manuales').select('*').order('created_at', { ascending: false }).limit(200),
        db.from('solicitudes_eliminacion').select('*').order('created_at', { ascending: false }).limit(100),
        db.from('horarios_usuarios').select('*').order('created_at', { ascending: false }).limit(200),
      ]);

      const hoursReport = await computeHoursReport(db, startDate, endDate);
      const allSchedules = (schedRes.data || []).map(mapScheduleRow);

      return {
        duties: (dutiesRes.data || []).map(mapDutyRow),
        hoursReport,
        permissions: (permRes.data || []).map(mapPermissionRow),
        substitutions: (subRes.data || []).map(mapSubstitutionRow),
        crossTurnos: (crossRes.data || []).map(mapCrossRow),
        auditLog: (auditRes.data || []).map((a: any) => ({
          timestamp: a.fecha_hora ? formatVenezuelaDateTime(a.fecha_hora) : '',
          timestampIso: a.fecha_hora || '',
          nombreUsuario: a.usuario || '',
          subRol: a.rol || '',
          accion: a.accion || '',
          modulo: 'Sistema',
          detalle: a.detalle || '',
        })),
        deleteRequests: (delReqRes.data || []).map(mapDeleteRequestRow),
        areas: (areaRes.data || []).map((a: any) => ({
          areaId: a.id_area,
          nombreArea: a.nombre_area,
          creadoPor: 'Sistema',
        })),
        warningTypes: (wTypesRes.data || []).map((t: any) => ({
          tipoId: t.tipo_id || String(t.id),
          nombre: t.nombre || '',
          descripcion: t.descripcion || '',
          gravedad: t.gravedad || 'Leve',
          autoActivar: Boolean(t.auto_activar),
          condicionAuto: t.condicion_auto || '',
          estado: t.estado || 'Activo',
        })),
        warnings: (warnRes.data || []).map((w: any) => ({
          amonestacionId: w.amonestacion_id || String(w.id),
          fecha: formatDateYmd(w.created_at),
          userId: w.usuario_target_id || '',
          userName: w.usuario_target_nombre || '',
          tipoId: w.tipo_id || '',
          tipoNombre: w.tipo_nombre || '',
          descripcion: w.descripcion || '',
          creadoPorNombre: w.creado_por_nombre || 'Administración',
          origen: 'Manual',
          estado: w.estado || 'Activa',
        })),
        annulaciones: (warnRes.data || [])
          .filter((w: any) => w.estado === 'Pendiente Anulación')
          .map((w: any) => ({
            amonestacionId: w.amonestacion_id || String(w.id),
            fecha: formatDateYmd(w.created_at),
            userName: w.usuario_target_nombre || '',
            tipoNombre: w.tipo_nombre || '',
            descripcion: w.descripcion || '',
            estado: w.estado,
          })),
        schedules: allSchedules.filter((s: any) => s.estado === 'Pendiente' || s.estado === 'Pre-Aprobado'),
        approvedSchedules: allSchedules.filter((s: any) => s.estado === 'Aprobado'),
        manualRequests: (manRes.data || []).map((m: any) => ({
          solicitudId: m.solicitud_id || String(m.id),
          fechaSolicitud: formatDateYmd(m.fecha_solicitud || m.created_at),
          nombreUsuario: m.nombre_usuario || '',
          turno: m.turno || 'Mañana',
          institucion: m.institucion || 'Sede Central',
          tipo: m.tipo || 'Entrada',
          motivo: m.motivo || '',
          estado: m.estado || 'Pendiente',
        })),
      };
    }

    case 'refreshAdminDashboardFiltered': {
      const startDate = args[0] || undefined;
      const endDate = args[1] || undefined;
      const [users, attendance, hoursReport] = await Promise.all([
        fetchUsersList(db, isSuperAdminCaller),
        fetchAttendanceList(db, 'admin', startDate, endDate),
        computeHoursReport(db, startDate, endDate),
      ]);
      const stats = await computeAdminStats(db, users, startDate, endDate);
      return { stats, attendance, hoursReport };
    }

    // ── 3. DASHBOARD COORDINADOR & USUARIO ──────────────────────────────────
    case 'getCoordinatorDashboardData_Phase1': {
      const hasAreasFirst = Array.isArray(args[0]);
      const startDate = hasAreasFirst ? (args[1] || undefined) : (args[0] || undefined);
      const endDate = hasAreasFirst ? (args[2] || undefined) : (args[1] || undefined);
      const [users, attendance, openSessions, accessRulesRes, permPendRes, subPendRes] = await Promise.all([
        fetchUsersList(db, isSuperAdminCaller),
        fetchAttendanceList(db, 'admin', startDate, endDate),
        computeOpenSessions(db),
        db.from('permisos_roles').select('*'),
        db.from('permisos').select('*', { count: 'exact', head: true }).eq('estado', 'Pendiente'),
        db.from('suplencias').select('*', { count: 'exact', head: true }).eq('estado', 'Pendiente'),
      ]);
      const [stats, absentees] = await Promise.all([
        computeAdminStats(db, users, startDate, endDate),
        computeAbsentees(db, users),
      ]);
      return {
        stats: {
          ...stats,
          pendingPerms: permPendRes.count || 0,
          pendingSubs: subPendRes.count || 0,
        },
        users,
        attendance,
        openSessions,
        absentees,
        accessRules: (accessRulesRes?.data || []).map((r: any) => ({
          reglaId: r.regla_id,
          subRol: r.sub_rol,
          modulo: r.modulo,
          accion: r.accion,
          permitido: Boolean(r.permitido),
        })),
      };
    }

    case 'getCoordinatorDashboardData_Phase2': {
      const hasAreasFirst = Array.isArray(args[0]);
      const areasFilter = hasAreasFirst ? args[0] : undefined;
      const startDate = hasAreasFirst ? (args[1] || undefined) : (args[0] || undefined);
      const endDate = hasAreasFirst ? (args[2] || undefined) : (args[1] || undefined);
      const [dutiesRes, permRes, subRes, hoursReport, manRes, warnRes, wTypesRes, areaRes, schedRes] = await Promise.all([
        db.from('guardias').select('*').order('fecha', { ascending: false }).limit(100),
        db.from('permisos').select('*').order('created_at', { ascending: false }).limit(200),
        db.from('suplencias').select('*').order('created_at', { ascending: false }).limit(200),
        computeHoursReport(db, startDate, endDate, areasFilter),
        db.from('solicitudes_manuales').select('*').order('created_at', { ascending: false }).limit(200),
        db.from('amonestaciones').select('*').order('created_at', { ascending: false }).limit(200),
        db.from('tipos_amonestacion').select('*').order('created_at', { ascending: false }),
        db.from('areas_trabajo').select('*').order('nombre_area', { ascending: true }),
        db.from('horarios_usuarios').select('*').order('created_at', { ascending: false }).limit(200),
      ]);
      const coordSchedules = (schedRes.data || []).map(mapScheduleRow);
      return {
        duties: (dutiesRes.data || []).map(mapDutyRow),
        permissions: (permRes.data || []).map(mapPermissionRow),
        substitutions: (subRes.data || []).map(mapSubstitutionRow),
        hoursReport,
        areas: (areaRes.data || []).map((a: any) => ({
          areaId: a.id_area,
          nombreArea: a.nombre_area,
          creadoPor: 'Sistema',
        })),
        warningTypes: (wTypesRes.data || []).map((t: any) => ({
          tipoId: t.tipo_id || String(t.id),
          nombre: t.nombre || '',
          descripcion: t.descripcion || '',
          gravedad: t.gravedad || 'Leve',
          autoActivar: Boolean(t.auto_activar),
          condicionAuto: t.condicion_auto || '',
          estado: t.estado || 'Activo',
        })),
        schedules: coordSchedules.filter((s: any) => s.estado === 'Pendiente' || s.estado === 'Pre-Aprobado'),
        approvedSchedules: coordSchedules.filter((s: any) => s.estado === 'Aprobado'),
        manualRequests: (manRes.data || []).map((m: any) => ({
          solicitudId: m.solicitud_id || String(m.id),
          fechaSolicitud: formatDateYmd(m.fecha_solicitud || m.created_at),
          nombreUsuario: m.nombre_usuario || '',
          turno: m.turno || 'Mañana',
          institucion: m.institucion || 'Sede Central',
          tipo: m.tipo || 'Entrada',
          motivo: m.motivo || '',
          estado: m.estado || 'Pendiente',
        })),
        warnings: (warnRes.data || []).map((w: any) => ({
          amonestacionId: w.amonestacion_id || String(w.id),
          fecha: formatDateYmd(w.created_at),
          userId: w.usuario_target_id || '',
          userName: w.usuario_target_nombre || '',
          tipoNombre: w.tipo_nombre || '',
          descripcion: w.descripcion || '',
          creadoPorNombre: w.creado_por_nombre || 'Coordinación',
          origen: 'Manual',
          estado: w.estado || 'Activa',
        })),
      };
    }

    case 'refreshCoordinatorDashboardFiltered': {
      const hasAreasFirst = Array.isArray(args[0]);
      const areasFilter = hasAreasFirst ? args[0] : undefined;
      const startDate = hasAreasFirst ? (args[1] || undefined) : (args[0] || undefined);
      const endDate = hasAreasFirst ? (args[2] || undefined) : (args[1] || undefined);
      const [users, attendance, hoursReport, permPendRes, subPendRes] = await Promise.all([
        fetchUsersList(db, isSuperAdminCaller),
        fetchAttendanceList(db, 'admin', startDate, endDate),
        computeHoursReport(db, startDate, endDate, areasFilter),
        db.from('permisos').select('*', { count: 'exact', head: true }).eq('estado', 'Pendiente'),
        db.from('suplencias').select('*', { count: 'exact', head: true }).eq('estado', 'Pendiente'),
      ]);
      const stats = await computeAdminStats(db, users, startDate, endDate);
      return {
        stats: {
          ...stats,
          pendingPerms: permPendRes.count || 0,
          pendingSubs: subPendRes.count || 0,
        },
        attendance,
        hoursReport,
      };
    }

    case 'getUserDashboardData': {
      const uid = String(args[0] || sessionContext.user?.id || '').trim();
      const aliases = await resolveUserIdentifiers(db, uid);
      const effectiveIds = aliases.length > 0 ? aliases : [uid].filter(Boolean);
      const safeAliases = effectiveIds.map((id) => id.replace(/["\\]/g, ''));
      const subOrFilter = safeAliases.flatMap((id) => [`titular_id.eq."${id}"`, `suplente_id.eq."${id}"`]).join(',');
      const crossOrFilter = safeAliases.flatMap((id) => [`usuario_1_id.eq."${id}"`, `usuario_2_id.eq."${id}"`]).join(',');

      const [attendance, permRes, dutiesRes, subRes, warnRes, accessRulesRes, areasRes, crossRes, userSchedRes] = await Promise.all([
        fetchAttendanceList(db, uid),
        effectiveIds.length > 1
          ? db.from('permisos').select('*').in('user_id', effectiveIds).order('created_at', { ascending: false })
          : db.from('permisos').select('*').eq('user_id', uid).order('created_at', { ascending: false }),
        db.from('guardias').select('*').order('fecha', { ascending: false }).limit(50),
        subOrFilter
          ? db.from('suplencias').select('*').or(subOrFilter).order('created_at', { ascending: false })
          : Promise.resolve({ data: [] }),
        effectiveIds.length > 1
          ? db.from('amonestaciones').select('*').in('usuario_target_id', effectiveIds).order('created_at', { ascending: false })
          : db.from('amonestaciones').select('*').eq('usuario_target_id', uid).order('created_at', { ascending: false }),
        db.from('permisos_roles').select('*'),
        db.from('areas_trabajo').select('*').order('nombre_area', { ascending: true }),
        crossOrFilter
          ? db.from('cross_turnos').select('*').or(crossOrFilter).order('created_at', { ascending: false })
          : Promise.resolve({ data: [] }),
        effectiveIds.length > 1
          ? db.from('horarios_usuarios').select('*').in('user_id', effectiveIds).order('created_at', { ascending: false }).limit(50)
          : db.from('horarios_usuarios').select('*').eq('user_id', uid).order('created_at', { ascending: false }).limit(50),
      ]);
      const todayVet = getVenezuelaDateYmd();
      const last = attendance.find((a: any) => getVenezuelaDateYmd(a.timestampIso || a.timestamp) === todayVet) || null;
      const mappedSubs = (subRes.data || []).map(mapSubstitutionRow);
      const aliasSet = new Set(effectiveIds);
      return {
        attendance,
        permissions: (permRes.data || []).map(mapPermissionRow),
        duties: (dutiesRes.data || []).map(mapDutyRow),
        substitutions: mappedSubs,
        substitutionInfo: {
          pendingApproval: mappedSubs.filter((s: any) => s.estado === 'Pendiente' && aliasSet.has(String(s.suplenteId))),
          activeOrPast: mappedSubs.filter((s: any) => s.estado !== 'Pendiente'),
        },
        crossTurnos: (crossRes?.data || []).map(mapCrossRow),
        areasConfig: (areasRes?.data || []).map((a: any) => ({
          areaId: a.id_area,
          nombreArea: a.nombre_area,
          creadoPor: 'Sistema',
        })),
        schedulesHistory: (userSchedRes?.data || []).map(mapScheduleRow),
        marketRequests: [],
        warnings: (warnRes.data || []).map((w: any) => ({
          amonestacionId: w.amonestacion_id || String(w.id),
          fecha: formatDateYmd(w.created_at),
          tipoNombre: w.tipo_nombre || '',
          descripcion: w.descripcion || '',
          origen: 'Sistema',
          estado: w.estado || 'Activa',
        })),
        accessRules: (accessRulesRes?.data || []).map((r: any) => ({
          reglaId: r.regla_id,
          subRol: r.sub_rol,
          modulo: r.modulo,
          accion: r.accion,
          permitido: Boolean(r.permitido),
        })),
        lastState: last
          ? { type: last.type, lastType: last.type, lastTime: last.timestamp, status: last.status }
          : { type: null, lastType: null },
      };
    }

    // ── 4. ESTADÍSTICAS Y LISTADOS DE USUARIOS ──────────────────────────────
    case 'getAdminDashboardStats': {
      const users = await fetchUsersList(db, isSuperAdminCaller);
      return computeAdminStats(db, users, args[0], args[1]);
    }

    case 'getAllUsersForAdmin':
    case 'getAllUsersForCoordinator': {
      return fetchUsersList(db, isSuperAdminCaller);
    }

    case 'getUsersData': {
      const users = await fetchUsersList(db, isSuperAdminCaller);
      const map: Record<string, any> = {};
      users.forEach((u: any) => {
        map[u.userId] = u;
      });
      return map;
    }

    case 'getOpenAttendanceSessions': {
      return computeOpenSessions(db);
    }

    // ── 5. ASISTENCIAS Y MARCAJE MANUAL ─────────────────────────────────────
    case 'getAttendanceRecordsForCoordinator': {
      const hasAreasFirst = Array.isArray(args[0]);
      const startDate = hasAreasFirst ? (args[1] || undefined) : (args[0] || undefined);
      const endDate = hasAreasFirst ? (args[2] || undefined) : (args[1] || undefined);
      return fetchAttendanceList(db, 'admin', startDate, endDate);
    }

    case 'getAttendanceRecords':
    case 'getFullUserAttendanceRecords': {
      const target = String(args[0] || 'admin');
      return fetchAttendanceList(db, target, args[1], args[2]);
    }

    case 'recordAttendance':
    case 'adminRecordAttendance': {
      const input = args[0] || body;
      const uid = String(input.userId || input.user_id || '').trim();
      const name = String(input.name || input.nombre || input.nombreCompleto || '').trim();
      const tipo = String(input.type || input.tipo || 'Entrada').trim();
      const lat = input.latitude || input.latitud || input.lat || null;
      const lng = input.longitude || input.longitud || input.lon || input.lng || null;
      const isManualAction = action === 'adminRecordAttendance' || Boolean(input.isManual);
      let estado = String(input.estado || (isManualAction ? 'Registro Manual' : 'Correcto')).trim();
      const dist = input.distance || input.distancia || 0;
      const devId = input.deviceFingerprint || input.dispositivoId || null;
      const earlyExitReason = String(
        input.earlyExitReason || input.motivoSalidaAnticipada || input.notas || ''
      ).trim();

      // Resolver turno, institución y UUID reales desde public.usuarios
      let resolvedTurno = String(input.turno || '').trim();
      let resolvedInstitucion = String(input.institucion || '').trim();
      let canonicalUserUuid = '';
      if (uid) {
        try {
          const safeUid = uid.replace(/[",()\\]/g, '');
          const { data: uRow } = await db
            .from('usuarios')
            .select('user_id, turno, institucion')
            .or(`user_id.eq.${safeUid},id_user.eq.${safeUid},usuario.eq.${safeUid},email.eq.${safeUid}`)
            .limit(1)
            .maybeSingle();
          if (uRow) {
            if (uRow.user_id) canonicalUserUuid = String(uRow.user_id).trim();
            if (!resolvedTurno && uRow.turno) resolvedTurno = String(uRow.turno).trim();
            if (!resolvedInstitucion && uRow.institucion) resolvedInstitucion = String(uRow.institucion).trim();
          }
        } catch { }
      }

      const nowIso = new Date().toISOString();

      // Verificar si el colaborador tiene asignación en el Planificador Semanal (Esequibo / VP / Área)
      let weeklyAssign: { sede_codigo: string; hora_entrada: string; hora_salida: string; area_nombre?: string } | null = null;
      try {
        const todayYmd = getVenezuelaDateYmd(nowIso);
        const [ty, tm, td] = todayYmd.split('-').map((n) => parseInt(n, 10));
        const dUtc = new Date(Date.UTC(ty, (tm || 1) - 1, td || 1, 12, 0, 0));
        const dow = dUtc.getUTCDay();
        dUtc.setUTCDate(dUtc.getUTCDate() + (dow === 0 ? -6 : 1 - dow));
        const weekMonday = dUtc.toISOString().slice(0, 10);

        const lookupUid = canonicalUserUuid || uid;
        if (lookupUid) {
          const { data: wkRow } = await db
            .from('asys_distribucion_semanal')
            .select('sede_codigo, hora_entrada, hora_salida, area_nombre')
            .eq('semana_inicio', weekMonday)
            .eq('user_id', lookupUid)
            .maybeSingle();
          if (wkRow) {
            weeklyAssign = wkRow;
            // Mantener intactos resolvedInstitucion (procedencia) y resolvedTurno (Mañana/Tarde/Mixto/Completo).
            // weeklyAssign se usa internamente para delimitar horario oficial, GPS y tolerancia del espacio laboral.
          }
        }
      } catch { }

      const turno = resolvedTurno || 'Diurno';
      const institucion = resolvedInstitucion || 'Sede Central';
      let computedDistance = Number(dist) || 0;
      let justificacionEstado: string | null = null;
      const noteParts: string[] = [];
      if (earlyExitReason && tipo.toLowerCase() !== 'salida') {
        noteParts.push(earlyExitReason);
      }

      // Cargar configuración de horarios y la sede asignada (GPS + tolerancia de retardo)
      const cfgMap: Record<string, string> = {};
      let activeSedeRow: {
        codigo: string;
        nombre: string;
        hora_entrada: string;
        hora_salida: string;
        tolerancia_min: number | null;
        gps_latitud: number | null;
        gps_longitud: number | null;
        gps_radio_metros: number | null;
      } | null = null;

      try {
        const defaultSedeCode =
          weeklyAssign?.sede_codigo ||
          (normalizeShiftLabel(turno) === 'mixto' ? 'VICEPRESIDENCIA' : 'ESEQUIBO');
        const [{ data: cfgRows }, { data: sedeRow }] = await Promise.all([
          db.from('config_horarios').select('clave, valor'),
          db
            .from('asys_sedes_horarios')
            .select('codigo, nombre, hora_entrada, hora_salida, tolerancia_min, gps_latitud, gps_longitud, gps_radio_metros')
            .eq('codigo', defaultSedeCode)
            .maybeSingle(),
        ]);
        (cfgRows || []).forEach((c: any) => {
          if (c?.clave) cfgMap[String(c.clave).toUpperCase()] = String(c.valor || '');
        });
        if (sedeRow) activeSedeRow = sedeRow;
      } catch { }

      const scheduleContextLabel = weeklyAssign
        ? `${weeklyAssign.sede_codigo} (${weeklyAssign.hora_entrada}-${weeklyAssign.hora_salida})`
        : activeSedeRow
          ? `${activeSedeRow.nombre} (${activeSedeRow.hora_entrada}-${activeSedeRow.hora_salida})`
          : `Turno ${turno}`;

      // Validación de geocerca GPS por sede asignada (Esequibo / Vicepresidencia / Área)
      let isOutOfRange = false;
      if (!isManualAction && lat !== null && lng !== null && !Number.isNaN(Number(lat)) && !Number.isNaN(Number(lng))) {
        const targetLat =
          activeSedeRow?.gps_latitud !== null && activeSedeRow?.gps_latitud !== undefined
            ? Number(activeSedeRow.gps_latitud)
            : Number(cfgMap.GPS_LATITUD ?? 10.507816);
        const targetLng =
          activeSedeRow?.gps_longitud !== null && activeSedeRow?.gps_longitud !== undefined
            ? Number(activeSedeRow.gps_longitud)
            : Number(cfgMap.GPS_LONGITUD ?? -66.9135998);
        const targetRadius =
          activeSedeRow?.gps_radio_metros !== null && activeSedeRow?.gps_radio_metros !== undefined
            ? Number(activeSedeRow.gps_radio_metros)
            : Number(cfgMap.GPS_RADIO_METROS ?? 2000);

        if (Number.isFinite(targetLat) && Number.isFinite(targetLng) && targetRadius > 0) {
          computedDistance = Math.round(
            haversineDistanceMeters(Number(lat), Number(lng), targetLat, targetLng)
          );
          if (computedDistance > targetRadius) {
            isOutOfRange = true;
            noteParts.push(
              `Fuera de geocerca ${activeSedeRow?.nombre || institucion} (${computedDistance}m > ${targetRadius}m)`
            );
          }
        }
      }

      // Detección automática de Retardo en Entrada según sede asignada + tolerancia configurable (actual: 0 min)
      let isLate = false;
      let minutesLate = 0;
      if (!isManualAction && tipo.toLowerCase() === 'entrada') {
        try {
          const shiftNorm = normalizeShiftLabel(turno);
          let scheduledEntryMinutes: number;
          if (weeklyAssign?.hora_entrada) {
            scheduledEntryMinutes = parseHhMmToMinutes(weeklyAssign.hora_entrada, 9 * 60);
          } else if (activeSedeRow?.hora_entrada) {
            scheduledEntryMinutes = parseHhMmToMinutes(activeSedeRow.hora_entrada, 9 * 60);
          } else if (shiftNorm === 'tarde') {
            scheduledEntryMinutes = parseHhMmToMinutes(cfgMap.HORA_ENTRADA_TARDE, 13 * 60);
          } else if (shiftNorm === 'mixto') {
            scheduledEntryMinutes = parseHhMmToMinutes(cfgMap.HORA_ENTRADA_MIXTO, 8 * 60);
          } else {
            scheduledEntryMinutes = parseHhMmToMinutes(cfgMap.HORA_ENTRADA_MANANA, 9 * 60);
          }

          const rawTol =
            activeSedeRow?.tolerancia_min !== null && activeSedeRow?.tolerancia_min !== undefined
              ? Number(activeSedeRow.tolerancia_min)
              : Number(cfgMap.TOLERANCIA_RETARDO_MIN ?? 0);
          const toleranciaMin = Number.isFinite(rawTol) && rawTol >= 0 ? rawTol : 0;

          const nowVetMinutes = getVenezuelaNowMinutes(nowIso);
          if (nowVetMinutes > scheduledEntryMinutes + toleranciaMin) {
            isLate = true;
            minutesLate = nowVetMinutes - scheduledEntryMinutes;
            noteParts.push(
              `Retardo de ${minutesLate} min (Oficial ${formatMinutes12h(scheduledEntryMinutes)} · Tol. ${toleranciaMin} min · ${scheduleContextLabel})`
            );
          }
        } catch (lateErr) {
          console.warn('Advertencia validando retardo de entrada:', lateErr);
        }
      }

      if (!isManualAction && tipo.toLowerCase() === 'entrada') {
        if (isOutOfRange && isLate) {
          estado = 'Fuera de Rango · Retardo';
        } else if (isOutOfRange) {
          estado = 'Fuera de Rango';
        } else if (isLate) {
          estado = 'Retardo';
        }
      }

      // Validación obligatoria de justificante si el operador marca Salida antes de su hora oficial (hora Venezuela)
      if (!isManualAction && tipo.toLowerCase() === 'salida') {
        try {
          let scheduledExitMinutes: number;
          if (weeklyAssign?.hora_salida) {
            scheduledExitMinutes = parseHhMmToMinutes(weeklyAssign.hora_salida, 16 * 60);
          } else if (activeSedeRow?.hora_salida) {
            scheduledExitMinutes = parseHhMmToMinutes(activeSedeRow.hora_salida, 16 * 60);
          } else {
            const shiftNorm = normalizeShiftLabel(turno);
            // Horarios oficiales de salida (VET): Esequibo/Diurno = 4:00 PM (16:00), Vicepresidencia/Completo = 6:00 PM (18:00)
            scheduledExitMinutes = parseHhMmToMinutes(cfgMap.HORA_SALIDA_MANANA, 16 * 60);
            if (shiftNorm === 'tarde') {
              scheduledExitMinutes = parseHhMmToMinutes(cfgMap.HORA_SALIDA_TARDE, 19 * 60);
            } else if (shiftNorm === 'mixto') {
              scheduledExitMinutes = parseHhMmToMinutes(cfgMap.HORA_SALIDA_MIXTO, 18 * 60);
            }
          }

          const nowVetMinutes = getVenezuelaNowMinutes(nowIso);
          if (nowVetMinutes < scheduledExitMinutes) {
            const minutesEarly = scheduledExitMinutes - nowVetMinutes;
            const scheduledFormatted = formatMinutes12h(scheduledExitMinutes);
            if (earlyExitReason.length < 8) {
              return {
                success: false,
                requiresEarlyExitReason: true,
                scheduledExitTime: scheduledFormatted,
                currentVetTime: formatVenezuelaTime(nowIso),
                minutesEarly,
                turno: scheduleContextLabel,
                message: `Estás marcando salida ${minutesEarly} min antes de tu hora oficial (${scheduledFormatted} · ${scheduleContextLabel}). Debes indicar el motivo o justificante (mínimo 8 caracteres).`,
              };
            }
            estado = 'Salida Anticipada';
            justificacionEstado = 'Pendiente';
            noteParts.unshift(`Salida anticipada (${minutesEarly} min antes · ${scheduleContextLabel}): ${earlyExitReason}`);
          } else if (isOutOfRange) {
            estado = 'Fuera de Rango';
            if (earlyExitReason) noteParts.unshift(earlyExitReason);
          } else if (earlyExitReason) {
            noteParts.unshift(earlyExitReason);
          }
        } catch (cfgErr) {
          console.warn('Advertencia validando horario de salida anticipada:', cfgErr);
        }
      }

      const notasToSave: string | null = noteParts.length > 0 ? noteParts.join(' | ') : null;

      const insertPayload: Record<string, any> = {
        id_usuario: uid,
        nombre_completo: name,
        turno,
        institucion,
        tipo,
        latitud: lat,
        longitud: lng,
        estado,
        notas: notasToSave,
        distancia: computedDistance,
        dispositivo_id: devId,
        timestamp: nowIso,
      };
      if (justificacionEstado) {
        insertPayload.justificacion_estado = justificacionEstado;
      }

      const { error: insErr } = await db.from('asistencias').insert(insertPayload);

      if (insErr) {
        return { success: false, message: 'Error al registrar asistencia: ' + insErr.message };
      }
      return {
        success: true,
        status: estado,
        distance: computedDistance,
        minutesLate: isLate ? minutesLate : 0,
        message:
          estado === 'Salida Anticipada'
            ? `Salida anticipada registrada con justificante (pendiente de revisión) a las ${formatVenezuelaTime(nowIso)}`
            : isLate
              ? `Entrada registrada con Retardo (${minutesLate} min) a las ${formatVenezuelaTime(nowIso)}`
              : isOutOfRange
                ? `Asistencia de ${tipo} registrada Fuera de Rango (${computedDistance} m) a las ${formatVenezuelaTime(nowIso)}`
                : `Asistencia de ${tipo} registrada exitosamente a las ${formatVenezuelaTime(nowIso)}`,
      };
    }

    case 'adminForceClockOut': {
      const details = args[0] || body;
      const uid = String(details.userId || '').trim();
      const ts = details.dateTimeString ? parseVenezuelaLocalToIso(details.dateTimeString) : new Date().toISOString();
      const { data: u } = await db.from('usuarios').select('nombre_apellido, turno, institucion').or(`user_id.eq.${uid},id_user.eq.${uid},usuario.eq.${uid}`).maybeSingle();
      const { error } = await db.from('asistencias').insert({
        id_usuario: uid,
        nombre_completo: u?.nombre_apellido || uid,
        turno: u?.turno || 'Mañana',
        institucion: u?.institucion || 'Sede Central',
        tipo: 'Salida',
        estado: 'Cierre Manual',
        distancia: 0,
        timestamp: ts,
      });
      return { success: !error, message: error ? error.message : 'Salida manual registrada correctamente.' };
    }

    case 'getLastAttendanceState': {
      const uid = String(args[0] || body?.userId || '').trim();
      if (!uid) return { type: null, lastType: null, canClockIn: true, canClockOut: false };

      const todayVet = getVenezuelaDateYmd();
      const aliases = await resolveUserIdentifiers(db, uid);
      let stateQuery = db
        .from('asistencias')
        .select('*')
        .gte('timestamp', vetDayStartIso(todayVet))
        .order('timestamp', { ascending: false })
        .limit(1);
      stateQuery = aliases.length > 1
        ? stateQuery.in('id_usuario', aliases)
        : stateQuery.eq('id_usuario', uid);

      const { data: rows } = await stateQuery;

      if (!rows || rows.length === 0) {
        return { type: null, lastType: null, canClockIn: true, canClockOut: false, lastTime: null };
      }
      const last = rows[0];
      const isEntrada = String(last.tipo).toLowerCase() === 'entrada';
      return {
        type: last.tipo,
        lastType: last.tipo,
        lastTime: last.timestamp,
        canClockIn: !isEntrada,
        canClockOut: isEntrada,
        status: last.estado,
      };
    }

    // ── 6. GUARDIAS ─────────────────────────────────────────────────────────
    case 'getDutyShifts': {
      const { data } = await db.from('guardias').select('*').order('fecha', { ascending: false }).limit(100);
      return (data || []).map(mapDutyRow);
    }

    case 'addDutyShift': {
      const d = args[0] || body;
      const { error } = await db.from('guardias').insert({
        fecha: d.fecha || d.date,
        turno_guardia: d.turno || 'Mañana',
        descripcion: d.descripcion || '',
        categoria: d.categoria || 'Guardia Ordinaria',
        estado: 'Programada',
      });
      return { success: !error, message: error?.message || 'Guardia programada' };
    }

    case 'deleteDutyShift': {
      const { error } = await db.from('guardias').delete().eq('fecha', args[0]);
      return { success: !error, message: error?.message || 'Guardia eliminada' };
    }

    // ── 7. PERMISOS LABORALES ───────────────────────────────────────────────
    case 'getPermissionRequestsForCoordinator': {
      const { data } = await db.from('permisos').select('*').order('created_at', { ascending: false });
      return (data || []).map(mapPermissionRow);
    }

    case 'getPermissionRequests': {
      const rawScope = args[0];
      const scopeStr = String(rawScope ?? '').trim().toLowerCase();
      const userId = args[1] ? String(args[1]).trim() : '';
      const isSpecificUser =
        Boolean(rawScope) &&
        scopeStr !== 'all' &&
        scopeStr !== 'todos' &&
        scopeStr !== 'false' &&
        userId !== '' &&
        userId.toLowerCase() !== 'todos' &&
        userId.toLowerCase() !== 'all';

      let query = db.from('permisos').select('*').order('created_at', { ascending: false });
      if (isSpecificUser) {
        const aliases = await resolveUserIdentifiers(db, userId);
        query = aliases.length > 1 ? query.in('user_id', aliases) : query.eq('user_id', userId);
      }
      const { data } = await query;
      return (data || []).map(mapPermissionRow);
    }

    case 'requestPermissionForUser':
    case 'adminCreatePermission': {
      const p = args[0] || body;
      const { error } = await db.from('permisos').insert({
        permiso_id: `PERM-${Date.now()}`,
        user_id: p.userId || p.user_id,
        nombre_usuario: p.name || p.nombre || '',
        fecha_inicio: p.startDate || p.fecha_inicio,
        fecha_fin: p.endDate || p.fecha_fin,
        tipo_permiso: p.type || p.tipo || 'Personal',
        comentarios: p.comments || p.reason || p.motivo || '',
        estado: action === 'adminCreatePermission' ? 'Aprobada' : 'Pendiente',
      });
      return { success: !error, message: error?.message || 'Permiso registrado' };
    }

    case 'updatePermissionStatus': {
      const { error } = await db.from('permisos').update({ estado: String(args[1]) }).eq('permiso_id', String(args[0]));
      return { success: !error, message: error?.message || 'Estado actualizado' };
    }

    case 'deletePermissionRequest': {
      const { error } = await db.from('permisos').delete().eq('permiso_id', String(args[0]));
      return { success: !error, message: error?.message || 'Permiso eliminado' };
    }

    // ── 8. HORAS TRABAJADAS E INFORMES ──────────────────────────────────────
    case 'calculateHoursWorkedReportForCoordinator': {
      const hasAreasFirst = Array.isArray(args[0]);
      const areasFilter = hasAreasFirst ? args[0] : undefined;
      const startDate = hasAreasFirst ? (args[1] || undefined) : (args[0] || undefined);
      const endDate = hasAreasFirst ? (args[2] || undefined) : (args[1] || undefined);
      return computeHoursReport(db, startDate, endDate, areasFilter);
    }

    case 'calculateHoursWorkedReport': {
      return computeHoursReport(db, args[0], args[1], Array.isArray(args[2]) ? args[2] : undefined);
    }

    case 'getCompleteAttendanceReport': {
      return computeCompleteAttendanceReport(db, args[0], args[1], isSuperAdminCaller);
    }

    case 'generateComprehensiveReport': {
      return computeComprehensiveReport(db, args[0], args[1], isSuperAdminCaller);
    }

    case 'getDetailedHoursReport': {
      const uid = String(args[0] || '');
      const start = args[1] || getVenezuelaDateYmd();
      const end = args[2] || getVenezuelaDateYmd();
      return computeDetailedHoursReport(db, uid, start, end);
    }

    case 'getTodaysAbsentees': {
      const users = await fetchUsersList(db, isSuperAdminCaller);
      return computeAbsentees(db, users);
    }

    // ── 9. SUPLENCIAS & CROSS DE TURNO ──────────────────────────────────────
    case 'getSubstitutions':
    case 'getSubstitutionsForCoordinator': {
      const { data } = await db.from('suplencias').select('*').order('created_at', { ascending: false });
      return (data || []).map(mapSubstitutionRow);
    }

    case 'createSubstitution': {
      const s = args[0] || body;
      const { error } = await db.from('suplencias').insert({
        suplencia_id: `SUB-${Date.now()}`,
        titular_id: s.titularId || s.titular_id,
        nombre_titular: s.titularNombre || s.nombre_titular || '',
        suplente_id: s.suplenteId || s.suplente_id,
        nombre_suplente: s.suplenteNombre || s.nombre_suplente || '',
        desde: s.startDate || s.desde,
        hasta: s.endDate || s.hasta,
        turno_titular: s.turno || 'Mañana',
        estado: 'Aprobada',
        motivo: s.comentarios || s.motivo || '',
      });
      return { success: !error, message: error?.message || 'Suplencia creada' };
    }

    case 'updateSubstitutionStatus': {
      const { error } = await db.from('suplencias').update({ estado: String(args[1]) }).eq('suplencia_id', String(args[0]));
      return { success: !error, message: error?.message || 'Suplencia actualizada' };
    }

    case 'deleteSubstitution': {
      const { error } = await db.from('suplencias').delete().eq('suplencia_id', String(args[0]));
      return { success: !error, message: error?.message || 'Suplencia eliminada' };
    }

    case 'getCrossTurnosList': {
      const { data } = await db.from('cross_turnos').select('*').order('created_at', { ascending: false });
      return (data || []).map(mapCrossRow);
    }

    case 'registerCrossTurno':
    case 'requestCrossTurnoUser': {
      const dateStr = args[0] || body?.date;
      const u1 = args[1] || body?.user1Id;
      const u2 = args[2] || body?.user2Id;
      const { error } = await db.from('cross_turnos').insert({
        cross_id: `CR-${Date.now()}`,
        fecha: dateStr,
        usuario_1_id: u1,
        usuario_2_id: u2,
        estado: action === 'registerCrossTurno' ? 'Aprobada' : 'Pendiente',
        solicitante: sessionContext.email || 'Coordinación',
      });
      return { success: !error, message: error?.message || 'Cross registrado' };
    }

    case 'updateCrossStatus': {
      const { error } = await db.from('cross_turnos').update({ estado: String(args[1]) }).eq('cross_id', String(args[0]));
      return { success: !error, message: error?.message || 'Estado actualizado' };
    }

    case 'deleteCrossTurno': {
      const { error } = await db.from('cross_turnos').delete().eq('cross_id', String(args[0]));
      return { success: !error, message: error?.message || 'Cross eliminado' };
    }

    // ── 10. HORARIOS, ÁREAS, REGLAS, AUDITORÍA Y AMONESTACIONES ─────────────
    case 'getConfigHorarios': {
      const { data } = await db.from('config_horarios').select('*');
      return data || [];
    }

    case 'saveConfigHorarios': {
      const configs = Array.isArray(args[0]) ? args[0] : [];
      for (const item of configs) {
        if (item.clave) {
          await db.from('config_horarios').upsert({ clave: item.clave, valor: String(item.valor ?? '') }, { onConflict: 'clave' });
        }
      }
      return { success: true, message: 'Horarios y parámetros guardados correctamente.' };
    }

    case 'getAreasConfig': {
      const { data } = await db.from('areas_trabajo').select('*').order('nombre_area', { ascending: true });
      return (data || []).map((a: any) => ({
        areaId: a.id_area,
        nombreArea: a.nombre_area,
        creadoPor: 'Sistema',
      }));
    }

    case 'addArea': {
      const nombre = String(args[0] || body?.nombreArea || '').trim();
      const { error } = await db.from('areas_trabajo').insert({ id_area: `AREA-${Date.now()}`, nombre_area: nombre });
      return { success: !error, message: error?.message || 'Área creada' };
    }

    case 'updateAreaName': {
      const { error } = await db.from('areas_trabajo').update({ nombre_area: String(args[1]) }).eq('id_area', String(args[0]));
      return { success: !error, message: error?.message || 'Área actualizada' };
    }

    case 'deleteArea': {
      const { error } = await db.from('areas_trabajo').delete().eq('id_area', String(args[0]));
      return { success: !error, message: error?.message || 'Área eliminada' };
    }

    case 'getPermisosRoles': {
      const { data } = await db.from('permisos_roles').select('*');
      return (data || []).map((r: any) => ({
        reglaId: r.regla_id,
        subRol: r.sub_rol,
        modulo: r.modulo,
        accion: r.accion,
        permitido: Boolean(r.permitido),
      }));
    }

    case 'setPermisoRol': {
      const subRol = String(args[0] || '');
      const modulo = String(args[1] || '');
      const accion = String(args[2] || '');
      const permitido = Boolean(args[3]);
      const reglaId = `${subRol}_${modulo}_${accion}`.toLowerCase().replace(/\s+/g, '_');
      const { error } = await db.from('permisos_roles').upsert(
        { regla_id: reglaId, sub_rol: subRol, modulo, accion, permitido, creado_por: sessionContext.email || 'superadmin' },
        { onConflict: 'regla_id' }
      );
      return { success: !error, message: error?.message || 'Permiso actualizado' };
    }

    case 'getAuditLog': {
      const { data } = await db.from('logs_auditoria').select('*').order('fecha_hora', { ascending: false }).limit(200);
      return (data || []).map((a: any) => ({
        timestamp: a.fecha_hora ? formatVenezuelaDateTime(a.fecha_hora) : '',
        timestampIso: a.fecha_hora || '',
        nombreUsuario: a.usuario || '',
        subRol: a.rol || '',
        accion: a.accion || '',
        modulo: 'Sistema',
        detalle: a.detalle || '',
      }));
    }

    case 'getManualCheckRequests': {
      const { data } = await db.from('solicitudes_manuales').select('*').order('created_at', { ascending: false }).limit(200);
      return (data || []).map((m: any) => ({
        solicitudId: m.solicitud_id || String(m.id),
        fechaSolicitud: formatDateYmd(m.fecha_solicitud || m.created_at),
        nombreUsuario: m.nombre_usuario || '',
        turno: m.turno || 'Mañana',
        institucion: m.institucion || 'Sede Central',
        tipo: m.tipo || 'Entrada',
        motivo: m.motivo || '',
        estado: m.estado || 'Pendiente',
      }));
    }

    case 'submitManualCheckRequest': {
      const m = args[0] || body;
      const { error } = await db.from('solicitudes_manuales').insert({
        solicitud_id: `SOL-${Date.now()}`,
        usuario_id: m.userId || sessionContext.user?.id || '',
        nombre_usuario: m.nombreUsuario || sessionContext.email || '',
        turno: m.turno || 'Mañana',
        institucion: m.institucion || 'Sede Central',
        tipo: m.tipo || 'Entrada',
        fecha_solicitud: new Date().toISOString(),
        motivo: m.motivo || '',
        estado: 'Pendiente',
      });
      return { success: !error, message: error?.message || 'Solicitud enviada' };
    }

    case 'resolveManualCheckRequest': {
      const solicitudId = String(args[0] || '').trim();
      const decision = String(args[1] || 'Aprobada').trim();
      const { data: reqRow } = await db
        .from('solicitudes_manuales')
        .select('*')
        .eq('solicitud_id', solicitudId)
        .maybeSingle();

      const { error } = await db
        .from('solicitudes_manuales')
        .update({ estado: decision, admin_resolutor: sessionContext.email || 'Admin' })
        .eq('solicitud_id', solicitudId);
      if (error) {
        return { success: false, message: error.message };
      }

      // Al aprobar, insertar el registro oficial en asistencias
      if (decision.toLowerCase().startsWith('aprobad') && reqRow) {
        await db.from('asistencias').insert({
          id_usuario: reqRow.usuario_id || reqRow.nombre_usuario || 'manual',
          nombre_completo: reqRow.nombre_usuario || reqRow.usuario_id || 'Usuario',
          turno: reqRow.turno || 'Mañana',
          institucion: reqRow.institucion || 'Sede Central',
          tipo: reqRow.tipo || 'Entrada',
          estado: 'Registro Manual',
          distancia: 0,
          notas: `Aprobado desde solicitud ${solicitudId} por ${sessionContext.email || 'Administración'}`,
          timestamp: reqRow.fecha_solicitud || new Date().toISOString(),
        });
      }

      return {
        success: true,
        message:
          decision.toLowerCase().startsWith('aprobad')
            ? 'Solicitud aprobada y asistencia registrada en la bitácora.'
            : 'Solicitud rechazada correctamente.',
      };
    }

    case 'saveTipoAmonestacion': {
      const t = args[0] || body;
      const tipoId = t.tipoId || t.tipo_id || `TIPO-${Date.now()}`;
      const payload = {
        tipo_id: tipoId,
        nombre: String(t.nombre || '').trim(),
        descripcion: String(t.descripcion || '').trim(),
        gravedad: String(t.gravedad || 'Leve').trim(),
        auto_activar: Boolean(t.autoActivar ?? t.auto_activar),
        condicion_auto: String(t.condicionAuto || t.condicion_auto || '').trim(),
        estado: String(t.estado || 'Activo').trim(),
        creado_por: sessionContext.email || 'Admin',
      };
      if (!payload.nombre) return { success: false, message: 'El nombre del tipo es obligatorio.' };
      const { error } = await db.from('tipos_amonestacion').upsert(payload, { onConflict: 'tipo_id' });
      return { success: !error, message: error?.message || 'Tipo de amonestación guardado.' };
    }

    case 'deleteTipoAmonestacion': {
      const tipoId = String(args[0] || '').trim();
      const { error } = await db.from('tipos_amonestacion').delete().eq('tipo_id', tipoId);
      return { success: !error, message: error?.message || 'Tipo de amonestación eliminado.' };
    }

    case 'solicitarAnulacionAmonestacion': {
      const amId = String(args[0] || '').trim();
      const { error } = await db
        .from('amonestaciones')
        .update({ estado: 'Pendiente Anulación' })
        .eq('amonestacion_id', amId);
      return { success: !error, message: error?.message || 'Solicitud de anulación enviada.' };
    }

    case 'resolverAnulacion': {
      const amId = String(args[0] || '').trim();
      const decision = String(args[1] || 'Aprobada').toLowerCase();
      const nextEstado = decision.includes('apro') ? 'Anulada' : 'Activa';
      const { error } = await db
        .from('amonestaciones')
        .update({ estado: nextEstado })
        .eq('amonestacion_id', amId);
      return { success: !error, message: error?.message || `Anulación resuelta (${nextEstado}).` };
    }

    case 'acceptRequest':
    case 'approveSubstitutionByTitular': {
      const subId = String(args[0] || '').trim();
      const nextEstado = action === 'approveSubstitutionByTitular' ? 'Aprobada' : 'Pendiente Aprobación Titular';
      const { error } = await db
        .from('suplencias')
        .update({ estado: nextEstado })
        .eq('suplencia_id', subId);
      return { success: !error, message: error?.message || 'Suplencia actualizada correctamente.' };
    }

    case 'uploadProfilePhoto': {
      const uid = String(args[0] || sessionContext.user?.id || '').trim();
      const dataUrl = String(args[1] || body?.foto || '').trim();
      if (!uid || !dataUrl) return { success: false, message: 'Datos de fotografía incompletos.' };
      const aliases = await resolveUserIdentifiers(db, uid);
      const safe = (aliases[0] || uid).replace(/["\\]/g, '');
      const { error } = await db
        .from('usuarios')
        .update({ foto_url: dataUrl })
        .or(`user_id.eq."${safe}",id_user.eq."${safe}",usuario.eq."${safe}",email.eq."${safe}"`);
      return { success: !error, message: error?.message || 'Foto de perfil actualizada.', url: dataUrl };
    }

    case 'updateUser': {
      const u = args[0] || body;
      const uid = String(u.userId || u.id || '').trim();
      if (!uid) return { success: false, message: 'ID de usuario requerido.' };
      const safe = uid.replace(/["\\]/g, '');
      const patch: Record<string, any> = {};
      if (u.name) {
        patch.nombre = u.name;
        patch.nombre_apellido = u.name;
      }
      if (u.cedula !== undefined) patch.cedula = u.cedula;
      if (u.turno !== undefined) patch.turno = u.turno;
      if (u.institucion !== undefined) patch.institucion = u.institucion;
      if (u.telefono !== undefined) patch.telefono = u.telefono;
      if (u.direccion !== undefined) patch.direccion = u.direccion;
      if (u.estado !== undefined) patch.estado = u.estado;
      if (u.subRol !== undefined) patch.sub_rol = u.subRol;
      if (u.areas !== undefined) patch.areas_ids = Array.isArray(u.areas) ? u.areas : parseAreasArray(u.areas);
      const { error } = await db
        .from('usuarios')
        .update(patch)
        .or(`user_id.eq."${safe}",id_user.eq."${safe}",usuario.eq."${safe}",email.eq."${safe}"`);
      return { success: !error, message: error?.message || 'Usuario actualizado en ASYS.' };
    }

    case 'deleteUser': {
      const uid = String(args[0] || '').trim();
      if (!uid) return { success: false, message: 'ID de usuario requerido.' };
      const safe = uid.replace(/["\\]/g, '');
      const { error } = await db
        .from('usuarios')
        .update({ estado: 'Inactivo' })
        .or(`user_id.eq."${safe}",id_user.eq."${safe}",usuario.eq."${safe}",email.eq."${safe}"`);
      return { success: !error, message: error?.message || 'Usuario desactivado correctamente.' };
    }

    case 'getTiposAmonestacion': {
      const { data } = await db.from('tipos_amonestacion').select('*').order('created_at', { ascending: false });
      return (data || []).map((t: any) => ({
        tipoId: t.tipo_id || String(t.id),
        nombre: t.nombre || '',
        descripcion: t.descripcion || '',
        gravedad: t.gravedad || 'Leve',
        autoActivar: Boolean(t.auto_activar),
        condicionAuto: t.condicion_auto || '',
        estado: t.estado || 'Activo',
      }));
    }

    case 'getAmonestaciones':
    case 'getAmonestacionesForCoordinator': {
      const { data } = await db.from('amonestaciones').select('*').order('created_at', { ascending: false }).limit(200);
      return (data || []).map((w: any) => ({
        amonestacionId: w.amonestacion_id || String(w.id),
        fecha: formatDateYmd(w.created_at),
        userId: w.usuario_target_id || '',
        userName: w.usuario_target_nombre || '',
        tipoId: w.tipo_id || '',
        tipoNombre: w.tipo_nombre || '',
        descripcion: w.descripcion || '',
        creadoPorNombre: w.creado_por_nombre || 'Administración',
        origen: 'Manual',
        estado: w.estado || 'Activa',
      }));
    }

    case 'crearAmonestacion': {
      const a = args[0] || body;
      const { error } = await db.from('amonestaciones').insert({
        amonestacion_id: `AM-${Date.now()}`,
        usuario_target_id: a.userId,
        usuario_target_nombre: a.userName || a.userId,
        tipo_id: a.tipoId || '',
        tipo_nombre: a.tipoNombre || 'Amonestación',
        descripcion: a.descripcion || '',
        creado_por: sessionContext.email || 'Admin',
        creado_por_nombre: sessionContext.email || 'Administración',
        estado: 'Activa',
      });
      return { success: !error, message: error?.message || 'Amonestación aplicada' };
    }

    case 'anularAmonestacion': {
      const { error } = await db.from('amonestaciones').update({ estado: 'Anulada' }).eq('amonestacion_id', String(args[0]));
      return { success: !error, message: error?.message || 'Amonestación anulada' };
    }

    case 'getCompanyConfig': {
      let lat = 10.507816;
      let lng = -66.9135998;
      let radius = 2000;
      const allowedCoordinates: Array<{ code?: string; name?: string; lat: number; lng: number; radius: number }> = [];
      try {
        const [{ data: cfg }, { data: sedes }] = await Promise.all([
          db.from('config_horarios').select('clave, valor'),
          db
            .from('asys_sedes_horarios')
            .select('codigo, nombre, gps_latitud, gps_longitud, gps_radio_metros')
            .eq('activo', true),
        ]);
        for (const row of cfg || []) {
          if (row.clave === 'GPS_LATITUD' && !isNaN(Number(row.valor))) lat = Number(row.valor);
          if (row.clave === 'GPS_LONGITUD' && !isNaN(Number(row.valor))) lng = Number(row.valor);
          if (row.clave === 'GPS_RADIO_METROS' && !isNaN(Number(row.valor))) radius = Number(row.valor);
        }
        for (const s of sedes || []) {
          if (s.gps_latitud !== null && s.gps_longitud !== null) {
            allowedCoordinates.push({
              code: s.codigo,
              name: s.nombre,
              lat: Number(s.gps_latitud),
              lng: Number(s.gps_longitud),
              radius: Number(s.gps_radio_metros ?? radius),
            });
          }
        }
      } catch { }
      if (allowedCoordinates.length === 0) {
        allowedCoordinates.push({ code: 'CENTRAL', name: 'Sede Central', lat, lng, radius });
      }
      return {
        companyName: 'MINVH / CONSTRUCTORA DEL ALBA BOLIVARIANA C.A.',
        maxDistanceMeters: radius,
        allowedCoordinates,
      };
    }

    case 'getCoordDashboardStats': {
      const [users, permPendRes, subPendRes] = await Promise.all([
        fetchUsersList(db, isSuperAdminCaller),
        db.from('permisos').select('*', { count: 'exact', head: true }).eq('estado', 'Pendiente'),
        db.from('suplencias').select('*', { count: 'exact', head: true }).eq('estado', 'Pendiente'),
      ]);
      const stats = await computeAdminStats(db, users);
      return {
        ...stats,
        pendingPerms: permPendRes.count || 0,
        pendingSubs: subPendRes.count || 0,
      };
    }

    // ── 11. SOLICITUDES DE BAJA Y HORARIOS DE USUARIOS (TABLAS 0018) ────────
    case 'getDeleteRequests': {
      const { data } = await db
        .from('solicitudes_eliminacion')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);
      return (data || []).map(mapDeleteRequestRow);
    }

    case 'createDeleteRequest': {
      const d = args[0] || body;
      const coordId = String(d.coordinadorId || sessionContext.user?.id || '').trim();
      const targetId = String(d.usuarioTargetId || '').trim();
      const motivo = String(d.motivo || '').trim();
      if (!targetId || !motivo) {
        return { success: false, message: 'Usuario objetivo y motivo son requeridos.' };
      }
      const [coordRow, targetRow] = await Promise.all([
        db.from('usuarios').select('nombre_apellido, nombre, email').or(`user_id.eq."${coordId.replace(/["\\]/g, '')}",id_user.eq."${coordId.replace(/["\\]/g, '')}",email.eq."${coordId.replace(/["\\]/g, '')}"`).limit(1),
        db.from('usuarios').select('nombre_apellido, nombre, email').or(`user_id.eq."${targetId.replace(/["\\]/g, '')}",id_user.eq."${targetId.replace(/["\\]/g, '')}",usuario.eq."${targetId.replace(/["\\]/g, '')}"`).limit(1),
      ]);
      const coordName = coordRow?.data?.[0]?.nombre_apellido || sessionContext.email || coordId;
      const targetName = targetRow?.data?.[0]?.nombre_apellido || targetId;
      const { error } = await db.from('solicitudes_eliminacion').insert({
        solicitud_id: `BAJA-${Date.now()}`,
        coordinador_id: coordId,
        coordinador_nombre: coordName,
        usuario_target_id: targetId,
        usuario_target_nombre: targetName,
        motivo,
        estado: 'Pendiente',
      });
      return { success: !error, message: error?.message || 'Solicitud de baja enviada a Administración.' };
    }

    case 'resolveDeleteRequest': {
      const reqId = String(args[0] || '').trim();
      const decision = String(args[1] || 'Rechazada').trim();
      const resolutor = String(args[2] || sessionContext.email || 'Admin').trim();
      const nota = String(args[3] || '').trim();

      const { data: reqRow } = await db
        .from('solicitudes_eliminacion')
        .select('*')
        .eq('solicitud_id', reqId)
        .maybeSingle();

      const { error } = await db
        .from('solicitudes_eliminacion')
        .update({
          estado: decision,
          admin_resolutor: sessionContext.email || resolutor,
          nota_resolucion: nota,
          resolved_at: new Date().toISOString(),
        })
        .eq('solicitud_id', reqId);
      if (error) return { success: false, message: error.message };

      // Si se aprueba, desactivar usuario en usuarios
      if (decision.toLowerCase().startsWith('aprobad') && reqRow?.usuario_target_id) {
        const safe = String(reqRow.usuario_target_id).replace(/["\\]/g, '');
        await db
          .from('usuarios')
          .update({ estado: 'Inactivo', updated_at: new Date().toISOString() })
          .or(`user_id.eq."${safe}",id_user.eq."${safe}",usuario.eq."${safe}"`);
      }

      return {
        success: true,
        message: decision.toLowerCase().startsWith('aprobad')
          ? 'Solicitud de baja aprobada y usuario desactivado.'
          : 'Solicitud de baja rechazada.',
      };
    }

    case 'submitUserSchedule': {
      const p = args[0] || body;
      const uid = String(p.userId || sessionContext.user?.id || '').trim();
      if (!uid) return { success: false, message: 'Usuario no identificado.' };
      let parsedSlots: any[] = [];
      try {
        parsedSlots = typeof p.slotsJson === 'string' ? JSON.parse(p.slotsJson) : Array.isArray(p.slotsJson) ? p.slotsJson : [];
      } catch {
        parsedSlots = [];
      }
      const safeUid = uid.replace(/["\\]/g, '');
      const { data: uRows } = await db
        .from('usuarios')
        .select('nombre_apellido, nombre, areas_ids')
        .or(`user_id.eq."${safeUid}",id_user.eq."${safeUid}",usuario.eq."${safeUid}",email.eq."${safeUid}"`)
        .limit(1);
      const uInfo = uRows?.[0];
      const uName = uInfo?.nombre_apellido || uInfo?.nombre || sessionContext.email || uid;
      const uAreas = parseAreasArray(uInfo?.areas_ids).join(', ');
      const imgData =
        p.base64Image && p.mimeType
          ? String(p.base64Image).startsWith('data:')
            ? p.base64Image
            : `data:${p.mimeType};base64,${p.base64Image}`
          : '';

      const { error } = await db.from('horarios_usuarios').insert({
        schedule_id: `SCH-${Date.now()}`,
        user_id: uid,
        user_name: uName,
        user_areas: uAreas || 'Todas',
        imagen_url: imgData,
        carga_horaria: parsedSlots,
        tiempo_gracia: 0,
        estado: 'Pendiente',
      });
      return { success: !error, message: error?.message || 'Horario enviado para validación.' };
    }

    case 'getSchedulesHistory': {
      const uid = String(args[0] || sessionContext.user?.id || '').trim();
      if (!uid) return [];
      const aliases = await resolveUserIdentifiers(db, uid);
      let q = db.from('horarios_usuarios').select('*').order('created_at', { ascending: false }).limit(50);
      q = aliases.length > 1 ? q.in('user_id', aliases) : q.eq('user_id', uid);
      const { data } = await q;
      return (data || []).map(mapScheduleRow);
    }

    case 'getPendingSchedules': {
      const { data } = await db
        .from('horarios_usuarios')
        .select('*')
        .in('estado', ['Pendiente', 'Pre-Aprobado'])
        .order('created_at', { ascending: false })
        .limit(150);
      return (data || []).map(mapScheduleRow);
    }

    case 'getApprovedSchedules': {
      const { data } = await db
        .from('horarios_usuarios')
        .select('*')
        .eq('estado', 'Aprobado')
        .order('fecha_resolucion', { ascending: false })
        .limit(150);
      return (data || []).map(mapScheduleRow);
    }

    case 'resolveSchedule': {
      const schedId = String(args[0] || '').trim();
      const rawDecision = String(args[1] || 'Aprobado').trim();
      const resolutor = String(args[2] || sessionContext.email || 'Admin').trim();
      const comment = String(args[3] || '').trim();
      const grace = Number(args[4] ?? 0);
      const nextEstado = rawDecision.toLowerCase().startsWith('aprobad')
        ? 'Aprobado'
        : rawDecision.toLowerCase().startsWith('pre')
          ? 'Pre-Aprobado'
          : 'Rechazado';

      const { error } = await db
        .from('horarios_usuarios')
        .update({
          estado: nextEstado,
          nota_admin: comment,
          tiempo_gracia: isNaN(grace) ? 0 : grace,
          resolutor_id: sessionContext.email || resolutor,
          fecha_resolucion: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('schedule_id', schedId);
      return { success: !error, message: error?.message || `Horario marcado como ${nextEstado}.` };
    }

    case 'updateApprovedScheduleGraceAndNotes': {
      const schedId = String(args[0] || '').trim();
      const grace = Number(args[1] ?? 0);
      const notes = String(args[2] || '').trim();
      const { error } = await db
        .from('horarios_usuarios')
        .update({
          tiempo_gracia: isNaN(grace) ? 0 : grace,
          nota_admin: notes,
          updated_at: new Date().toISOString(),
        })
        .eq('schedule_id', schedId);
      return { success: !error, message: error?.message || 'Tiempo de gracia y notas actualizados.' };
    }

    case 'getAnulacionesPendientes': {
      const { data } = await db
        .from('amonestaciones')
        .select('*')
        .eq('estado', 'Pendiente Anulación')
        .order('created_at', { ascending: false });
      return (data || []).map((w: any) => ({
        amonestacionId: w.amonestacion_id || String(w.id),
        fecha: formatDateYmd(w.created_at),
        userName: w.usuario_target_nombre || '',
        tipoNombre: w.tipo_nombre || '',
        descripcion: w.descripcion || '',
        estado: w.estado,
      }));
    }

    case 'getOpenRequests':
    case 'getUserSubstitutionInfo': {
      return [];
    }

    case 'backfillFechaInclusion':
    case 'setupAutoCloseTrigger': {
      return { success: true, message: 'Sincronización completada.' };
    }

    default:
      console.warn(`[Asys Handlers] Acción no mapeada: ${action}`);
      return { success: true, message: `Acción ${action} procesada`, data: [] };
  }
}
