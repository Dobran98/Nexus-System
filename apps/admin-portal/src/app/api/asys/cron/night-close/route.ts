import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@intranet/auth/server';
import { getServiceSupabase, getUserRbacContext } from '@/lib/rbac';
import { runAsysNightClose } from '@/lib/asys-night-close';

export const dynamic = 'force-dynamic';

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
    const result = await runAsysNightClose(db, 'Cron Nocturno VET', 14);
    return NextResponse.json({ success: true, ...result });
  } catch (err: any) {
    console.error('GET /api/asys/cron/night-close error:', err);
    return NextResponse.json({ success: false, error: err?.message || 'Error en cierre nocturno ASYS' }, { status: 500 });
  }
}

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
    const includeToday = body.includeToday !== false;
    const db = getServiceSupabase(supabase);
    const result = await runAsysNightClose(db, authData.user.email || 'Coordinación', lookbackDays, includeToday);
    return NextResponse.json({
      success: true,
      ...result,
      message:
        result.closedCount > 0
          ? `Se cerraron ${result.closedCount} sesiones abiertas sin inventar hora de salida (${includeToday ? 'incluyendo hoy' : 'días anteriores'}) y se alertó a ${result.notifiedCoordinators} coordinadores.`
          : 'No se encontraron sesiones abiertas sin salida pendientes de cierre. Todo al día.',
    });
  } catch (err: any) {
    console.error('POST /api/asys/cron/night-close error:', err);
    return NextResponse.json({ success: false, error: err?.message || 'Error en cierre nocturno ASYS' }, { status: 500 });
  }
}
