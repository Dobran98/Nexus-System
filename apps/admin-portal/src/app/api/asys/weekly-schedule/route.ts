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

function isLeadershipOrHidden(u: any): boolean {
  const combined = `${u.rol || ''} ${u.sub_rol || ''} ${u.email || ''}`.toLowerCase();
  return (
    combined.includes('superadmin') ||
    combined.includes('fundador') ||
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
    const [sedesRes, areasRes, usersRes, profilesRes, distRes, prevDistRes] = await Promise.all([
      (db.from('asys_sedes_horarios') as any).select('*').eq('activo', true).order('tipo', { ascending: false }).order('codigo', { ascending: true }),
      (db.from('areas_trabajo') as any).select('id_area, nombre_area').order('id_area', { ascending: true }),
      (db.from('usuarios') as any)
        .select('user_id, id_user, usuario, email, nombre_apellido, rol, sub_rol, turno, institucion, estado, areas_ids')
        .order('nombre_apellido', { ascending: true }),
      (db.from('profiles') as any).select('id, is_active'),
      (db.from('asys_distribucion_semanal') as any).select('*').eq('semana_inicio', weekMonday),
      (db.from('asys_distribucion_semanal') as any).select('user_id, sede_codigo, hora_entrada, hora_salida, area_nombre').eq('semana_inicio', prevMonday),
    ]);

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
        return {
          userId: String(u.user_id),
          usuario: u.usuario || '',
          nombre: u.nombre_apellido || u.usuario || 'Colaborador',
          rol: u.rol || 'Operador',
          subRol: u.sub_rol || 'Operador/a',
          turnoBase: u.turno || 'Mañana',
          institucionBase: u.institucion || 'Sede Central',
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
      const tolerancia = Math.max(0, Math.min(180, Number(body.tolerancia_min) || 30));
      const color = String(body.color || (tipo === 'area' ? '#10b981' : '#0ea5e9')).trim();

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
          color,
          activo: true,
          updated_by: actor,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'codigo' }
      );
      if (error) throw error;

      // Sincronizar claves base de config_horarios si se editaron ESEQUIBO o VICEPRESIDENCIA
      if (rawCode === 'ESEQUIBO') {
        await (db.from('config_horarios') as any).upsert(
          [
            { clave: 'HORA_ENTRADA_MANANA', valor: `${horaEntrada}:00`, ultima_actualizacion: new Date().toISOString() },
            { clave: 'HORA_SALIDA_MANANA', valor: `${horaSalida}:00`, ultima_actualizacion: new Date().toISOString() },
          ],
          { onConflict: 'clave' }
        );
      } else if (rawCode === 'VICEPRESIDENCIA') {
        await (db.from('config_horarios') as any).upsert(
          [
            { clave: 'HORA_ENTRADA_MIXTO', valor: `${horaEntrada}:00`, ultima_actualizacion: new Date().toISOString() },
            { clave: 'HORA_SALIDA_MIXTO', valor: `${horaSalida}:00`, ultima_actualizacion: new Date().toISOString() },
          ],
          { onConflict: 'clave' }
        );
      }

      return NextResponse.json({
        success: true,
        message: `Horario de "${nombre}" (${horaEntrada} - ${horaSalida}) guardado correctamente.`,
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

    // Acción principal: guardar distribución semanal de colaboradores
    const weekMonday = normalizeToMondayYmd(body.weekMonday);
    const currentMonday = normalizeToMondayYmd(getTodayVetYmd());
    const assignments = Array.isArray(body.assignments) ? body.assignments : [];
    const syncToActiveWeek = body.syncToActiveWeek !== false && weekMonday === currentMonday;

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

    // Si es la semana en curso, reflejar la sede y turno en public.usuarios para ASYS y reportes
    if (syncToActiveWeek) {
      for (const row of validRows) {
        const isVP = row.sede_codigo === 'VICEPRESIDENCIA' || row.hora_salida >= '18:00';
        const turnoLabel = isVP ? 'COMPLETO' : 'Mañana';
        const sedeLabel =
          row.sede_codigo === 'ESEQUIBO'
            ? 'Esequibo (9:00 AM - 4:00 PM)'
            : row.sede_codigo === 'VICEPRESIDENCIA'
              ? 'Vicepresidencia (8:00 AM - 6:00 PM)'
              : row.area_nombre || row.sede_codigo;
        await (db.from('usuarios') as any)
          .update({
            turno: turnoLabel,
            institucion: sedeLabel,
            updated_at: new Date().toISOString(),
          })
          .eq('user_id', row.user_id);
      }
    }

    const esequiboCount = validRows.filter((r: any) => r.sede_codigo === 'ESEQUIBO').length;
    const vpCount = validRows.filter((r: any) => r.sede_codigo === 'VICEPRESIDENCIA').length;
    const otherCount = validRows.length - esequiboCount - vpCount;

    return NextResponse.json({
      success: true,
      savedCount: validRows.length,
      message: `Distribución semanal (${weekMonday}) guardada: ${esequiboCount} en Esequibo, ${vpCount} en Vicepresidencia${otherCount > 0 ? `, ${otherCount} en horario de área` : ''}${syncToActiveWeek ? ' y sincronizada en ASYS' : ''}.`,
    });
  } catch (err: any) {
    console.error('POST /api/asys/weekly-schedule error:', err);
    return NextResponse.json({ success: false, error: err?.message || 'Error guardando distribución semanal' }, { status: 500 });
  }
}
