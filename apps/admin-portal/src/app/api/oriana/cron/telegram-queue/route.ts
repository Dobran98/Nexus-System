import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@intranet/auth/server';
import { getServiceSupabase, getUserRbacContext } from '@/lib/rbac';
import { enviarTelegramDirectoDetallado } from '@/lib/oriana-telegram';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const isVercelCron = req.headers.get('x-vercel-cron') === '1';
    const authHeader = req.headers.get('authorization');
    const cronSecret = process.env.CRON_SECRET;
    const isCronAuthorized = cronSecret
      ? authHeader === `Bearer ${cronSecret}`
      : isVercelCron;

    let db: any;
    if (isCronAuthorized && (isVercelCron || authHeader)) {
      db = getServiceSupabase();
    } else {
      const supabase = createSupabaseServerClient();
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) {
        return NextResponse.json({ success: false, message: 'No autorizado' }, { status: 401 });
      }
      const rbac = await getUserRbacContext(supabase, user);
      if (!rbac.isAdminOrCoord && !rbac.isFundadorDev) {
        return NextResponse.json({ success: false, message: 'Privilegios insuficientes' }, { status: 403 });
      }
      db = getServiceSupabase(supabase);
    }

    const { data: items, error } = await db
      .from('cola_telegram')
      .select('*')
      .in('estado', ['PENDIENTE', 'ERROR', 'PENDIENTE_REGISTRO'])
      .lt('intentos', 5)
      .order('fecha_encola', { ascending: true })
      .limit(15);

    if (error) {
      return NextResponse.json({ success: false, message: error.message }, { status: 500 });
    }

    let procesados = 0;
    let fallidos = 0;
    let lastError: string | null = null;

    for (const item of items || []) {
      const payload = item.payload || {};
      const msg = payload.msg || payload.mensaje || (typeof payload === 'string' ? payload : null);
      if (!msg) continue;

      const res = await enviarTelegramDirectoDetallado(msg);
      if (res.ok) {
        await db
          .from('cola_telegram')
          .update({
            estado: 'ENVIADO',
            intentos: (item.intentos || 0) + 1,
            updated_at: new Date().toISOString(),
          })
          .eq('id_cola', item.id_cola);
        procesados++;
      } else {
        lastError = res.error || 'Error de envío Telegram';
        await db
          .from('cola_telegram')
          .update({
            estado: 'ERROR',
            intentos: (item.intentos || 0) + 1,
            updated_at: new Date().toISOString(),
          })
          .eq('id_cola', item.id_cola);
        fallidos++;
      }
    }

    return NextResponse.json({
      success: true,
      pendientesRevisados: (items || []).length,
      procesados,
      fallidos,
      lastError,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err.message || 'Error interno' }, { status: 500 });
  }
}
