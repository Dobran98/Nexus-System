import { NextRequest, NextResponse } from 'next/server';
import { handleOrianaAction } from '@/lib/oriana-handlers';
import { createSupabaseServerClient } from '@intranet/auth/server';
import { getServiceSupabase } from '@/lib/rbac';
import { recordErrorLog } from '@/lib/errorLogger';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: { action: string } }
) {
  try {
    const action = params.action;
    const body = await req.json().catch(() => ({}));
    const args = body.args || [];

    const supabase = createSupabaseServerClient();
    const db = getServiceSupabase(supabase);

    const result = await handleOrianaAction(action, args, body, db);
    if (result && typeof result === 'object' && result.success === false) {
      const errMsg = String(result.message || result.error || `Fallo en acción ORIANA:${action}`);
      if (!errMsg.toLowerCase().includes('contraseña') && !errMsg.toLowerCase().includes('ya existe reporte')) {
        try {
          const { data: authData } = await supabase.auth.getUser();
          void recordErrorLog(
            {
              module: 'oriana',
              route: `/api/oriana/${action}`,
              actionTrigger: `ORIANA:${action}`,
              message: errMsg,
              httpStatus: 200,
              severity: 'warning',
              source: 'spa',
              userEmail: authData?.user?.email || '',
            },
            db
          );
        } catch {}
      }
    }
    return NextResponse.json(result);
  } catch (err: any) {
    console.error(`Error procesando acción /api/oriana/${params?.action}:`, err);
    try {
      const supabase = createSupabaseServerClient();
      await recordErrorLog(
        {
          module: 'oriana',
          route: `/api/oriana/${params?.action}`,
          actionTrigger: `ORIANA:${params?.action}`,
          message: err?.message || 'Error interno en el servidor Oriana',
          stack: err?.stack || '',
          httpStatus: 500,
          severity: 'critical',
          source: 'api',
        },
        getServiceSupabase(supabase)
      );
    } catch {}
    return NextResponse.json(
      { success: false, message: err.message || 'Error interno en el servidor' },
      { status: 500 }
    );
  }
}
