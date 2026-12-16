import { NextResponse } from 'next/server';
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

export async function GET() {
  try {
    const supabase = createSupabaseServerClient();
    const { data: authData, error } = await supabase.auth.getUser();
    if (error || !authData?.user) {
      return NextResponse.json({ success: false, error: 'No autenticado' }, { status: 401 });
    }
    const rbac = await getUserRbacContext(supabase, authData.user);
    if (!rbac.isFundadorDev && !rbac.isSuperAdmin) {
      return NextResponse.json(
        { success: false, error: 'Exclusivo para Fundador Dev / Superadmin.' },
        { status: 403 }
      );
    }

    const db = getServiceSupabase(supabase);
    const todayVet = getTodayVetYmd();
    const todayStartIso = `${todayVet}T00:00:00-04:00`;

    const [
      storageRpc,
      attTodayRes,
      attTotalRes,
      pendingJustRes,
      autoCloseRes,
      orianaTodayRes,
      orianaTotalRes,
      openErrorsRes,
      usersActiveRes,
      botAuthRes,
      auditEditsRes,
    ] = await Promise.all([
      (db.rpc as any)('nexus_get_database_storage_stats').catch(() => ({ data: null })),
      (db.from('asistencias') as any)
        .select('id_usuario, nombre_completo, tipo, estado, timestamp')
        .gte('timestamp', todayStartIso)
        .order('timestamp', { ascending: true }),
      (db.from('asistencias') as any).select('*', { count: 'exact', head: true }),
      (db.from('asistencias') as any)
        .select('*', { count: 'exact', head: true })
        .eq('estado', 'Salida Anticipada')
        .eq('justificacion_estado', 'Pendiente'),
      (db.from('asistencias') as any)
        .select('timestamp')
        .eq('tipo', 'Cierre Automático')
        .order('timestamp', { ascending: false })
        .limit(1),
      (db.from('registros') as any)
        .select('id, usuario_operador, llamadas_efectivas, llamadas_totales')
        .eq('fecha_reporte', todayVet),
      (db.from('registros') as any).select('*', { count: 'exact', head: true }),
      (db.from('nexus_error_logs') as any)
        .select('id, module, action_trigger, error_message, occurrences, severity, last_seen_at')
        .neq('status', 'resolved')
        .order('last_seen_at', { ascending: false })
        .limit(8),
      (db.from('usuarios') as any).select('estado, rol'),
      (db.from('oriana_bot_autorizados') as any)
        .select('*', { count: 'exact', head: true })
        .eq('activo', true),
      (db.from('oriana_audit_edits') as any).select('*', { count: 'exact', head: true }),
    ]);

    // Calcular usuarios DENTRO ahora mismo hoy
    const latestByUser = new Map<string, any>();
    (attTodayRes?.data || []).forEach((r: any) => {
      const key = String(r.id_usuario || r.nombre_completo || '').toLowerCase();
      if (key) latestByUser.set(key, r);
    });
    const insideNowList = Array.from(latestByUser.values()).filter(
      (r) => String(r.tipo || '').toLowerCase() === 'entrada'
    );

    // Calcular usuarios activos y transitorios
    const allUsers = usersActiveRes?.data || [];
    const activeUsersCount = allUsers.filter(
      (u: any) => String(u.estado || 'Activo').toLowerCase() !== 'inactivo'
    ).length;
    const transitoriosCount = allUsers.filter((u: any) =>
      String(u.rol || '').toLowerCase().includes('transitorio')
    ).length;

    // Tamaño de BD desde RPC (o fallback seguro)
    const storageData = storageRpc?.data || null;
    let dbSizeMb = 0;
    let quotaMb = 500;
    let tablesBreakdown: Array<{ table: string; rows?: number; size?: string }> = [];
    if (storageData) {
      if (typeof storageData.total_size_mb === 'number') dbSizeMb = storageData.total_size_mb;
      else if (typeof storageData.db_size_mb === 'number') dbSizeMb = storageData.db_size_mb;
      else if (typeof storageData.used_mb === 'number') dbSizeMb = storageData.used_mb;
      if (typeof storageData.quota_mb === 'number') quotaMb = storageData.quota_mb;
      if (Array.isArray(storageData.tables)) {
        tablesBreakdown = storageData.tables.slice(0, 8);
      }
    }

    const orianaTodayList = orianaTodayRes?.data || [];
    const orianaTodayCalls = orianaTodayList.reduce(
      (acc: number, r: any) => acc + Number(r.llamadas_totales || 0),
      0
    );

    return NextResponse.json({
      success: true,
      todayVet,
      generatedAt: new Date().toISOString(),
      database: {
        sizeMb: Number(dbSizeMb.toFixed(2)),
        quotaMb,
        pctUsed: quotaMb > 0 ? Number(((dbSizeMb / quotaMb) * 100).toFixed(1)) : 0,
        rawStorage: storageData,
        counts: {
          asistencias: attTotalRes?.count || 0,
          orianaRegistros: orianaTotalRes?.count || 0,
          usuariosActivos: activeUsersCount,
          transitorios: transitoriosCount,
          orianaEditsAuditados: auditEditsRes?.count || 0,
          botTelegramAutorizados: botAuthRes?.count || 0,
        },
        tablesBreakdown,
      },
      asysToday: {
        insideNow: insideNowList.length,
        insideNames: insideNowList.slice(0, 12).map((r) => r.nombre_completo || r.id_usuario),
        totalMarksToday: (attTodayRes?.data || []).length,
        pendingJustifications: pendingJustRes?.count || 0,
        lastAutoCloseAt: autoCloseRes?.data?.[0]?.timestamp || null,
      },
      orianaToday: {
        reportsCount: orianaTodayList.length,
        totalCalls: orianaTodayCalls,
        telegramConfigured: Boolean(process.env.ORIANA_TELEGRAM_TOKEN || process.env.TELEGRAM_BOT_TOKEN),
      },
      errors: {
        openCount: (openErrorsRes?.data || []).length,
        recent: openErrorsRes?.data || [],
      },
    });
  } catch (err: any) {
    console.error('GET /api/admin/dev-health error:', err);
    return NextResponse.json({ success: false, error: err?.message || 'Error cargando salud del sistema' }, { status: 500 });
  }
}
