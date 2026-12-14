import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@intranet/auth/server';
import { getServiceSupabase, getUserRbacContext } from '@/lib/rbac';

export const dynamic = 'force-dynamic';

const VET_TZ = 'America/Caracas';

function getVetYmd(dateInput?: Date | string): string {
  const d = dateInput ? new Date(dateInput) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: VET_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map((n) => parseInt(n, 10));
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

async function runNightClose(db: any, actorLabel: string, lookbackDays = 14) {
  const todayVet = getVetYmd();
  const startYmd = addDaysYmd(todayVet, -Math.max(1, Math.min(30, lookbackDays)));

  const [{ data: rows, error: attErr }, { data: users }, { data: profiles }] = await Promise.all([
    (db.from('asistencias') as any)
      .select('id, timestamp, created_at, id_usuario, nombre_completo, turno, institucion, tipo, estado')
      .gte('timestamp', `${startYmd}T00:00:00-04:00`)
      .lt('timestamp', `${todayVet}T00:00:00-04:00`)
      .order('timestamp', { ascending: true }),
    (db.from('usuarios') as any).select('user_id, id_user, usuario, email, nombre_apellido, rol, sub_rol, turno, institucion, estado'),
    (db.from('profiles') as any).select('id, is_active'),
  ]);

  if (attErr) throw attErr;

  const inactiveIds = new Set<string>();
  (profiles || []).forEach((p: any) => {
    if (p?.id && p.is_active === false) inactiveIds.add(String(p.id).toLowerCase());
  });

  const activeUsersByAlias = new Map<string, any>();
  const coordinators: Array<{ userId: string; email: string }> = [];

  (users || []).forEach((u: any) => {
    if (!u?.user_id) return;
    const uidLower = String(u.user_id).toLowerCase();
    if (String(u.estado || 'Activo').toLowerCase() === 'inactivo' || inactiveIds.has(uidLower)) return;

    const keys = [u.user_id, u.id_user, u.usuario, u.email].map((k) => String(k || '').trim()).filter(Boolean);
    keys.forEach((k) => {
      activeUsersByAlias.set(k, u);
      activeUsersByAlias.set(k.toLowerCase(), u);
    });

    const roleCombined = `${u.rol || ''} ${u.sub_rol || ''}`.toLowerCase();
    if (
      roleCombined.includes('coordinador') ||
      roleCombined.includes('supervisor') ||
      roleCombined.includes('admin') ||
      roleCombined.includes('superadmin') ||
      roleCombined.includes('fundador')
    ) {
      if (u.email) {
        coordinators.push({ userId: String(u.user_id), email: String(u.email) });
      }
    }
  });

  // Agrupar marcaciones por (usuario, fecha VET)
  const grouped = new Map<string, { user: any; ymd: string; records: any[] }>();
  for (const r of rows || []) {
    const rawTs = r.timestamp || r.created_at;
    if (!rawTs) continue;
    const ymd = getVetYmd(rawTs);
    if (!ymd || ymd >= todayVet) continue;

    const rawId = String(r.id_usuario || '').trim();
    const matched = activeUsersByAlias.get(rawId) || activeUsersByAlias.get(rawId.toLowerCase());
    if (!matched) continue;

    const canonicalUid = String(matched.user_id);
    const key = `${canonicalUid}__${ymd}`;
    if (!grouped.has(key)) {
      grouped.set(key, { user: matched, ymd, records: [] });
    }
    grouped.get(key)!.records.push(r);
  }

  const closedList: Array<{ userId: string; name: string; date: string; institucion: string }> = [];
  const inserts: any[] = [];

  grouped.forEach(({ user, ymd, records }) => {
    const hasEntry = records.some((r) => String(r.tipo || '').toLowerCase() === 'entrada');
    if (!hasEntry) return;
    // Verificar el último registro cronológico del día
    const sorted = [...records].sort(
      (a, b) => new Date(a.timestamp || a.created_at).getTime() - new Date(b.timestamp || b.created_at).getTime()
    );
    const last = sorted[sorted.length - 1];
    const lastTipo = String(last?.tipo || '').toLowerCase();
    // Si ya cerró con Salida o con Cierre Automático, no duplicar
    if (lastTipo !== 'entrada') return;

    const name = user.nombre_apellido || user.usuario || user.user_id;
    const turno = user.turno || 'Diurno';
    const institucion = user.institucion || 'Sede Central';

    inserts.push({
      id_usuario: String(user.user_id),
      nombre_completo: name,
      turno,
      institucion,
      tipo: 'Cierre Automático',
      estado: 'Sin Salida - Pendiente de Regularización',
      notas: `Cierre automático nocturno (${actorLabel}): el operador registró entrada el ${ymd} pero no marcó salida. Sin hora falsa de salida; pendiente de regularización por Coordinación.`,
      distancia: 0,
      timestamp: `${ymd}T23:59:00-04:00`,
    });

    closedList.push({
      userId: String(user.user_id),
      name,
      date: ymd,
      institucion,
    });
  });

  if (inserts.length > 0) {
    const { error: insErr } = await (db.from('asistencias') as any).insert(inserts);
    if (insErr) throw insErr;

    // Emitir alerta a Coordinadores y Administradores en nexus_notificaciones
    if (coordinators.length > 0) {
      const previewNames = closedList
        .slice(0, 6)
        .map((c) => `${c.name} (${c.date})`)
        .join(', ');
      const extraCount = closedList.length > 6 ? ` y ${closedList.length - 6} más` : '';
      const notifRows = coordinators.map((coord) => ({
        user_id: coord.userId,
        user_email: coord.email,
        titulo: `🌙 ASYS: ${closedList.length} jornada(s) sin salida cerrada(s)`,
        descripcion: `El cierre nocturno marcó como "Sin Salida - Pendiente de Regularización" (sin hora falsa) a: ${previewNames}${extraCount}. Revisa Gestión ASYS → Justificantes & Cierres.`,
        modulo: 'asys',
        tipo: 'alerta',
        prioridad: 'alta',
        estado: 'pendiente',
        enlace: '/asys',
        metadata: {
          nightClose: true,
          count: closedList.length,
          runDate: todayVet,
          affected: closedList.slice(0, 15),
        },
      }));
      await (db.from('nexus_notificaciones') as any).insert(notifRows);
    }
  }

  return {
    todayVet,
    scannedRange: { from: startYmd, to: addDaysYmd(todayVet, -1) },
    closedCount: closedList.length,
    notifiedCoordinators: inserts.length > 0 ? coordinators.length : 0,
    closedSessions: closedList,
  };
}

// GET: invocado automáticamente por Vercel Cron cada noche a las 12:10 AM VET (04:10 UTC)
export async function GET(req: NextRequest) {
  try {
    const cronSecret = process.env.CRON_SECRET;
    if (cronSecret) {
      const authHeader = req.headers.get('authorization');
      if (authHeader !== `Bearer ${cronSecret}`) {
        return NextResponse.json({ success: false, error: 'Unauthorized cron caller' }, { status: 401 });
      }
    }
    const supabase = createSupabaseServerClient();
    const db = getServiceSupabase(supabase);
    const result = await runNightClose(db, 'Cron Nocturno VET', 14);
    return NextResponse.json({ success: true, ...result });
  } catch (err: any) {
    console.error('GET /api/asys/cron/night-close error:', err);
    return NextResponse.json({ success: false, error: err?.message || 'Error en cierre nocturno ASYS' }, { status: 500 });
  }
}

// POST: disparo manual bajo demanda desde Gestión ASYS (Supervisor / Coordinador / Admin / Superadmin)
export async function POST(req: NextRequest) {
  try {
    const supabase = createSupabaseServerClient();
    const { data: authData, error } = await supabase.auth.getUser();
    if (error || !authData?.user) {
      return NextResponse.json({ success: false, error: 'No autenticado' }, { status: 401 });
    }
    const rbac = await getUserRbacContext(supabase, authData.user);
    if (!rbac.isSupervisorOrAbove) {
      return NextResponse.json(
        { success: false, error: 'Requiere rol de Supervisor, Coordinador o Administrador.' },
        { status: 403 }
      );
    }
    const body = await req.json().catch(() => ({}));
    const lookbackDays = Number(body.lookbackDays) || 14;
    const db = getServiceSupabase(supabase);
    const result = await runNightClose(db, authData.user.email || 'Coordinación', lookbackDays);
    return NextResponse.json({
      success: true,
      ...result,
      message:
        result.closedCount > 0
          ? `Se cerraron ${result.closedCount} sesiones abiertas de días anteriores sin inventar hora de salida y se alertó a ${result.notifiedCoordinators} coordinadores.`
          : 'No se encontraron sesiones abiertas sin salida en los últimos días. Todo al día.',
    });
  } catch (err: any) {
    console.error('POST /api/asys/cron/night-close error:', err);
    return NextResponse.json({ success: false, error: err?.message || 'Error en cierre nocturno ASYS' }, { status: 500 });
  }
}
