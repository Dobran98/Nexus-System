import { NextRequest, NextResponse } from 'next/server';
import { handleAsysAction } from '@/lib/asys-handlers';
import { createSupabaseServerClient } from '@intranet/auth/server';
import { getServiceSupabase, getUserRbacContext } from '@/lib/rbac';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: { action: string } }
) {
  try {
    const action = params.action;
    const body = await req.json().catch(() => ({}));
    const args = Array.isArray(body) ? body : (body.args || []);

    // Identificar sesión activa y privilegios unificados vía RBAC
    let isSuperAdmin = false;
    let isAdmin = false;
    let requesterEmail = '';
    let authUser = null;
    let supabaseClient: any = null;

    try {
      const supabase = createSupabaseServerClient();
      supabaseClient = getServiceSupabase(supabase);
      const { data: authData } = await supabase.auth.getUser();
      authUser = authData?.user || null;
      requesterEmail = authUser?.email?.toLowerCase() || '';

      if (authUser) {
        const rbac = await getUserRbacContext(supabase, authUser);
        isSuperAdmin = rbac.isSuperAdmin || rbac.isFundadorDev;
        isAdmin = isSuperAdmin || rbac.isAdminOrCoord;
      }
    } catch {
      // Ignorar fallback si no hay cookies de sesión
    }

    const sessionContext = { isSuperAdmin, isAdmin, email: requesterEmail, user: authUser, supabaseClient };
    const result = await handleAsysAction(action, args, body, sessionContext);
    return NextResponse.json(result);
  } catch (err: any) {
    console.error(`Error procesando acción /api/asys/${params?.action}:`, err);
    return NextResponse.json(
      { success: false, error: err.message || 'Error interno en el servidor' },
      { status: 500 }
    );
  }
}
