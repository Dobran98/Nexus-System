import { NextRequest, NextResponse } from 'next/server';
import { handleAsysAction } from '@/lib/asys-handlers';
import { createSupabaseServerClient } from '@intranet/auth/server';
import { isFounderEmail, getServiceSupabase } from '@/lib/rbac';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: { action: string } }
) {
  try {
    const action = params.action;
    const body = await req.json().catch(() => ({}));
    const args = Array.isArray(body) ? body : (body.args || []);

    // Identificar sesión activa y privilegios de SuperAdmin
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

      if (isFounderEmail(requesterEmail)) {
        isSuperAdmin = true;
        isAdmin = true;
      } else if (authUser) {
        const { data: rolesData } = await (supabase
          .from('user_roles') as any)
          .select('roles!inner(name)')
          .eq('user_id', authUser.id);
        const roleNames = (rolesData ?? []).map((r: any) => r.roles?.name as string).filter(Boolean);
        if (roleNames.includes('superadmin') || roleNames.includes('fundador_dev')) {
          isSuperAdmin = true;
          isAdmin = true;
        } else if (roleNames.some((r: string) => ['admin', 'module_admin', 'coordinador_general'].includes(r))) {
          isAdmin = true;
        }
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
