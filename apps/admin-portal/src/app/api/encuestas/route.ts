import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@intranet/auth/server';
import { getUserRbacContext, getServiceSupabase } from '@/lib/rbac';

export const dynamic = 'force-dynamic';

interface Question {
  id: string;
  type: 'rating' | 'choice' | 'text';
  title: string;
  options?: string[];
  required: boolean;
}

interface SurveyRow {
  id: string;
  title: string;
  description: string;
  category: string;
  target_audience: string;
  target_roles?: string[];
  target_emails?: string[];
  is_visible?: boolean;
  status: 'active' | 'closed' | 'deleted';
  created_by_email: string;
  created_by_name: string;
  created_at: string;
  updated_at: string;
  expires_at: string;
  deleted_at?: string | null;
  deleted_by?: string | null;
  questions: Question[];
}

function isUserTargetedBySurvey(
  s: SurveyRow,
  rbac: Awaited<ReturnType<typeof getUserRbacContext>>,
  userEmail: string
): boolean {
  const audience = String(s.target_audience || 'all').toLowerCase().trim();
  if (!audience || audience === 'all') return true;

  if (audience === 'analistas_supervisores') {
    return rbac.normalizedRoles.some((rk) => rk === 'analista_operador' || rk === 'supervisor');
  }

  if (audience === 'roles') {
    const roles = Array.isArray(s.target_roles) ? s.target_roles.map((r) => String(r).toLowerCase().trim()) : [];
    if (roles.length === 0) return true;
    return rbac.normalizedRoles.some((rk) => roles.includes(rk));
  }

  if (audience === 'users') {
    const emails = Array.isArray(s.target_emails)
      ? s.target_emails.map((e) => String(e).toLowerCase().trim()).filter(Boolean)
      : [];
    if (emails.length === 0) return false;
    return emails.includes(userEmail.toLowerCase().trim());
  }

  return true;
}

function normalizeAudiencePayload(body: any, fallback?: SurveyRow) {
  const rawAud = String(body.target_audience ?? fallback?.target_audience ?? 'all').toLowerCase().trim();
  const target_audience = ['all', 'roles', 'users'].includes(rawAud)
    ? rawAud
    : rawAud === 'analistas_supervisores'
      ? 'roles'
      : 'all';

  let target_roles: string[] = Array.isArray(body.target_roles)
    ? Array.from(new Set(body.target_roles.map((r: any) => String(r).toLowerCase().trim()).filter(Boolean)))
    : Array.isArray(fallback?.target_roles)
      ? fallback!.target_roles!
      : [];

  if (rawAud === 'analistas_supervisores' && target_roles.length === 0) {
    target_roles = ['analista_operador', 'supervisor'];
  }

  const target_emails: string[] = Array.isArray(body.target_emails)
    ? Array.from(new Set(body.target_emails.map((e: any) => String(e).toLowerCase().trim()).filter(Boolean)))
    : Array.isArray(fallback?.target_emails)
      ? fallback!.target_emails!
      : [];

  return {
    target_audience,
    target_roles: target_audience === 'roles' ? target_roles : [],
    target_emails: target_audience === 'users' ? target_emails : [],
  };
}

interface ResponseRow {
  id?: string;
  survey_id: string;
  user_email: string;
  user_name: string;
  user_role: string;
  submitted_at: string;
  answers: Record<string, any>;
}

function resolveUserRoleLabel(rbac: Awaited<ReturnType<typeof getUserRbacContext>>): string {
  const r = rbac.roleNames;
  if (rbac.isFundadorDev) return 'Fundador Dev';
  if (rbac.isSuperAdmin) return 'Superadmin';
  if (r.includes('admin') || r.includes('module_admin')) return 'Admin';
  if (r.includes('coordinador_general')) return 'Coordinador General';
  if (rbac.isAdminOrCoord) return 'Coordinador';
  if (r.includes('supervisor')) return 'Supervisor';
  return 'Analista - Operador';
}

