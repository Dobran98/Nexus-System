import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@intranet/auth/server';
import { getServiceSupabase, getUserRbacContext } from '@/lib/rbac';

export const dynamic = 'force-dynamic';

const VET_TZ = 'America/Caracas';

function getTodayVetYmd(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: VET_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function normalizeToMondayYmd(rawYmd?: string | null): string {
  const base = rawYmd && /^\d{4}-\d{2}-\d{2}$/.test(rawYmd.trim()) ? rawYmd.trim() : getTodayVetYmd();
  const [y, m, d] = base.split('-').map((n) => parseInt(n, 10));
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0));
  const dow = dt.getUTCDay(); // 0=Sun..6=Sat
  const diff = dow === 0 ? -6 : 1 - dow;
  dt.setUTCDate(dt.getUTCDate() + diff);
  return dt.toISOString().slice(0, 10);
}

function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map((n) => parseInt(n, 10));
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function format12hFromHhMm(hhmm: string): string {
  const [hStr, mStr] = String(hhmm || '09:00').split(':');
  const h24 = parseInt(hStr, 10) || 0;
  const mm = parseInt(mStr, 10) || 0;
  const suffix = h24 >= 12 ? 'p. m.' : 'a. m.';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${String(mm).padStart(2, '0')} ${suffix}`;
}

function formatShortDateEs(ymd: string): string {
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
}

function formatVetDateYmd(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: VET_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

function formatVetTime24(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: VET_TZ,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(d);
}

function formatVetDateTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('es-VE', {
    timeZone: VET_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function isLeadershipOrHidden(u: any): boolean {
  const combined = `${u.rol || ''} ${u.sub_rol || ''} ${u.email || ''}`.toLowerCase();
  return (
    combined.includes('superadmin') ||
    combined.includes('fundador') ||
    combined.includes('transitorio') ||
    combined.includes('visitante') ||
    combined.includes('transeunte') ||
    combined.includes('brando') ||
    combined.includes('bralez') ||
    combined.includes('dobran')
  );
}

async function authorizeWeeklySchedule() {
  const supabase = createSupabaseServerClient();
  const { data: authData, error } = await supabase.auth.getUser();
  if (error || !authData?.user) {
    return { ok: false as const, status: 401, error: 'No autenticado' };
  }
  const rbac = await getUserRbacContext(supabase, authData.user);
  // Exclusivo para roles superiores a Analista (Supervisor, Coordinador, Coord. General, Admin, Superadmin, Fundador Dev)
  if (!rbac.isSupervisorOrAbove) {
    return {
      ok: false as const,
      status: 403,
      error: 'Acceso restringido: requiere rol superior a Analista (Supervisor, Coordinador o Administrador).',
    };
  }
  return {
    ok: true as const,
    user: authData.user,
    rbac,
    db: getServiceSupabase(supabase),
  };
}

export async function GET(req: NextRequest) {
  try {
    const auth = await authorizeWeeklySchedule();
    if (!auth.ok) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { searchParams } = new URL(req.url);
    const weekMonday = normalizeToMondayYmd(searchParams.get('week'));
    const prevMonday = addDaysYmd(weekMonday, -7);
    const weekFriday = addDaysYmd(weekMonday, 4);
    const currentMonday = normalizeToMondayYmd(getTodayVetYmd());

    const db = auth.db;
    const since30d = `${addDaysYmd(getTodayVetYmd(), -30)}T00:00:00-04:00`;
    const [sedesRes, areasRes, usersRes, profilesRes, distRes, prevDistRes, justRes, ackRes] = await Promise.all([
      (db.from('asys_sedes_horarios') as any).select('*').eq('activo', true).order('tipo', { ascending: false }).order('codigo', { ascending: true }),
      (db.from('areas_trabajo') as any).select('id_area, nombre_area').order('id_area', { ascending: true }),
      (db.from('usuarios') as any)
        .select('user_id, id_user, usuario, email, nombre_apellido, rol, sub_rol, turno, institucion, espacio_laboral, estado, areas_ids')
        .order('nombre_apellido', { ascending: true }),
      (db.from('profiles') as any).select('id, is_active'),
      (db.from('asys_distribucion_semanal') as any).select('*').eq('semana_inicio', weekMonday),
      (db.from('asys_distribucion_semanal') as any).select('user_id, sede_codigo, hora_entrada, hora_salida, area_nombre').eq('semana_inicio', prevMonday),
      (db.from('asistencias') as any)
        .select('id, timestamp, id_usuario, nombre_completo, institucion, turno, tipo, estado, notas, distancia, justificacion_estado, justificacion_revisada_por, justificacion_revisada_at, justificacion_observacion')
        .gte('timestamp', since30d)
        .or('estado.eq.Salida Anticipada,tipo.eq.Cierre Automático,estado.ilike.%Sin Salida%')
        .order('timestamp', { ascending: false })
        .limit(200),
      (db.from('nexus_notificaciones') as any)
        .select('user_id, estado, completada_en, created_at, metadata')
        .eq('modulo', 'asys')
        .eq('tipo', 'horario')
        .order('created_at', { ascending: false })
        .limit(400),
    ]);

    const ackByUid = new Map<string, { status: 'confirmado' | 'pendiente'; at: string }>();
    (ackRes?.data || []).forEach((n: any) => {
      if (!n?.user_id || n?.metadata?.semana_inicio !== weekMonday) return;
      const uidKey = String(n.user_id).toLowerCase();
      if (ackByUid.has(uidKey)) return; // más reciente primero
      const isDone = String(n.estado || '').toLowerCase() === 'completada';
      ackByUid.set(uidKey, {
        status: isDone ? 'confirmado' : 'pendiente',
        at: formatVetDateTime(isDone ? (n.completada_en || n.created_at) : n.created_at),
      });
    });

    const inactiveIds = new Set<string>();
    (profilesRes.data || []).forEach((p: any) => {
      if (p?.id && p.is_active === false) inactiveIds.add(String(p.id).toLowerCase());
    });

    const sedes = Array.isArray(sedesRes.data) ? sedesRes.data : [];
    const areas = Array.isArray(areasRes.data) ? areasRes.data : [];
    const currentAssignments = new Map<string, any>();
    (distRes.data || []).forEach((d: any) => {
      if (d?.user_id) currentAssignments.set(String(d.user_id).toLowerCase(), d);
    });
    const prevAssignments = new Map<string, any>();
    (prevDistRes.data || []).forEach((d: any) => {
      if (d?.user_id) prevAssignments.set(String(d.user_id).toLowerCase(), d);
    });

    const staff = (usersRes.data || [])
      .filter((u: any) => {
        if (!u?.user_id) return false;
        if (String(u.estado || 'Activo').toLowerCase() === 'inactivo') return false;
        if (inactiveIds.has(String(u.user_id).toLowerCase())) return false;
        if (isLeadershipOrHidden(u)) return false;
        return true;
      })
      .map((u: any) => {
        const uidKey = String(u.user_id).toLowerCase();
        const assigned = currentAssignments.get(uidKey) || null;
        const prev = prevAssignments.get(uidKey) || null;
        const ack = ackByUid.get(uidKey) || null;
        return {
          userId: String(u.user_id),
          usuario: u.usuario || '',
          nombre: u.nombre_apellido || u.usuario || 'Colaborador',
          rol: u.rol || 'Operador',
          subRol: u.sub_rol || 'Operador/a',
          turnoBase: u.turno || 'Mañana',
          institucionBase: u.institucion || 'Sede Central',
          ackStatus: ack ? ack.status : 'no_enviado',
          ackAt: ack ? ack.at : '',
          assignment: assigned
            ? {
                sede_codigo: assigned.sede_codigo,
                area_nombre: assigned.area_nombre || '',
                hora_entrada: assigned.hora_entrada,
                hora_salida: assigned.hora_salida,
                modo_asignacion: assigned.modo_asignacion || 'manual',
                notas: assigned.notas || '',
              }
            : null,
          prevWeek: prev
            ? {
                sede_codigo: prev.sede_codigo,
                hora_entrada: prev.hora_entrada,
                hora_salida: prev.hora_salida,
                area_nombre: prev.area_nombre || '',
              }
            : null,
        };
      });

    const justifications = (justRes?.data || []).map((r: any) => ({
      id: r.id,
      timestamp: r.timestamp,
      fecha: formatVetDateYmd(r.timestamp),
      hora: formatVetTime24(r.timestamp),
      fechaVet: formatVetDateTime(r.timestamp),
      userId: r.id_usuario || '',
      nombre: r.nombre_completo || r.id_usuario || 'Operador',
      institucion: r.institucion || 'Sede Central',
      turno: r.turno || 'Diurno',
      tipo: r.tipo || 'Salida',
      estado: r.estado || '',
      notas: r.notas || '',
      justificacion_estado:
        r.justificacion_estado || (r.estado === 'Salida Anticipada' ? 'Pendiente' : 'Sin Salida'),
      justificacion_revisada_por: r.justificacion_revisada_por || '',
      justificacion_revisada_at: formatVetDateTime(r.justificacion_revisada_at),
      justificacion_observacion: r.justificacion_observacion || '',
    }));

    const pendingJustificationsCount = justifications.filter(
      (j: any) => j.estado === 'Salida Anticipada' && j.justificacion_estado === 'Pendiente'
    ).length;

    return NextResponse.json({
      success: true,
      weekMonday,
      weekFriday,
      prevMonday,
      currentMonday,
      isCurrentWeek: weekMonday === currentMonday,
      sedes,
      areas,
      staff,
      justifications,
      pendingJustificationsCount,
    });
  } catch (err: any) {
    console.error('GET /api/asys/weekly-schedule error:', err);
    return NextResponse.json({ success: false, error: err?.message || 'Error cargando planificación semanal' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await authorizeWeeklySchedule();
    if (!auth.ok) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const body = await req.json().catch(() => ({}));
    const action = String(body.action || 'save_distribution');
    const actor = auth.user.email || 'Coordinación';
    const db = auth.db;

    if (action === 'save_sede_horario') {
      const rawCode = String(body.codigo || '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_]+/g, '_')
        .replace(/^_+|_+$/g, '');
      const nombre = String(body.nombre || '').trim();
      const tipo = body.tipo === 'area' ? 'area' : 'sede';
      const horaEntrada = String(body.hora_entrada || '09:00').trim().slice(0, 5);
      const horaSalida = String(body.hora_salida || '16:00').trim().slice(0, 5);
      const rawTol = body.tolerancia_min;
      const tolerancia =
        rawTol !== undefined && rawTol !== null && rawTol !== '' && Number.isFinite(Number(rawTol))
          ? Math.max(0, Math.min(180, Math.round(Number(rawTol))))
          : 0;
      const color = String(body.color || (tipo === 'area' ? '#10b981' : '#0ea5e9')).trim();
      const gpsLat =
        body.gps_latitud !== undefined && body.gps_latitud !== null && body.gps_latitud !== '' && Number.isFinite(Number(body.gps_latitud))
          ? Number(body.gps_latitud)
          : 10.507816;
      const gpsLng =
        body.gps_longitud !== undefined && body.gps_longitud !== null && body.gps_longitud !== '' && Number.isFinite(Number(body.gps_longitud))
          ? Number(body.gps_longitud)
          : -66.9135998;
      const gpsRadio =
        body.gps_radio_metros !== undefined && body.gps_radio_metros !== null && body.gps_radio_metros !== '' && Number.isFinite(Number(body.gps_radio_metros))
          ? Math.max(30, Math.min(20000, Math.round(Number(body.gps_radio_metros))))
          : 2000;

      if (!rawCode || !nombre) {
        return NextResponse.json({ success: false, error: 'Código y nombre de sede/área requeridos.' }, { status: 400 });
      }

      const { error } = await (db.from('asys_sedes_horarios') as any).upsert(
        {
          codigo: rawCode,
          nombre,
          tipo,
          hora_entrada: horaEntrada,
          hora_salida: horaSalida,
          tolerancia_min: tolerancia,
          gps_latitud: gpsLat,
          gps_longitud: gpsLng,
          gps_radio_metros: gpsRadio,
          color,
          activo: true,
          updated_by: actor,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'codigo' }
      );
      if (error) throw error;

      // Sincronizar claves base de config_horarios si se editaron ESEQUIBO o VICEPRESIDENCIA
      const nowIso = new Date().toISOString();
      if (rawCode === 'ESEQUIBO') {
        await (db.from('config_horarios') as any).upsert(
          [
            { clave: 'HORA_ENTRADA_MANANA', valor: `${horaEntrada}:00`, ultima_actualizacion: nowIso },
            { clave: 'HORA_SALIDA_MANANA', valor: `${horaSalida}:00`, ultima_actualizacion: nowIso },
            { clave: 'TOLERANCIA_RETARDO_MIN', valor: String(tolerancia), ultima_actualizacion: nowIso },
            { clave: 'GPS_LATITUD', valor: String(gpsLat), ultima_actualizacion: nowIso },
            { clave: 'GPS_LONGITUD', valor: String(gpsLng), ultima_actualizacion: nowIso },
            { clave: 'GPS_RADIO_METROS', valor: String(gpsRadio), ultima_actualizacion: nowIso },
          ],
          { onConflict: 'clave' }
        );
      } else if (rawCode === 'VICEPRESIDENCIA') {
        await (db.from('config_horarios') as any).upsert(
          [
            { clave: 'HORA_ENTRADA_MIXTO', valor: `${horaEntrada}:00`, ultima_actualizacion: nowIso },
            { clave: 'HORA_SALIDA_MIXTO', valor: `${horaSalida}:00`, ultima_actualizacion: nowIso },
          ],
          { onConflict: 'clave' }
        );
      }

      return NextResponse.json({
        success: true,
        message: `Configuración de "${nombre}" (${horaEntrada}–${horaSalida} · Tol. ${tolerancia} min · GPS ${gpsLat.toFixed(5)}, ${gpsLng.toFixed(5)} · ${gpsRadio}m) guardada.`,
      });
    }

    if (action === 'delete_sede_horario') {
      const codigo = String(body.codigo || '').trim().toUpperCase();
      if (!codigo || codigo === 'ESEQUIBO' || codigo === 'VICEPRESIDENCIA') {
        return NextResponse.json(
          { success: false, error: 'Las sedes oficiales Esequibo y Vicepresidencia no pueden eliminarse (solo editarse).' },
          { status: 400 }
        );
      }
      const { error } = await (db.from('asys_sedes_horarios') as any).update({ activo: false }).eq('codigo', codigo);
      if (error) throw error;
      return NextResponse.json({ success: true, message: `Horario de área "${codigo}" desactivado.` });
    }

    if (action === 'regularize_no_exit') {
      const attendanceId = Number(body.attendanceId);
      const exitTime = String(body.exitTime || '16:00').trim().slice(0, 5);
      const observacion = String(body.observacion || '').trim();
      if (!Number.isFinite(attendanceId) || attendanceId <= 0 || !/^\d{2}:\d{2}$/.test(exitTime)) {
        return NextResponse.json({ success: false, error: 'ID de registro y hora de salida (HH:MM) requeridos.' }, { status: 400 });
      }

      const { data: attRow, error: fetchErr } = await (db.from('asistencias') as any)
        .select('id, id_usuario, nombre_completo, turno, institucion, timestamp')
        .eq('id', attendanceId)
        .maybeSingle();
      if (fetchErr || !attRow) {
        return NextResponse.json({ success: false, error: 'Registro de cierre automático no encontrado.' }, { status: 404 });
      }

      const origDateYmd = new Intl.DateTimeFormat('en-CA', {
        timeZone: VET_TZ,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date(attRow.timestamp));
      const exitIso = `${origDateYmd}T${exitTime}:00-04:00`;

      const { error: insErr } = await (db.from('asistencias') as any).insert({
        id_usuario: attRow.id_usuario,
        nombre_completo: attRow.nombre_completo,
        turno: attRow.turno || 'Mañana',
        institucion: attRow.institucion || 'Sede Central',
        tipo: 'Salida',
        estado: 'Salida Regularizada',
        notas: `Salida regularizada por ${actor} (${exitTime} VET)${observacion ? `: ${observacion}` : ''}`,
        distancia: 0,
        timestamp: exitIso,
      });
      if (insErr) throw insErr;

      await (db.from('asistencias') as any)
        .update({
          justificacion_estado: 'Regularizada',
          justificacion_revisada_por: actor,
          justificacion_revisada_at: new Date().toISOString(),
          justificacion_observacion: `Salida regularizada a las ${exitTime} VET${observacion ? ` · ${observacion}` : ''}`,
        })
        .eq('id', attendanceId);

      return NextResponse.json({
        success: true,
        message: `Salida de ${attRow.nombre_completo} (${origDateYmd}) regularizada a las ${exitTime} VET.`,
      });
    }

    if (action === 'review_justification') {
      const attendanceId = Number(body.attendanceId);
      const decision = body.decision === 'No Justificada' ? 'No Justificada' : 'Justificada';
      const observacion = String(body.observacion || '').trim();
      const issueWarning = Boolean(body.issueWarning) && decision === 'No Justificada';

      if (!Number.isFinite(attendanceId) || attendanceId <= 0) {
        return NextResponse.json({ success: false, error: 'ID de registro inválido.' }, { status: 400 });
      }

      const { data: attRow, error: fetchErr } = await (db.from('asistencias') as any)
        .select('id, id_usuario, nombre_completo, timestamp, notas')
        .eq('id', attendanceId)
        .maybeSingle();
      if (fetchErr || !attRow) {
        return NextResponse.json({ success: false, error: 'Registro de asistencia no encontrado.' }, { status: 404 });
      }

      const { error: updErr } = await (db.from('asistencias') as any)
        .update({
          justificacion_estado: decision,
          justificacion_revisada_por: actor,
          justificacion_revisada_at: new Date().toISOString(),
          justificacion_observacion: observacion || null,
        })
        .eq('id', attendanceId);
      if (updErr) throw updErr;

      let warningIssued = false;
      if (issueWarning) {
        const { error: warnErr } = await (db.from('amonestaciones') as any).insert({
          amonestacion_id: `AM-SA-${Date.now()}`,
          usuario_target_id: attRow.id_usuario || '',
          usuario_target_nombre: attRow.nombre_completo || attRow.id_usuario || 'Operador',
          tipo_id: 'SALIDA_ANTICIPADA',
          tipo_nombre: 'Salida Anticipada No Justificada',
          descripcion: `${attRow.notas || 'Salida anticipada sin justificación aprobada'}${observacion ? ` · Obs. Coordinación: ${observacion}` : ''}`,
          creado_por: actor,
          creado_por_nombre: actor,
          estado: 'Activa',
        });
        if (!warnErr) warningIssued = true;
      }

      return NextResponse.json({
        success: true,
        warningIssued,
        message: `Salida anticipada de ${attRow.nombre_completo} marcada como "${decision}"${warningIssued ? ' y amonestación registrada en ASYS' : ''}.`,
      });
    }

    // Acción principal: guardar distribución semanal de colaboradores
    const weekMonday = normalizeToMondayYmd(body.weekMonday);
    const weekFriday = addDaysYmd(weekMonday, 4);
    const currentMonday = normalizeToMondayYmd(getTodayVetYmd());
    const assignments = Array.isArray(body.assignments) ? body.assignments : [];
    const syncToActiveWeek = body.syncToActiveWeek !== false && weekMonday === currentMonday;
    const notifyUsers = body.notifyUsers !== false;

    const validRows = assignments
      .filter((a: any) => a?.userId && a?.sede_codigo)
      .map((a: any) => ({
        semana_inicio: weekMonday,
        user_id: String(a.userId).trim(),
        nombre_usuario: String(a.nombre || '').trim(),
        sede_codigo: String(a.sede_codigo).trim().toUpperCase(),
        area_nombre: String(a.area_nombre || '').trim(),
        hora_entrada: String(a.hora_entrada || '09:00').trim().slice(0, 5),
        hora_salida: String(a.hora_salida || '16:00').trim().slice(0, 5),
        modo_asignacion: a.modo_asignacion === 'automatica' ? 'automatica' : 'manual',
        notas: String(a.notas || '').trim(),
        asignado_por: actor,
        updated_at: new Date().toISOString(),
      }));

    if (validRows.length === 0) {
      return NextResponse.json({ success: false, error: 'No hay asignaciones válidas para guardar.' }, { status: 400 });
    }

    const { error: upsertErr } = await (db.from('asys_distribucion_semanal') as any).upsert(validRows, {
      onConflict: 'semana_inicio,user_id',
    });
    if (upsertErr) throw upsertErr;

    // Si es la semana en curso, reflejar ÚNICAMENTE el espacio_laboral (Esequibo / VP / Área)
    // SIN sobreescribir jamás la `institucion` (procedencia) ni el `turno` (Mañana/Tarde/Mixto/Completo).
    if (syncToActiveWeek) {
      for (const row of validRows) {
        const espacioLabel =
          row.sede_codigo === 'ESEQUIBO'
            ? 'Esequibo'
            : row.sede_codigo === 'VICEPRESIDENCIA'
              ? 'VP (Vicepresidencia)'
              : row.area_nombre || row.sede_codigo;
        await (db.from('usuarios') as any)
          .update({
            espacio_laboral: espacioLabel,
            updated_at: new Date().toISOString(),
          })
          .eq('user_id', row.user_id);
      }
    }

    const esequiboCount = validRows.filter((r: any) => r.sede_codigo === 'ESEQUIBO').length;
    const vpCount = validRows.filter((r: any) => r.sede_codigo === 'VICEPRESIDENCIA').length;
    const otherCount = validRows.length - esequiboCount - vpCount;

    // Emitir notificación visual de alto impacto en Nexus para cada colaborador asignado
    let notifiedCount = 0;
    if (notifyUsers) {
      try {
        const [{ data: userContacts }, { data: sedesCatalog }] = await Promise.all([
          (db.from('usuarios') as any)
            .select('user_id, email, nombre_apellido')
            .in(
              'user_id',
              validRows.map((r: any) => r.user_id)
            ),
          (db.from('asys_sedes_horarios') as any).select('codigo, nombre, tolerancia_min, color'),
        ]);
        const emailByUid = new Map<string, string>();
        (userContacts || []).forEach((u: any) => {
          if (u?.user_id && u?.email) emailByUid.set(String(u.user_id).toLowerCase(), String(u.email));
        });
        const sedeByCode = new Map<string, any>();
        (sedesCatalog || []).forEach((s: any) => {
          if (s?.codigo) sedeByCode.set(String(s.codigo).toUpperCase(), s);
        });

        const weekLabel = `${formatShortDateEs(weekMonday)} al ${formatShortDateEs(weekFriday)}`;
        const notifInserts: any[] = [];
        for (const row of validRows) {
          const email = emailByUid.get(String(row.user_id).toLowerCase());
          if (!email) continue;
          const sedeMeta = sedeByCode.get(row.sede_codigo);
          const sedeNombre =
            row.sede_codigo === 'ESEQUIBO'
              ? 'Sede Esequibo'
              : row.sede_codigo === 'VICEPRESIDENCIA'
                ? 'Sede Vicepresidencia'
                : sedeMeta?.nombre || row.area_nombre || row.sede_codigo;
          const tolMin =
            sedeMeta?.tolerancia_min !== null && sedeMeta?.tolerancia_min !== undefined
              ? Number(sedeMeta.tolerancia_min)
              : 0;
          const entrada12 = format12hFromHhMm(row.hora_entrada);
          const salida12 = format12hFromHhMm(row.hora_salida);

          notifInserts.push({
            user_id: row.user_id,
            user_email: email,
            titulo: `📅 Tu Sede Asignada (${weekLabel}): ${sedeNombre}`,
            descripcion: `Para la semana del ${weekLabel} has sido asignado(a) a ${sedeNombre} en horario oficial de ${entrada12} a ${salida12} (Hora Venezuela). Tolerancia de retardo: ${tolMin} min.`,
            modulo: 'asys',
            tipo: 'horario',
            prioridad: 'urgente',
            estado: 'pendiente',
            enlace: '/asistencia',
            metadata: {
              popup: true,
              weeklySchedule: true,
              semana_inicio: weekMonday,
              semana_fin: weekFriday,
              semana_label: weekLabel,
              sede_codigo: row.sede_codigo,
              sede_nombre: sedeNombre,
              hora_entrada: row.hora_entrada,
              hora_salida: row.hora_salida,
              hora_entrada_12h: entrada12,
              hora_salida_12h: salida12,
              tolerancia_min: tolMin,
              author_email: actor,
            },
          });
        }

        if (notifInserts.length > 0) {
          const { error: notifErr } = await (db.from('nexus_notificaciones') as any).insert(notifInserts);
          if (!notifErr) notifiedCount = notifInserts.length;
        }
      } catch (notifCatch) {
        console.warn('Advertencia emitiendo notificaciones visuales de horario:', notifCatch);
      }
    }

    return NextResponse.json({
      success: true,
      savedCount: validRows.length,
      notifiedCount,
      message: `Distribución semanal (${weekMonday}) guardada: ${esequiboCount} en Esequibo, ${vpCount} en Vicepresidencia${otherCount > 0 ? `, ${otherCount} en horario de área` : ''}${syncToActiveWeek ? ' · sincronizada en ASYS' : ''}${notifiedCount > 0 ? ` · ${notifiedCount} alertas visuales enviadas en Nexus` : ''}.`,
    });
  } catch (err: any) {
    console.error('POST /api/asys/weekly-schedule error:', err);
    return NextResponse.json({ success: false, error: err?.message || 'Error guardando distribución semanal' }, { status: 500 });
  }
}
