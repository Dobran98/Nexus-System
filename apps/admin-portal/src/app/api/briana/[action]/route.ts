import { NextRequest, NextResponse } from 'next/server';
import { handleBrianaAction } from '@/lib/briana-handlers';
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
    const args = Array.isArray(body) ? body : (body.args || []);

    const result = await handleBrianaAction(action, args, body);
    if (result && typeof result === 'object' && result.success === false) {
      const errMsg = String(result.error || result.mensaje || result.message || `Fallo en acción BRIANA:${action}`);
      if (!errMsg.toLowerCase().includes('clave incorrectos')) {
        try {
          const supabase = createSupabaseServerClient();
          const { data: authData } = await supabase.auth.getUser();
          void recordErrorLog(
            {
              module: 'briana',
              route: `/api/briana/${action}`,
              actionTrigger: `BRIANA:${action}`,
              message: errMsg,
              httpStatus: 200,
              severity: 'warning',
              source: 'spa',
              userEmail: authData?.user?.email || '',
            },
            getServiceSupabase(supabase)
          );
        } catch {}
      }
    }
    return NextResponse.json(result);
  } catch (err: any) {
    console.error(`Error procesando acción /api/briana/${params?.action}:`, err);
    try {
      const supabase = createSupabaseServerClient();
      await recordErrorLog(
        {
          module: 'briana',
          route: `/api/briana/${params?.action}`,
          actionTrigger: `BRIANA:${params?.action}`,
          message: err?.message || 'Error interno en el servidor Briana',
          stack: err?.stack || '',
          httpStatus: 500,
          severity: 'critical',
          source: 'api',
        },
        getServiceSupabase(supabase)
      );
    } catch {}
    return NextResponse.json(
      { success: false, error: err.message || 'Error interno en el servidor' },
      { status: 500 }
    );
  }
}