function buildSurveyAnalytics(s: SurveyRow, responses: ResponseRow[]) {
  const avgRatings: Record<string, number> = {};
  const choiceBreakdown: Record<string, Record<string, number>> = {};

  (s.questions || []).forEach((q) => {
    if (q.type === 'rating') {
      const vals = responses.map((r) => Number(r.answers?.[q.id])).filter((v) => !isNaN(v) && v > 0);
      if (vals.length > 0) {
        avgRatings[q.id] = Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1));
      }
    } else if (q.type === 'choice' && q.options) {
      choiceBreakdown[q.id] = {};
      q.options.forEach((opt) => {
        choiceBreakdown[q.id][opt] = 0;
      });
      responses.forEach((r) => {
        const ans = r.answers?.[q.id];
        if (ans && choiceBreakdown[q.id][ans] !== undefined) {
          choiceBreakdown[q.id][ans]++;
        }
      });
    }
  });

  const recentFeedback = responses
    .flatMap((r) =>
      (s.questions || [])
        .filter((q) => q.type === 'text' && r.answers?.[q.id])
        .map((q) => ({
          author: r.user_role === 'Analista - Operador' ? 'Analista - Operador' : r.user_name,
          email: r.user_email,
          role: r.user_role,
          question: q.title,
          comment: r.answers[q.id],
          date: r.submitted_at,
        }))
    )
    .slice(-15);

  return {
    total_responses: responses.length,
    avg_ratings: avgRatings,
    choice_breakdown: choiceBreakdown,
    recent_feedback: recentFeedback,
    responses_list: responses.map((r) => ({
      user_email: r.user_email,
      user_name: r.user_name,
      user_role: r.user_role,
      submitted_at: r.submitted_at,
      answers: r.answers || {},
    })),
  };
}

function enrichSurvey(s: SurveyRow, allResponses: ResponseRow[], callerEmail: string, canManage: boolean) {
  const responses = allResponses.filter((r) => r.survey_id === s.id);
  const userRes = responses.find((r) => r.user_email.toLowerCase() === callerEmail.toLowerCase());
  return {
    id: s.id,
    title: s.title,
    description: s.description,
    category: s.category,
    target_audience: s.target_audience || 'all',
    target_roles: Array.isArray(s.target_roles) ? s.target_roles : [],
    target_emails: Array.isArray(s.target_emails) ? s.target_emails : [],
    is_visible: s.is_visible !== false,
    status: s.status,
    created_by_email: s.created_by_email,
    created_by_name: s.created_by_name,
    created_at: s.created_at,
    updated_at: s.updated_at,
    expires_at: s.expires_at,
    deleted_at: s.deleted_at || null,
    deleted_by: s.deleted_by || null,
    questions: s.questions || [],
    total_responses: responses.length,
    has_responded: !!userRes,
    user_response: userRes || null,
    analytics: canManage ? buildSurveyAnalytics(s, responses) : null,
  };
}

async function logHistoryEvent(
  db: any,
  params: {
    survey_id: string;
    survey_title: string;
    evento: string;
    actor_email: string;
    actor_name: string;
    detalle?: string;
    snapshot?: any;
  }
) {
  try {
    await db.from('nexus_encuesta_historial').insert({
      survey_id: params.survey_id,
      survey_title: params.survey_title,
      evento: params.evento,
      actor_email: params.actor_email,
      actor_name: params.actor_name,
      detalle: params.detalle || '',
      snapshot: params.snapshot || null,
    });
  } catch (err) {
    console.warn('Advertencia guardando historial de encuestas:', err);
  }
}

async function getCallerIdentity(req?: NextRequest) {
  const supabase = createSupabaseServerClient();
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData?.user) return null;

  const user = authData.user;
  const email = user.email || '';
  const rbac = await getUserRbacContext(supabase, user);
  const db = getServiceSupabase(supabase);

  const { data: profile } = await (db.from('profiles') as any)
    .select('full_name')
    .eq('id', user.id)
    .maybeSingle();

  return {
    supabase,
    db,
    user,
    rbac,
    email,
    userName: profile?.full_name || email.split('@')[0],
    userRole: resolveUserRoleLabel(rbac),
    canManage: rbac.isAdminOrCoord,
  };
}

function escapeCsvCell(val: any): string {
  const s = String(val ?? '');
  return `"${s.replace(/"/g, '""')}"`;
}

