import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@intranet/auth/server';
import { getUserRbacContext, isFounderEmail } from '@/lib/rbac';
import { ALL_NEXUS_ROLES, NexusRoleKey } from '@/lib/moduleFlags';

export const dynamic = 'force-dynamic';

export const DEV_IMPERSONATE_COOKIE = 'nexus_dev_impersonate_role';
const VALID_ROLES = new Set<string>(ALL_NEXUS_ROLES.map((r) => r.key));

async function verifyRealFounderDev() {
  const supabase = createSupabaseServerClient();
  const { data: authData, error } = await supabase.auth.getUser();
  if (error || !authData?.user) return { ok: false as const, status: 401 };
  const rbac = await getUserRbacContext(supabase, authData.user);
  const isRealFounder = isFounderEmail(authData.user.email) || rbac.isFundadorDev;
  if (!isRealFounder) return { ok: false as const, status: 403 };
  return { ok: true as const, user: authData.user };
}

export async function GET(req: NextRequest) {
  const auth = await verifyRealFounderDev();
  if (!auth.ok) {
    return NextResponse.json({ success: false, error: 'Exclusivo para Fundador Dev' }, { status: auth.status });
  }
  const current = req.cookies.get(DEV_IMPERSONATE_COOKIE)?.value || null;
  return NextResponse.json({
    success: true,
    simulatedRole: current && VALID_ROLES.has(current) ? (current as NexusRoleKey) : null,
  });
}

export async function POST(req: NextRequest) {
  const auth = await verifyRealFounderDev();
  if (!auth.ok) {
    return NextResponse.json({ success: false, error: 'Exclusivo para Fundador Dev' }, { status: auth.status });
  }

  const body = await req.json().catch(() => ({}));
  const requested = body?.role ? String(body.role).trim() : '';

  const res = NextResponse.json({
    success: true,
    simulatedRole: requested && requested !== 'fundador_dev' && VALID_ROLES.has(requested) ? requested : null,
    message:
      !requested || requested === 'fundador_dev'
        ? 'Restaurada vista real de Fundador Dev.'
        : `Vista previa activa como rol "${requested}".`,
  });

  if (!requested || requested === 'fundador_dev' || !VALID_ROLES.has(requested)) {
    res.cookies.delete(DEV_IMPERSONATE_COOKIE);
  } else {
    res.cookies.set(DEV_IMPERSONATE_COOKIE, requested, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 60 * 60 * 4, // 4 horas máximo de simulación
    });
  }
  return res;
}

export async function DELETE() {
  const auth = await verifyRealFounderDev();
  if (!auth.ok) {
    return NextResponse.json({ success: false, error: 'Exclusivo para Fundador Dev' }, { status: auth.status });
  }
  const res = NextResponse.json({ success: true, simulatedRole: null, message: 'Modo vista previa desactivado.' });
  res.cookies.delete(DEV_IMPERSONATE_COOKIE);
  return res;
}
