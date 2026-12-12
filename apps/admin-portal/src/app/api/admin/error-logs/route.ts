import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@intranet/auth/server';
import { canAccessModal, getServiceSupabase, getUserRbacContext } from '@/lib/rbac';
import { getGovernanceConfigAsync } from '@/lib/moduleFlags';
import {
  deleteMemoryErrorLog,
  getMemoryErrorLogs,
  recordErrorLog,
  updateMemoryErrorLog,
  type ErrorLogRecord,
  type ErrorStatus,
} from '@/lib/errorLogger';

export const dynamic = 'force-dynamic';

async function requireErrorLogsViewer(supabase: any) {
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData?.user) {
    return { authorized: false as const, status: 401, error: 'No autenticado' };
  }
  const [rbac, governance] = await Promise.all([
    getUserRbacContext(supabase, authData.user),
    getGovernanceConfigAsync(supabase),
  ]);
  const allowed = rbac.isFundadorDev || canAccessModal('error_logs_modal', rbac, governance);
  if (!allowed) {
    return {
      authorized: false as const,
      status: 403,
      error: 'Acceso restringido: Solo Fundador Dev o roles autorizados pueden consultar el registro de errores.',
    };
  }
  return { authorized: true as const, user: authData.user, rbac };
}

// ── POST: REGISTRAR O INCREMENTAR CONTADOR DE UN ERROR (CUALQUIER SESIÓN) ────
export async function POST(req: NextRequest) {
  try {
    const supabase = createSupabaseServerClient();
    const body = await req.json().catch(() => ({}));

    const message = String(body.message || body.error_message || '').trim();
    if (!message) {
      return NextResponse.json({ success: false, error: 'Descripción del error requerida' }, { status: 400 });
    }

    // Evitar bucles si alguien intenta reportar un error sobre esta misma ruta
    const actionTrigger = String(body.actionTrigger || body.action_trigger || '').trim();
    if (actionTrigger.includes('/api/admin/error-logs')) {
      return NextResponse.json({ success: true, skipped: true });
    }

    let userEmail = String(body.userEmail || '').trim();
    let userRole = String(body.userRole || '').trim();

    try {
      const { data: authData } = await supabase.auth.getUser();
      if (authData?.user) {
        userEmail = authData.user.email || userEmail;
        const rbac = await getUserRbacContext(supabase, authData.user);
        userRole = rbac.normalizedRoles[0] || userRole;
      }
    } catch {
      // Permitir captura incluso si la sesión acaba de expirar
    }

    const db = getServiceSupabase(supabase);
    const result = await recordErrorLog(
      {
        module: body.module,
        route: body.route,
        actionTrigger,
        message,
        stack: body.stack || body.error_stack,
        httpStatus: typeof body.httpStatus === 'number' ? body.httpStatus : null,
        severity: body.severity,
        source: body.source || 'client',
        userEmail,
        userRole,
        context: body.context || body.sample_context || {},
      },
      db
    );

    return NextResponse.json({ success: true, ...result });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Error registrando log' }, { status: 500 });
  }
}

