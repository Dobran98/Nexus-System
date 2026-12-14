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

export async function runAsysNightClose(
  db: any,
  actorLabel: string,
  lookbackDays = 14,
  includeToday = false
) {
  const todayVet = getVetYmd();
  const startYmd = addDaysYmd(todayVet, -Math.max(1, Math.min(30, lookbackDays)));

  let attQuery = (db.from('asistencias') as any)
    .select('id, timestamp, created_at, id_usuario, nombre_completo, turno, institucion, tipo, estado')
    .gte('timestamp', `${startYmd}T00:00:00-04:00`)
    .order('timestamp', { ascending: true });

  if (!includeToday) {
    attQuery = attQuery.lt('timestamp', `${todayVet}T00:00:00-04:00`);
  }

  const [{ data: rows, error: attErr }, { data: users }, { data: profiles }] = await Promise.all([
    attQuery,
    (db.from('usuarios') as any).select('user_id, id_user, usuario, email, nombre_apellido, rol, sub_rol, turno, institucion, estado'),
    (db.from('profiles') as any).select('id, is_active'),
  ]);

  if (attErr) throw attErr;

  const inactiveIds = new Set<string>();
  (profiles || []).forEach((p: any) => {
    if (p?.id && p.is_active === false) inactiveIds.add(String(p.id).toLowerCase());
  });

  const activeUsersByAlias = new Map<string, any>();
  const activeUsersByName = new Map<string, any>();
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
    const normName = String(u.nombre_apellido || '').trim().toLowerCase();
    if (normName) activeUsersByName.set(normName, u);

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

  const grouped = new Map<string, { user: any; ymd: string; records: any[] }>();
  for (const r of rows || []) {
    const rawTs = r.timestamp || r.created_at;
    if (!rawTs) continue;
    const ymd = getVetYmd(rawTs);
    if (!ymd || (!includeToday && ymd >= todayVet) || (includeToday && ymd > todayVet)) continue;

    const rawId = String(r.id_usuario || '').trim();
    const rawName = String(r.nombre_completo || '').trim().toLowerCase();
    const matched =
      activeUsersByAlias.get(rawId) ||
      activeUsersByAlias.get(rawId.toLowerCase()) ||
      (rawName ? activeUsersByName.get(rawName) : null);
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
    const sorted = [...records].sort(
      (a, b) => new Date(a.timestamp || a.created_at).getTime() - new Date(b.timestamp || b.created_at).getTime()
    );
    const last = sorted[sorted.length - 1];
    const lastTipo = String(last?.tipo || '').toLowerCase();
    if (lastTipo !== 'entrada') return;

    const name = user.nombre_apellido || user.usuario || user.user_id;
    const turno = user.turno || 'Diurno';
    const institucion = user.institucion || 'Sede Central';

    const closeTimestamp = ymd === todayVet ? new Date().toISOString() : `${ymd}T23:59:00-04:00`;

    inserts.push({
      id_usuario: String(user.user_id),
      nombre_completo: name,
      turno,
      institucion,
      tipo: 'Cierre Automático',
      estado: 'Sin Salida - Pendiente de Regularización',
      notas: `Cierre automático nocturno (${actorLabel}): el operador registró entrada el ${ymd} pero no marcó salida. Sin hora falsa de salida; pendiente de regularización por Coordinación.`,
      distancia: 0,
      timestamp: closeTimestamp,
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
        enlace: '/asistencia',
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
    includeToday,
    scannedRange: { from: startYmd, to: includeToday ? todayVet : addDaysYmd(todayVet, -1) },
    closedCount: closedList.length,
    notifiedCoordinators: inserts.length > 0 ? coordinators.length : 0,
    closedSessions: closedList,
  };
}
