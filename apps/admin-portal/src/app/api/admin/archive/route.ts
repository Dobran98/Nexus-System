import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@intranet/auth/server';
import { getServiceSupabase, getUserRbacContext } from '@/lib/rbac';

export const dynamic = 'force-dynamic';

function formatVetDateTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('es-VE', {
    timeZone: 'America/Caracas',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

// ── GET: ARCHIVO HISTÓRICO DE USUARIOS Y ASISTENCIAS (EXCLUSIVO FUNDADOR DEV) ─
export async function GET(req: NextRequest) {
  try {
    const supabase = createSupabaseServerClient();
    const { data: authData, error: authError } = await supabase.auth.getUser();

    if (authError || !authData?.user) {
      return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
    }

    const rbac = await getUserRbacContext(supabase, authData.user);
    if (!rbac.isFundadorDev) {
      return NextResponse.json(
        { error: 'Acceso restringido: El Archivo Histórico es exclusivo del Fundador Dev.' },
        { status: 403 }
      );
    }

    const db = getServiceSupabase(supabase);
    const { searchParams } = new URL(req.url);
    const archiveIdFilter = searchParams.get('archiveId') || '';

    const [usersRes, attRes] = await Promise.all([
      (db.from('usuarios_historico_archivo') as any)
        .select('*')
        .order('archived_at', { ascending: false })
        .limit(250),
      (() => {
        let q = (db.from('asistencias_historico_archivo') as any)
          .select('*')
          .order('timestamp', { ascending: false })
          .limit(500);
        if (archiveIdFilter) {
          q = q.eq('archive_id', archiveIdFilter);
        }
        return q;
      })(),
    ]);

    if (usersRes.error) {
      return NextResponse.json({ error: usersRes.error.message }, { status: 500 });
    }
    if (attRes.error) {
      return NextResponse.json({ error: attRes.error.message }, { status: 500 });
    }

    const archivedUsers = (usersRes.data || []).map((u: any) => ({
      ...u,
      archived_at_vet: formatVetDateTime(u.archived_at),
    }));

    const archivedAttendance = (attRes.data || []).map((a: any) => ({
      ...a,
      timestamp_vet: formatVetDateTime(a.timestamp || a.original_created_at),
      archived_at_vet: formatVetDateTime(a.archived_at),
    }));

    return NextResponse.json({
      success: true,
      archivedUsers,
      archivedAttendance,
    });
  } catch (err: any) {
    console.error('GET /api/admin/archive error:', err);
    return NextResponse.json({ error: err.message || 'Error interno' }, { status: 500 });
  }
}