// ── GET: CONSULTAR LOG DEDUPLICADO Y MÉTRICAS (SOLO FUNDADOR DEV / AUTORIZADOS) ─
export async function GET(req: NextRequest) {
  try {
    const supabase = createSupabaseServerClient();
    const guard = await requireErrorLogsViewer(supabase);
    if (!guard.authorized) {
      return NextResponse.json({ error: guard.error }, { status: guard.status });
    }

    const { searchParams } = new URL(req.url);
    const statusFilter = searchParams.get('status') || 'all';
    const moduleFilter = searchParams.get('module') || 'all';
    const severityFilter = searchParams.get('severity') || 'all';
    const search = (searchParams.get('search') || '').trim().toLowerCase();
    const sortBy = searchParams.get('sort') === 'occurrences' ? 'occurrences' : 'last_seen_at';

    const db = getServiceSupabase(supabase);
    let rows: ErrorLogRecord[] = [];
    let storageMode: 'supabase' | 'memory_fallback' = 'supabase';

    const { data, error } = await (db.from('nexus_error_logs') as any)
      .select('*')
      .order(sortBy, { ascending: false })
      .limit(300);

    if (error) {
      storageMode = 'memory_fallback';
      rows = getMemoryErrorLogs();
    } else {
      rows = (data || []).map((r: any) => ({
        ...r,
        affected_users: Array.isArray(r.affected_users) ? r.affected_users : [],
        sample_context: r.sample_context && typeof r.sample_context === 'object' ? r.sample_context : {},
      }));
    }

    // Calcular KPIs sobre el total sin filtros
    const summary = {
      open: rows.filter((r) => r.status === 'open').length,
      investigating: rows.filter((r) => r.status === 'investigating').length,
      resolved: rows.filter((r) => r.status === 'resolved').length,
      ignored: rows.filter((r) => r.status === 'ignored').length,
      totalUnique: rows.length,
      totalOccurrences: rows.reduce((acc, r) => acc + (Number(r.occurrences) || 1), 0),
      modules: Array.from(new Set(rows.map((r) => r.module).filter(Boolean))).sort(),
    };

    // Aplicar filtros
    let filtered = rows;
    if (statusFilter !== 'all') {
      filtered = filtered.filter((r) => r.status === statusFilter);
    }
    if (moduleFilter !== 'all') {
      filtered = filtered.filter((r) => r.module === moduleFilter);
    }
    if (severityFilter !== 'all') {
      filtered = filtered.filter((r) => r.severity === severityFilter);
    }
    if (search) {
      filtered = filtered.filter((r) =>
        `${r.module} ${r.route} ${r.action_trigger} ${r.error_message} ${r.last_user_email} ${r.resolution_notes}`
          .toLowerCase()
          .includes(search)
      );
    }

    filtered.sort((a, b) => {
      if (sortBy === 'occurrences') {
        return (b.occurrences || 0) - (a.occurrences || 0);
      }
      return new Date(b.last_seen_at).getTime() - new Date(a.last_seen_at).getTime();
    });

    return NextResponse.json({
      success: true,
      storageMode,
      summary,
      logs: filtered,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Error consultando logs' }, { status: 500 });
  }
}

// ── PATCH: ACTUALIZAR ESTADO O NOTAS DE RESOLUCIÓN ───────────────────────────
export async function PATCH(req: NextRequest) {
  try {
    const supabase = createSupabaseServerClient();
    const guard = await requireErrorLogsViewer(supabase);
    if (!guard.authorized) {
      return NextResponse.json({ error: guard.error }, { status: guard.status });
    }

    const body = await req.json().catch(() => ({}));
    const id = Number(body.id);
    const status = body.status as ErrorStatus | undefined;
    const resolutionNotes = body.resolution_notes !== undefined ? String(body.resolution_notes) : undefined;

    if (!id || Number.isNaN(id)) {
      return NextResponse.json({ error: 'ID de error inválido' }, { status: 400 });
    }
    if (status && !['open', 'investigating', 'resolved', 'ignored'].includes(status)) {
      return NextResponse.json({ error: 'Estado inválido' }, { status: 400 });
    }

    const patch: Record<string, any> = {};
    if (status) {
      patch.status = status;
      if (status === 'resolved') {
        patch.resolved_at = new Date().toISOString();
        patch.resolved_by = guard.user.email || 'fundador_dev';
      } else if (status === 'open') {
        patch.resolved_at = null;
        patch.resolved_by = '';
      }
    }
    if (resolutionNotes !== undefined) {
      patch.resolution_notes = resolutionNotes.slice(0, 2000);
    }

    const db = getServiceSupabase(supabase);
    const { data, error } = await (db.from('nexus_error_logs') as any)
      .update(patch)
      .eq('id', id)
      .select()
      .maybeSingle();

    if (error) {
      const mem = updateMemoryErrorLog(id, patch);
      if (mem) return NextResponse.json({ success: true, log: mem, storageMode: 'memory_fallback' });
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, log: data });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Error actualizando log' }, { status: 500 });
  }
}

// ── DELETE: ELIMINAR UN REGISTRO O LIMPIAR RESUELTOS ─────────────────────────
export async function DELETE(req: NextRequest) {
  try {
    const supabase = createSupabaseServerClient();
    const guard = await requireErrorLogsViewer(supabase);
    if (!guard.authorized) {
      return NextResponse.json({ error: guard.error }, { status: guard.status });
    }

    const { searchParams } = new URL(req.url);
    const idParam = searchParams.get('id');
    const clearResolved = searchParams.get('clearResolved') === 'true';

    const db = getServiceSupabase(supabase);

    if (clearResolved) {
      const { error } = await (db.from('nexus_error_logs') as any)
        .delete()
        .in('status', ['resolved', 'ignored']);

      if (error) {
        const removed = deleteMemoryErrorLog(undefined, true);
        return NextResponse.json({ success: true, removed, storageMode: 'memory_fallback' });
      }
      return NextResponse.json({ success: true, message: 'Errores resueltos e ignorados depurados.' });
    }

    const id = Number(idParam);
    if (!id || Number.isNaN(id)) {
      return NextResponse.json({ error: 'ID requerido para eliminar' }, { status: 400 });
    }

    const { error } = await (db.from('nexus_error_logs') as any).delete().eq('id', id);
    if (error) {
      deleteMemoryErrorLog(id, false);
    }

    return NextResponse.json({ success: true, message: 'Registro eliminado.' });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Error eliminando log' }, { status: 500 });
  }
}