// ── GET: LISTAR ENCUESTAS, HISTORIAL Y EXPORTACIÓN CSV ─────────────────────────
export async function GET(req: NextRequest) {
  try {
    const ctx = await getCallerIdentity(req);
    if (!ctx) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const action = searchParams.get('action') || 'list';
    const surveyIdParam = searchParams.get('survey_id');

    // Exportación directa CSV de respuestas
    if (action === 'export_csv') {
      if (!ctx.canManage) return NextResponse.json({ error: 'Acceso restringido' }, { status: 403 });
      if (!surveyIdParam) return NextResponse.json({ error: 'survey_id requerido' }, { status: 400 });

      const [{ data: survey }, { data: responses }] = await Promise.all([
        (ctx.db.from('nexus_encuestas') as any).select('*').eq('id', surveyIdParam).maybeSingle(),
        (ctx.db.from('nexus_encuesta_respuestas') as any)
          .select('*')
          .eq('survey_id', surveyIdParam)
          .order('submitted_at', { ascending: false }),
      ]);

      if (!survey) return NextResponse.json({ error: 'Encuesta no encontrada' }, { status: 404 });

      const questions: Question[] = survey.questions || [];
      const headers = ['Encuesta', 'Categoría', 'Estado', 'Correo', 'Nombre', 'Rol', 'Fecha Respuesta', ...questions.map((q, i) => `P${i + 1}: ${q.title}`)];
      const csvRows = (responses || []).map((r: ResponseRow) => [
        survey.title,
        survey.category,
        survey.status,
        r.user_email,
        r.user_name,
        r.user_role,
        r.submitted_at ? new Date(r.submitted_at).toLocaleString('es-VE') : '',
        ...questions.map((q) => r.answers?.[q.id] ?? ''),
      ]);

      const csvContent =
        '\ufeff' +
        [headers.map(escapeCsvCell).join(','), ...csvRows.map((row: any[]) => row.map(escapeCsvCell).join(','))].join('\n');

      const safeName = survey.title.toLowerCase().replace(/[^a-z0-9]+/gi, '_').slice(0, 40);
      return new NextResponse(csvContent, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="encuesta_${safeName}.csv"`,
        },
      });
    }

    const [{ data: allSurveys, error: sErr }, { data: allResponses, error: rErr }] = await Promise.all([
      (ctx.db.from('nexus_encuestas') as any).select('*').order('created_at', { ascending: false }),
      (ctx.db.from('nexus_encuesta_respuestas') as any).select('*').order('submitted_at', { ascending: false }),
    ]);
    if (sErr) throw sErr;
    if (rErr) throw rErr;

    const surveysList: SurveyRow[] = allSurveys || [];
    const responsesList: ResponseRow[] = allResponses || [];

    const visibleSurveys = surveysList
      .filter((s) => {
        if (s.status === 'deleted') return false;
        if (ctx.canManage) return true;
        if (s.is_visible === false) return false;
        return isUserTargetedBySurvey(s, ctx.rbac, ctx.email);
      })
      .map((s) => ({
        ...enrichSurvey(s, responsesList, ctx.email, ctx.canManage),
        is_targeted_to_me: isUserTargetedBySurvey(s, ctx.rbac, ctx.email),
      }));

    let historySurveys: any[] = [];
    let historyEvents: any[] = [];

    if (ctx.canManage) {
      historySurveys = surveysList.map((s) => enrichSurvey(s, responsesList, ctx.email, true));
      const { data: evData } = await (ctx.db.from('nexus_encuesta_historial') as any)
        .select('*')
        .order('created_at', { ascending: false })
        .limit(120);
      historyEvents = evData || [];
    }

    return NextResponse.json({
      success: true,
      surveys: visibleSurveys,
      history_surveys: historySurveys,
      history_events: historyEvents,
      can_manage: ctx.canManage,
      pending_count: visibleSurveys.filter(
        (s) => s.is_visible && s.status === 'active' && !s.has_responded && s.is_targeted_to_me
      ).length,
    });
  } catch (error: any) {
    console.error('Error in GET /api/encuestas:', error);
    return NextResponse.json({ error: error.message || 'Error al obtener encuestas' }, { status: 500 });
  }
}

// ── POST: RESPONDER, CREAR, TOGGLE ESTADO O RESTAURAR ──────────────────────────
export async function POST(req: NextRequest) {
  try {
    const ctx = await getCallerIdentity(req);
    if (!ctx) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const { action } = body;

    if (action === 'submit_response') {
      const { survey_id, answers } = body;
      if (!survey_id || !answers) {
        return NextResponse.json({ error: 'Faltan parámetros requeridos para responder' }, { status: 400 });
      }

      const { data: survey } = await (ctx.db.from('nexus_encuestas') as any)
        .select('*')
        .eq('id', survey_id)
        .maybeSingle();
      if (!survey || survey.status === 'deleted') {
        return NextResponse.json({ error: 'Encuesta no encontrada' }, { status: 404 });
      }
      if (survey.is_visible === false && !ctx.canManage) {
        return NextResponse.json({ error: 'Esta encuesta se encuentra oculta temporalmente.' }, { status: 400 });
      }
      if (!ctx.canManage && !isUserTargetedBySurvey(survey, ctx.rbac, ctx.email)) {
        return NextResponse.json({ error: 'Esta encuesta no está dirigida a tu perfil.' }, { status: 403 });
      }
      if (survey.status !== 'active') {
        return NextResponse.json({ error: 'Esta encuesta ya no se encuentra activa' }, { status: 400 });
      }

      const { error: upErr } = await (ctx.db.from('nexus_encuesta_respuestas') as any).upsert(
        {
          survey_id,
          user_email: ctx.email.toLowerCase(),
          user_name: ctx.userName,
          user_role: ctx.userRole,
          answers,
          submitted_at: new Date().toISOString(),
        },
        { onConflict: 'survey_id,user_email' }
      );
      if (upErr) throw upErr;

      await logHistoryEvent(ctx.db, {
        survey_id,
        survey_title: survey.title,
        evento: 'response_submitted',
        actor_email: ctx.email,
        actor_name: ctx.userName,
        detalle: `Respuesta registrada (${ctx.userRole})`,
      });

      try {
        await (ctx.db.from('nexus_notificaciones') as any).insert({
          user_id: ctx.user.id,
          user_email: ctx.email,
          titulo: 'Encuesta Registrada',
          descripcion: `Hemos recibido tu evaluación para "${survey.title}". ¡Gracias por tu participación!`,
          modulo: 'encuestas',
          tipo: 'sistema',
          prioridad: 'baja',
          estado: 'pendiente',
        });
      } catch {}

      return NextResponse.json({
        success: true,
        message: 'Tu respuesta ha sido registrada exitosamente. ¡Muchas gracias por tu retroalimentación!',
      });
    }

    if (action === 'create_survey') {
      if (!ctx.canManage) {
        return NextResponse.json({ error: 'Se requieren privilegios administrativos para crear encuestas.' }, { status: 403 });
      }
      const { title, description = '', category = 'General', questions, expires_days = 7, is_visible = true } = body;
      if (!title || !Array.isArray(questions) || questions.length === 0) {
        return NextResponse.json({ error: 'Título y al menos una pregunta son obligatorios' }, { status: 400 });
      }

      const audienceCfg = normalizeAudiencePayload(body);
      if (audienceCfg.target_audience === 'roles' && audienceCfg.target_roles.length === 0) {
        return NextResponse.json({ error: 'Selecciona al menos un rol destinatario.' }, { status: 400 });
      }
      if (audienceCfg.target_audience === 'users' && audienceCfg.target_emails.length === 0) {
        return NextResponse.json({ error: 'Selecciona al menos un usuario destinatario.' }, { status: 400 });
      }

      const cleanQuestions = questions.map((q: any, idx: number) => ({
        id: q.id || `q_${Date.now()}_${idx + 1}`,
        type: q.type || 'rating',
        title: String(q.title || `Pregunta ${idx + 1}`).trim(),
        options: Array.isArray(q.options) ? q.options : [],
        required: q.required ?? true,
      }));

      const visibleFlag = Boolean(is_visible);
      const newSurvey = {
        id: 'survey-' + Date.now(),
        title: String(title).trim(),
        description: String(description).trim(),
        category,
        target_audience: audienceCfg.target_audience,
        target_roles: audienceCfg.target_roles,
        target_emails: audienceCfg.target_emails,
        is_visible: visibleFlag,
        status: 'active',
        created_by_email: ctx.email,
        created_by_name: `${ctx.userName} (${ctx.userRole})`,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 86400000 * Math.max(1, Number(expires_days) || 7)).toISOString(),
        questions: cleanQuestions,
      };

      const { error: insErr } = await (ctx.db.from('nexus_encuestas') as any).insert(newSurvey);
      if (insErr) throw insErr;

      const audienceDetail =
        audienceCfg.target_audience === 'all'
          ? 'Todo el personal'
          : audienceCfg.target_audience === 'roles'
            ? `Roles: ${audienceCfg.target_roles.join(', ')}`
            : `Usuarios: ${audienceCfg.target_emails.length} destinatario(s)`;

      await logHistoryEvent(ctx.db, {
        survey_id: newSurvey.id,
        survey_title: newSurvey.title,
        evento: 'created',
        actor_email: ctx.email,
        actor_name: ctx.userName,
        detalle: `Sondeo creado (${cleanQuestions.length} preguntas, ${visibleFlag ? 'Visible' : 'Oculta'}, ${audienceDetail})`,
        snapshot: newSurvey,
      });

      if (visibleFlag) {
        try {
          if (audienceCfg.target_audience === 'users' && audienceCfg.target_emails.length > 0) {
            await (ctx.db.from('nexus_notificaciones') as any).insert(
              audienceCfg.target_emails.map((em) => ({
                user_id: null,
                user_email: em,
                titulo: `Nueva Encuesta: ${newSurvey.title}`,
                descripcion: `Tienes una encuesta dirigida a ti publicada por ${ctx.userName}.`,
                modulo: 'encuestas',
                tipo: 'aviso',
                prioridad: 'media',
                estado: 'pendiente',
              }))
            );
          } else if (audienceCfg.target_audience === 'all') {
            await (ctx.db.from('nexus_notificaciones') as any).insert({
              user_id: null,
              user_email: 'global@impress.com',
              titulo: `Nueva Encuesta: ${newSurvey.title}`,
              descripcion: `Se ha publicado un nuevo sondeo institucional por ${ctx.userName}.`,
              modulo: 'encuestas',
              tipo: 'aviso',
              prioridad: 'media',
              estado: 'pendiente',
            });
          }
        } catch {}
      }

      return NextResponse.json({
        success: true,
        message: visibleFlag
          ? 'Encuesta creada y publicada exitosamente.'
          : 'Encuesta guardada en modo OCULTA. Puedes activarla cuando desees mostrarla.',
        survey: newSurvey,
      });
    }

    if (action === 'toggle_visibility') {
      if (!ctx.canManage) return NextResponse.json({ error: 'Acceso denegado' }, { status: 403 });
      const { survey_id, is_visible } = body;
      const { data: survey } = await (ctx.db.from('nexus_encuestas') as any).select('*').eq('id', survey_id).maybeSingle();
      if (!survey) return NextResponse.json({ error: 'Encuesta no encontrada' }, { status: 404 });

      const nextVisible = is_visible !== undefined ? Boolean(is_visible) : survey.is_visible === false;
      const { error } = await (ctx.db.from('nexus_encuestas') as any)
        .update({ is_visible: nextVisible, updated_at: new Date().toISOString() })
        .eq('id', survey_id);
      if (error) throw error;

      await logHistoryEvent(ctx.db, {
        survey_id,
        survey_title: survey.title,
        evento: nextVisible ? 'shown' : 'hidden',
        actor_email: ctx.email,
        actor_name: ctx.userName,
        detalle: nextVisible
          ? 'Encuesta activada / visible para los destinatarios configurados'
          : 'Encuesta ocultada / desactivada para los usuarios',
      });

      return NextResponse.json({
        success: true,
        is_visible: nextVisible,
        message: nextVisible
          ? `Encuesta "${survey.title}" ahora está VISIBLE (Activada).`
          : `Encuesta "${survey.title}" ahora está OCULTA (Desactivada).`,
      });
    }

    if (action === 'toggle_status') {
      if (!ctx.canManage) return NextResponse.json({ error: 'Acceso denegado' }, { status: 403 });
      const { survey_id } = body;
      const { data: survey } = await (ctx.db.from('nexus_encuestas') as any).select('*').eq('id', survey_id).maybeSingle();
      if (!survey) return NextResponse.json({ error: 'Encuesta no encontrada' }, { status: 404 });

      const nextStatus = survey.status === 'active' ? 'closed' : 'active';
      const { error } = await (ctx.db.from('nexus_encuestas') as any)
        .update({ status: nextStatus, updated_at: new Date().toISOString() })
        .eq('id', survey_id);
      if (error) throw error;

      await logHistoryEvent(ctx.db, {
        survey_id,
        survey_title: survey.title,
        evento: nextStatus === 'closed' ? 'closed' : 'reopened',
        actor_email: ctx.email,
        actor_name: ctx.userName,
        detalle: `Estado cambiado a ${nextStatus === 'active' ? 'Activa' : 'Cerrada'}`,
      });

      return NextResponse.json({
        success: true,
        message: `La encuesta ahora se encuentra ${nextStatus === 'active' ? 'Activa' : 'Cerrada'}.`,
        status: nextStatus,
      });
    }

    if (action === 'restore_survey') {
      if (!ctx.canManage) return NextResponse.json({ error: 'Acceso denegado' }, { status: 403 });
      const { survey_id, target_status = 'closed' } = body;
      const { data: survey } = await (ctx.db.from('nexus_encuestas') as any).select('*').eq('id', survey_id).maybeSingle();
      if (!survey) return NextResponse.json({ error: 'Encuesta no encontrada' }, { status: 404 });

      const restoredStatus = target_status === 'active' ? 'active' : 'closed';
      const { error } = await (ctx.db.from('nexus_encuestas') as any)
        .update({ status: restoredStatus, deleted_at: null, deleted_by: null, updated_at: new Date().toISOString() })
        .eq('id', survey_id);
      if (error) throw error;

      await logHistoryEvent(ctx.db, {
        survey_id,
        survey_title: survey.title,
        evento: 'restored',
        actor_email: ctx.email,
        actor_name: ctx.userName,
        detalle: `Encuesta restaurada desde historial como ${restoredStatus === 'active' ? 'Activa' : 'Cerrada'}`,
      });

      return NextResponse.json({ success: true, message: 'Encuesta restaurada del historial.' });
    }

    return NextResponse.json({ error: 'Acción no reconocida' }, { status: 400 });
  } catch (error: any) {
    console.error('Error in POST /api/encuestas:', error);
    return NextResponse.json({ error: error.message || 'Error en servidor' }, { status: 500 });
  }
}

// ── PATCH: EDITAR ENCUESTA EXISTENTE ───────────────────────────────────────────
export async function PATCH(req: NextRequest) {
  try {
    const ctx = await getCallerIdentity(req);
    if (!ctx) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
    if (!ctx.canManage) return NextResponse.json({ error: 'Acceso denegado' }, { status: 403 });

    const body = await req.json().catch(() => ({}));
    const { survey_id, title, description, category, expires_days, status, is_visible, questions } = body;
    if (!survey_id || !title || !Array.isArray(questions) || questions.length === 0) {
      return NextResponse.json({ error: 'survey_id, título y preguntas son requeridos' }, { status: 400 });
    }

    const { data: existing } = await (ctx.db.from('nexus_encuestas') as any).select('*').eq('id', survey_id).maybeSingle();
    if (!existing) return NextResponse.json({ error: 'Encuesta no encontrada' }, { status: 404 });

    const audienceCfg = normalizeAudiencePayload(body, existing);
    if (audienceCfg.target_audience === 'roles' && audienceCfg.target_roles.length === 0) {
      return NextResponse.json({ error: 'Selecciona al menos un rol destinatario.' }, { status: 400 });
    }
    if (audienceCfg.target_audience === 'users' && audienceCfg.target_emails.length === 0) {
      return NextResponse.json({ error: 'Selecciona al menos un usuario destinatario.' }, { status: 400 });
    }

    const cleanQuestions = questions.map((q: any, idx: number) => ({
      id: q.id || `q_${Date.now()}_${idx + 1}`,
      type: q.type || 'rating',
      title: String(q.title || `Pregunta ${idx + 1}`).trim(),
      options: Array.isArray(q.options) ? q.options : [],
      required: q.required ?? true,
    }));

    const updatePayload: any = {
      title: String(title).trim(),
      description: String(description || '').trim(),
      category: category || existing.category,
      target_audience: audienceCfg.target_audience,
      target_roles: audienceCfg.target_roles,
      target_emails: audienceCfg.target_emails,
      is_visible: is_visible !== undefined ? Boolean(is_visible) : existing.is_visible !== false,
      status: status && ['active', 'closed'].includes(status) ? status : existing.status,
      questions: cleanQuestions,
      updated_at: new Date().toISOString(),
    };
    if (expires_days !== undefined && Number(expires_days) > 0) {
      updatePayload.expires_at = new Date(Date.now() + 86400000 * Number(expires_days)).toISOString();
    }

    const { data: updated, error } = await (ctx.db.from('nexus_encuestas') as any)
      .update(updatePayload)
      .eq('id', survey_id)
      .select()
      .single();
    if (error) throw error;

    await logHistoryEvent(ctx.db, {
      survey_id,
      survey_title: updated.title,
      evento: 'edited',
      actor_email: ctx.email,
      actor_name: ctx.userName,
      detalle: `Encuesta actualizada (${cleanQuestions.length} preguntas)`,
      snapshot: updated,
    });

    return NextResponse.json({ success: true, message: 'Encuesta actualizada correctamente.', survey: updated });
  } catch (error: any) {
    console.error('Error in PATCH /api/encuestas:', error);
    return NextResponse.json({ error: error.message || 'Error editando encuesta' }, { status: 500 });
  }
}

// ── DELETE: BORRAR (ARCHIVAR O PURGAR DEFINITIVO) ENCUESTA ────────────────────
export async function DELETE(req: NextRequest) {
  try {
    const ctx = await getCallerIdentity(req);
    if (!ctx) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
    if (!ctx.canManage) return NextResponse.json({ error: 'Acceso denegado' }, { status: 403 });

    const { searchParams } = new URL(req.url);
    const body = await req.json().catch(() => ({}));
    const surveyId = searchParams.get('survey_id') || body.survey_id;
    const permanent = searchParams.get('permanent') === 'true' || body.permanent === true;

    if (!surveyId) return NextResponse.json({ error: 'survey_id requerido' }, { status: 400 });

    const { data: existing } = await (ctx.db.from('nexus_encuestas') as any).select('*').eq('id', surveyId).maybeSingle();
    if (!existing) return NextResponse.json({ error: 'Encuesta no encontrada' }, { status: 404 });

    if (permanent) {
      const { error } = await (ctx.db.from('nexus_encuestas') as any).delete().eq('id', surveyId);
      if (error) throw error;

      await logHistoryEvent(ctx.db, {
        survey_id: surveyId,
        survey_title: existing.title,
        evento: 'purged',
        actor_email: ctx.email,
        actor_name: ctx.userName,
        detalle: 'Encuesta y respuestas eliminadas definitivamente',
        snapshot: existing,
      });

      return NextResponse.json({ success: true, message: 'Encuesta eliminada definitivamente del sistema.' });
    }

    const { error } = await (ctx.db.from('nexus_encuestas') as any)
      .update({
        status: 'deleted',
        deleted_at: new Date().toISOString(),
        deleted_by: ctx.email,
        updated_at: new Date().toISOString(),
      })
      .eq('id', surveyId);
    if (error) throw error;

    await logHistoryEvent(ctx.db, {
      survey_id: surveyId,
      survey_title: existing.title,
      evento: 'deleted',
      actor_email: ctx.email,
      actor_name: ctx.userName,
      detalle: 'Encuesta borrada y movida al archivo histórico (respuestas conservadas)',
      snapshot: existing,
    });

    return NextResponse.json({
      success: true,
      message: 'Encuesta eliminada. Sus respuestas y registro siguen disponibles en el Historial.',
    });
  } catch (error: any) {
    console.error('Error in DELETE /api/encuestas:', error);
    return NextResponse.json({ error: error.message || 'Error eliminando encuesta' }, { status: 500 });
  }
}
