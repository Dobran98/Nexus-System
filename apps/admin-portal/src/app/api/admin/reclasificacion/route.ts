import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@intranet/auth/server';
import { getUserRbacContext, checkModuleAccessAsync } from '@/lib/rbac';

export const dynamic = 'force-dynamic';

const DEFAULT_SCHEMA = {
  niveles: ['Rama / Área', 'Categoría', 'Subcategoría'],
  estados: ['Solucionado', 'En Proceso', 'Pendiente', 'Reintento', 'Incidencia', 'No Aplica', 'Duplicado'],
  camposNormales: [
    {
      nombre: 'tipo_accion',
      label: 'Tipo de Acción',
      tipo: 'lista',
      opciones: ['Visita', 'Inspección Técnica', 'Traslado', 'Operativo', 'Vehículo Especializado', 'Herramientas', 'Atención Telefónica', 'Desestimar'],
      requerido: false,
    },
    {
      nombre: 'institucion_responsable',
      label: 'Institución / Ente Competente',
      tipo: 'texto',
      opciones: [],
      requerido: false,
    },
  ],
  matriz: [],
};

async function getCascadeSchema(supabase: any) {
  const { data } = await (supabase
    .from('reclasificacion_config')
    .select('payload')
    .eq('config_key', 'cascade_schema')
    .maybeSingle() as any);
  return data?.payload || DEFAULT_SCHEMA;
}

function getOperatorTokens(user: any): string[] {
  const email = String(user.email || '').toLowerCase();
  const handle = email.split('@')[0];
  const fullName = String(user.user_metadata?.full_name || '').trim();
  return [email, handle, fullName].filter(Boolean);
}

export async function GET(request: NextRequest) {
  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const rbac = await getUserRbacContext(supabase, user);
    const access = await checkModuleAccessAsync('reclasificacion', rbac, supabase);
    if (!access.allowed) {
      return NextResponse.json({ error: 'Módulo Reclasificación restringido o en mantenimiento.' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const action = searchParams.get('action') || 'my_queue';
    const loteIdParam = searchParams.get('lote_id');

    // ── 1. RESUMEN EJECUTIVO, KPIs HUB & SPOKE, EQUIPO Y RECOMENDACIÓN ──
    if (action === 'summary') {
      const [{ data: lotes, error: lotesError }, { data: equipo }, schema, { data: cortes }] = await Promise.all([
        supabase.from('reclasificacion_lotes').select('*').order('created_at', { ascending: false }) as any,
        supabase.from('reclasificacion_equipo').select('*').order('orden', { ascending: true }).order('nombre', { ascending: true }) as any,
        getCascadeSchema(supabase),
        supabase.from('reclasificacion_cortes').select('*').order('created_at', { ascending: false }).limit(10) as any,
      ]);
      if (lotesError) throw lotesError;

      const activeLoteId = loteIdParam || (lotes && lotes[0]?.id) || null;
      let regQuery = supabase
        .from('reclasificacion_registros')
        .select('id, lote_id, asignado_a_usuario, clasificado_por, estado_revision, consolidado, revision_coordinador, clasificado_en');
      if (activeLoteId) regQuery = regQuery.eq('lote_id', activeLoteId);

      const { data: rows } = await (regQuery as any);
      const allRows = rows || [];
      const todayPrefix = new Date().toISOString().slice(0, 10);

      let sinAsignar = 0;
      let enBandejas = 0;
      let listosCorte = 0;
      let consolidados = 0;
      let revisionesPendientes = 0;
      const operatorMap: Record<string, { total: number; verificado: number; pendiente: number; consolidado: number; hoy: number }> = {};

      for (const r of allRows) {
        const isDone = r.estado_revision === 'verificado' || r.estado_revision === 'corregido' || r.estado_revision === 'descartado';
        if (r.consolidado) {
          consolidados++;
          if (!r.revision_coordinador || r.revision_coordinador === 'Pendiente') {
            revisionesPendientes++;
          }
        } else if (!r.asignado_a_usuario) {
          sinAsignar++;
        } else if (isDone) {
          listosCorte++;
        } else {
          enBandejas++;
        }

        const opKey = String(r.asignado_a_usuario || 'Sin Asignar').toLowerCase();
        if (!operatorMap[opKey]) {
          operatorMap[opKey] = { total: 0, verificado: 0, pendiente: 0, consolidado: 0, hoy: 0 };
        }
        operatorMap[opKey].total++;
        if (isDone) {
          operatorMap[opKey].verificado++;
          if (String(r.clasificado_en || '').startsWith(todayPrefix)) {
            operatorMap[opKey].hoy++;
          }
        } else {
          operatorMap[opKey].pendiente++;
        }
        if (r.consolidado) operatorMap[opKey].consolidado++;
      }

      const enrichedEquipo = (equipo || []).map((m: any) => {
        const keys = [m.usuario, m.email, m.nombre].map((k) => String(k || '').toLowerCase()).filter(Boolean);
        let pendientes = 0;
        let verificados = 0;
        let consolidadosOp = 0;
        let hoy = 0;
        for (const [k, st] of Object.entries(operatorMap)) {
          if (keys.some((t) => k === t || k.split('@')[0] === t)) {
            pendientes += st.pendiente;
            verificados += st.verificado;
            consolidadosOp += st.consolidado;
            hoy += st.hoy;
          }
        }
        return {
          ...m,
          pendientes,
          verificados,
          consolidados: consolidadosOp,
          analizados_hoy: hoy,
        };
      });

      const activosHoy = enrichedEquipo.filter((e: any) => e.activo_hoy).length;
      const necesitanRecarga = enrichedEquipo.filter((e: any) => e.activo_hoy && e.pendientes <= 3).length;

      // Motor de recomendación inteligente (equivalente a Sidebar.html KPI recoBanner)
      let recommendation = {
        icon: '✅',
        title: 'Operación al día',
        detail: 'No hay acciones críticas pendientes en este lote.',
        actionKey: 'none',
      };
      if (revisionesPendientes > 0) {
        recommendation = {
          icon: '🔍',
          title: `${revisionesPendientes} revisiones de coordinador pendientes`,
          detail: 'Audita los casos consolidados: aprueba, devuelve o rectifica cruzado.',
          actionKey: 'revisiones',
        };
      } else if (listosCorte >= 5) {
        recommendation = {
          icon: '📊',
          title: `${listosCorte} casos listos para Corte y Consolidación`,
          detail: 'Consolida el trabajo terminado y recarga automáticamente bandejas vacías.',
          actionKey: 'corte',
        };
      } else if (sinAsignar > 0 && activosHoy > 0 && (enBandejas === 0 || necesitanRecarga > 0)) {
        recommendation = {
          icon: '🚀',
          title: `${necesitanRecarga || activosHoy} analistas listos para asignación`,
          detail: `Hay ${sinAsignar} registros sin asignar disponibles en la base maestra.`,
          actionKey: 'distribuir',
        };
      }

      const leaderboard = Object.entries(operatorMap)
        .filter(([op]) => op !== 'sin asignar')
        .map(([operator, stats]) => ({
          operator,
          total: stats.total,
          verificado: stats.verificado,
          pendiente: stats.pendiente,
          consolidado: stats.consolidado,
          pct: stats.total > 0 ? Math.round((stats.verificado / stats.total) * 100) : 0,
        }))
        .sort((a, b) => b.verificado - a.verificado);

      const totalGlobal = allRows.length;
      const totalHechos = listosCorte + consolidados;

      return NextResponse.json({
        success: true,
        activeLoteId,
        lotes: lotes || [],
        totals: {
          total: totalGlobal,
          sin_asignar: sinAsignar,
          en_bandejas: enBandejas,
          listos_corte: listosCorte,
          consolidados,
          verificados: totalHechos,
          pendientes: sinAsignar + enBandejas,
          revisiones_pendientes: revisionesPendientes,
          activos_hoy: activosHoy,
          pctGlobal: totalGlobal > 0 ? Math.round((totalHechos / totalGlobal) * 100) : 0,
        },
        recommendation,
        equipo: enrichedEquipo,
        leaderboard,
        cortes: cortes || [],
        schema,
      });
    }

    // ── 2. MI BANDEJA DE TRABAJO ────────────────────────────────────────────
    if (action === 'my_queue') {
      const tokens = getOperatorTokens(user).map((t) => t.toLowerCase());
      const canViewAll = rbac.isSupervisorOrAbove || rbac.isAdminOrCoord || rbac.isFundadorDev;
      const showAll = searchParams.get('scope') === 'all' && canViewAll;

      let query = supabase.from('reclasificacion_registros').select('*').eq('consolidado', false);
      if (loteIdParam) query = query.eq('lote_id', loteIdParam);

      if (!showAll) {
        const orClauses = tokens
          .map((t) => t.replace(/["\\,()]/g, '').trim())
          .filter(Boolean)
          .map((t) => `asignado_a_usuario.ilike."${t}"`)
          .join(',');
        if (orClauses) query = query.or(orClauses);
      }

      query = query.order('estado_revision', { ascending: true }).order('id', { ascending: true }).limit(100);
      const { data: records, error: recError } = await (query as any);
      if (recError) throw recError;

      // Si no tiene registros asignados y tiene privilegio de coordinación, mostrar pendientes abiertos
      let finalRecords = records || [];
      if (finalRecords.length === 0 && canViewAll) {
        let fallbackQ = supabase
          .from('reclasificacion_registros')
          .select('*')
          .eq('consolidado', false)
          .order('id', { ascending: true })
          .limit(60);
        if (loteIdParam) fallbackQ = fallbackQ.eq('lote_id', loteIdParam);
        const { data: allOpen } = await (fallbackQ as any);
        finalRecords = allOpen || [];
      }

      const [schema, { data: lotes }] = await Promise.all([
        getCascadeSchema(supabase),
        supabase.from('reclasificacion_lotes').select('*').order('created_at', { ascending: false }) as any,
      ]);

      return NextResponse.json({
        success: true,
        records: finalRecords,
        count: finalRecords.length,
        lotes: lotes || [],
        schema,
        canCoordinate: rbac.isSupervisorOrAbove,
      });
    }

    // 3. Consulta general paginada con filtros
    // ── 3. REVISIONES PENDIENTES (QA COORDINADOR) ───────────────────────────
    if (action === 'revisiones') {
      if (!rbac.isSupervisorOrAbove) {
        return NextResponse.json({ error: 'Acceso restringido' }, { status: 403 });
      }
      let query = supabase
        .from('reclasificacion_registros')
        .select('*')
        .eq('consolidado', true)
        .or('revision_coordinador.is.null,revision_coordinador.eq.Pendiente')
        .order('clasificado_en', { ascending: false })
        .limit(100);
      if (loteIdParam) query = query.eq('lote_id', loteIdParam);

      const { data, error } = await (query as any);
      if (error) throw error;
      return NextResponse.json({ success: true, records: data || [] });
    }

    // ── 4. INTELIGENCIA & DESEMPEÑO DE ANALISTAS (ADAPTADO DE obtenerAnalisisDesempeno) ──
    if (action === 'desempeno') {
      const dias = Math.min(180, Math.max(1, parseInt(searchParams.get('dias') || '30', 10)));
      const desdeIso = new Date(Date.now() - dias * 24 * 60 * 60 * 1000).toISOString();

      const { data: eventos, error } = await (supabase
        .from('reclasificacion_eventos')
        .select('*')
        .gte('created_at', desdeIso)
        .order('created_at', { ascending: true })
        .limit(5000) as any);
      if (error) throw error;

      const byAnalyst: Record<string, any> = {};
      const diarioMap: Record<string, { fecha: string; analizados: number; cortes: number; devueltos: number; rectificados: number }> = {};

      for (const e of eventos || []) {
        const analista = e.analista || 'Sistema';
        if (!byAnalyst[analista]) {
          byAnalyst[analista] = {
            analista,
            celula: e.celula || 'General',
            asignados: 0,
            analizados: 0,
            reintentos: 0,
            incidencias: 0,
            devueltos: 0,
            rectificados: 0,
            aprobados: 0,
            cortes: 0,
          };
        }
        const b = byAnalyst[analista];
        const dia = String(e.created_at || '').slice(0, 10);
        if (dia && !diarioMap[dia]) {
          diarioMap[dia] = { fecha: dia, analizados: 0, cortes: 0, devueltos: 0, rectificados: 0 };
        }

        if (e.evento === 'asignado' || e.evento === 'reasignado') b.asignados++;
        if (e.evento === 'analizado') {
          b.analizados++;
          if (dia) diarioMap[dia].analizados++;
        }
        if (e.evento === 'reintento') b.reintentos++;
        if (e.evento === 'incidencia') b.incidencias++;
        if (e.evento === 'devuelto') {
          b.devueltos++;
          if (dia) diarioMap[dia].devueltos++;
        }
        if (e.evento === 'rectificado') {
          b.rectificados++;
          if (dia) diarioMap[dia].rectificados++;
        }
        if (e.evento === 'aprobado') b.aprobados++;
        if (e.evento === 'corte') {
          b.cortes++;
          if (dia) diarioMap[dia].cortes++;
        }
      }

      const analistas = Object.values(byAnalyst)
        .filter((a: any) => a.analista !== 'Sistema' && a.analista !== 'Coordinación')
        .map((a: any) => {
          const revisados = a.aprobados + a.devueltos + a.rectificados;
          const calidadPct = revisados > 0 ? Math.round((a.aprobados / revisados) * 100) : 100;
          return { ...a, calidadPct };
        })
        .sort((a: any, b: any) => b.analizados - a.analizados);

      return NextResponse.json({
        success: true,
        dias,
        totalEventos: (eventos || []).length,
        analistas,
        diario: Object.values(diarioMap).sort((a, b) => a.fecha.localeCompare(b.fecha)),
      });
    }

    // ── 5. EXPORTAR CONSOLIDADO CSV / DIAGNÓSTICO ───────────────────────────
    if (action === 'export') {
      let query = supabase.from('reclasificacion_registros').select('*').order('id', { ascending: true });
      if (loteIdParam) query = query.eq('lote_id', loteIdParam);
      const onlyConsolidated = searchParams.get('only_consolidated') === 'true';
      if (onlyConsolidated) query = query.eq('consolidado', true);
      const { data, error } = await (query as any);
      if (error) throw error;
      return NextResponse.json({ success: true, rows: data || [] });
    }

    // ── 6. CONSULTA GENERAL PAGINADA ────────────────────────────────────────
    const page = parseInt(searchParams.get('page') || '1', 10);
    const limit = parseInt(searchParams.get('limit') || '25', 10);
    const offset = (page - 1) * limit;

    let allQuery = supabase.from('reclasificacion_registros').select('*', { count: 'exact' });
    const filterLote = loteIdParam || searchParams.get('lote_id');
    const filterEstado = searchParams.get('estado');
    const filterRevision = searchParams.get('revision');

    if (filterLote) allQuery = allQuery.eq('lote_id', filterLote);
    if (filterEstado) allQuery = allQuery.eq('estado_geo', filterEstado);
    if (filterRevision) allQuery = allQuery.eq('estado_revision', filterRevision);

    allQuery = allQuery.range(offset, offset + limit - 1).order('id', { ascending: true });

    const { data: listData, count: totalCount, error: listError } = await (allQuery as any);
    if (listError) throw listError;

    return NextResponse.json({
      success: true,
      data: listData || [],
      pagination: { page, limit, total: totalCount || 0, pages: totalCount ? Math.ceil(totalCount / limit) : 1 },
    });

  } catch (err: any) {
    console.error('Reclasificacion GET error:', err);
    return NextResponse.json({ error: err.message || 'Error interno del servidor' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const rbac = await getUserRbacContext(supabase, user);
    const access = await checkModuleAccessAsync('reclasificacion', rbac, supabase);
    if (!access.allowed) {
      return NextResponse.json({ error: 'Módulo Reclasificación restringido o en mantenimiento.' }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    const { action } = body;
    const callerEmail = user.email || 'operador';

    // Repartir automáticamente registros de un lote entre una lista de operadores
    // ── A. DISTRIBUIR / RECARGAR BANDEJAS INTELIGENTE (HUB & SPOKE) ─────────
    if (action === 'distribuir') {
      if (!rbac.isSupervisorOrAbove) {
        return NextResponse.json({ error: 'Solo Supervisores o Coordinadores pueden distribuir lotes.' }, { status: 403 });
      }
      const { lote_id } = body;
      if (!lote_id) return NextResponse.json({ error: 'lote_id requerido' }, { status: 400 });

      const { data: equipo } = await (supabase
        .from('reclasificacion_equipo')
        .select('*')
        .eq('activo_hoy', true)
        .order('orden', { ascending: true }) as any);

      if (!equipo || equipo.length === 0) {
        return NextResponse.json({ success: false, error: 'No hay analistas marcados como Activos Hoy en el equipo.' }, { status: 400 });
      }

      const { data: openRows } = await (supabase
        .from('reclasificacion_registros')
        .select('id, correlativo, asignado_a_usuario, estado_revision')
        .eq('lote_id', lote_id)
        .eq('consolidado', false) as any);

      const pool: any[] = [];
      const currentPendByAnalyst: Record<string, number> = {};

      for (const r of openRows || []) {
        if (!r.asignado_a_usuario) {
          pool.push(r);
        } else if (r.estado_revision === 'pendiente') {
          const k = String(r.asignado_a_usuario).toLowerCase();
          currentPendByAnalyst[k] = (currentPendByAnalyst[k] || 0) + 1;
        }
      }

      if (pool.length === 0) {
        return NextResponse.json({ success: true, assigned_count: 0, message: 'No quedan registros sin asignar en este lote.' });
      }

      let cursor = 0;
      let totalAssigned = 0;
      const eventos: any[] = [];

      for (const member of equipo) {
        if (cursor >= pool.length) break;
        const targetKey = (member.email || member.usuario).toLowerCase();
        const pend = currentPendByAnalyst[targetKey] || currentPendByAnalyst[member.usuario.toLowerCase()] || 0;
        const quota = pend === 0 ? (member.lote_inicial || 30) : Math.max(0, (member.lote_recarga || 15) - pend);
        if (quota <= 0) continue;

        const slice = pool.slice(cursor, cursor + quota);
        cursor += slice.length;
        if (slice.length === 0) continue;

        const ids = slice.map((s) => s.id);
        await ((supabase.from('reclasificacion_registros') as any)
          .update({
            asignado_a_usuario: member.email || member.usuario,
            asignado_celula: member.celula,
            asignado_en: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .in('id', ids));

        totalAssigned += ids.length;
        slice.forEach((s) => {
          eventos.push({
            lote_id,
            registro_id: s.id,
            id_registro_txt: s.correlativo || String(s.id),
            analista: member.usuario,
            celula: member.celula,
            evento: 'asignado',
            estado: 'Pendiente',
            nota: `Carga automática (${ids.length} filas)`,
            origen: 'distribuir',
          });
        });
      }

      if (eventos.length > 0) {
        await (supabase.from('reclasificacion_eventos') as any).insert(eventos);
      }

      return NextResponse.json({
        success: true,
        assigned_count: totalAssigned,
        message: `Se asignaron ${totalAssigned} registros a analistas activos según sus cuotas.`,
      });
    }

    // ── B. EJECUTAR CORTE Y CONSOLIDACIÓN ───────────────────────────────────
    if (action === 'corte') {
      if (!rbac.isSupervisorOrAbove) {
        return NextResponse.json({ error: 'Acceso restringido' }, { status: 403 });
      }
      const { lote_id } = body;
      if (!lote_id) return NextResponse.json({ error: 'lote_id requerido' }, { status: 400 });

      const { data: listos } = await (supabase
        .from('reclasificacion_registros')
        .select('id, correlativo, asignado_a_usuario, asignado_celula, clasificado_por, estado_revision')
        .eq('lote_id', lote_id)
        .eq('consolidado', false)
        .in('estado_revision', ['verificado', 'corregido', 'descartado']) as any);

      const rows = listos || [];
      if (rows.length === 0) {
        return NextResponse.json({ success: true, consolidated_count: 0, message: 'No hay registros terminados listos para consolidar.' });
      }

      const ids = rows.map((r: any) => r.id);
      const corteId = crypto.randomUUID();
      await ((supabase.from('reclasificacion_registros') as any)
        .update({
          consolidado: true,
          corte_id: corteId,
          revision_coordinador: 'Pendiente',
          updated_at: new Date().toISOString(),
        })
        .in('id', ids));

      await (supabase.from('reclasificacion_cortes') as any).insert({
        id: corteId,
        lote_id,
        ejecutado_por: callerEmail,
        total_consolidados: ids.length,
        detalle: { estados: rows.map((r: any) => r.estado_revision) },
      });

      const { count } = await (supabase
        .from('reclasificacion_registros')
        .select('*', { count: 'exact', head: true })
        .eq('lote_id', lote_id)
        .in('estado_revision', ['verificado', 'corregido', 'descartado']) as any);

      await ((supabase.from('reclasificacion_lotes') as any)
        .update({ total_reclasificados: count || ids.length, updated_at: new Date().toISOString() })
        .eq('id', lote_id));

      await (supabase.from('reclasificacion_eventos') as any).insert(
        rows.map((r: any) => ({
          lote_id,
          registro_id: r.id,
          id_registro_txt: r.correlativo || String(r.id),
          analista: r.clasificado_por || r.asignado_a_usuario || callerEmail,
          celula: r.asignado_celula || 'General',
          evento: 'corte',
          estado: r.estado_revision,
          nota: 'Consolidado en corte oficial',
          origen: 'corte',
        }))
      );

      return NextResponse.json({
        success: true,
        consolidated_count: ids.length,
        message: `Corte ejecutado: ${ids.length} casos consolidados correctamente.`,
      });
    }

    // ── C. PROCESAR REVISIÓN DE COORDINADOR (APROBAR / DEVOLVER / RECTIFICAR) ─
    if (action === 'procesar_revision') {
      if (!rbac.isSupervisorOrAbove) {
        return NextResponse.json({ error: 'Acceso restringido' }, { status: 403 });
      }
      const { registro_id, decision, nota = '', target_analyst } = body;
      if (!registro_id || !decision) {
        return NextResponse.json({ error: 'registro_id y decision requeridos' }, { status: 400 });
      }

      const { data: reg } = await (supabase
        .from('reclasificacion_registros')
        .select('*')
        .eq('id', registro_id)
        .maybeSingle() as any);
      if (!reg) return NextResponse.json({ error: 'Registro no encontrado' }, { status: 404 });

      const analistaOrig = reg.clasificado_por || reg.asignado_a_usuario || 'analista';

      if (decision === 'Aprobado') {
        await ((supabase.from('reclasificacion_registros') as any)
          .update({
            revision_coordinador: 'Aprobado',
            revision_nota: nota || 'Validado por coordinación',
            updated_at: new Date().toISOString(),
          })
          .eq('id', registro_id));

        await (supabase.from('reclasificacion_eventos') as any).insert({
          lote_id: reg.lote_id,
          registro_id: reg.id,
          id_registro_txt: reg.correlativo || String(reg.id),
          analista: analistaOrig,
          celula: reg.asignado_celula || 'General',
          evento: 'aprobado',
          estado: 'Aprobado',
          nota: nota || 'Revisión aprobada',
          origen: 'revision',
        });
      } else if (decision === 'Devolver al Mismo') {
        await ((supabase.from('reclasificacion_registros') as any)
          .update({
            consolidado: false,
            estado_revision: 'pendiente',
            revision_coordinador: 'Devuelto',
            revision_nota: nota || 'Devuelto para corrección',
            observaciones: `[DEVUELTO QA: ${nota || 'Revisar clasificación'}] ${reg.observaciones || ''}`.trim(),
            updated_at: new Date().toISOString(),
          })
          .eq('id', registro_id));

        await (supabase.from('reclasificacion_eventos') as any).insert({
          lote_id: reg.lote_id,
          registro_id: reg.id,
          id_registro_txt: reg.correlativo || String(reg.id),
          analista: analistaOrig,
          celula: reg.asignado_celula || 'General',
          evento: 'devuelto',
          estado: 'Pendiente',
          nota: nota || 'Devuelto al mismo analista',
          origen: 'revision',
        });
      } else if (decision === 'Rectificar') {
        let nuevoAnalista = target_analyst;
        if (!nuevoAnalista) {
          const { data: eq } = await (supabase.from('reclasificacion_equipo').select('usuario, email').eq('activo_hoy', true) as any);
          const candidate = (eq || []).find((m: any) => (m.email || m.usuario) !== analistaOrig && m.usuario !== analistaOrig);
          nuevoAnalista = candidate ? (candidate.email || candidate.usuario) : null;
        }
        await ((supabase.from('reclasificacion_registros') as any)
          .update({
            consolidado: false,
            estado_revision: 'pendiente',
            asignado_a_usuario: nuevoAnalista,
            revision_coordinador: 'Rectificar',
            revision_nota: nota || 'Rectificación cruzada',
            observaciones: `[RECTIFICACIÓN CRUZADA: ${nota || 'Validar caso'}] ${reg.observaciones || ''}`.trim(),
            updated_at: new Date().toISOString(),
          })
          .eq('id', registro_id));

        await (supabase.from('reclasificacion_eventos') as any).insert({
          lote_id: reg.lote_id,
          registro_id: reg.id,
          id_registro_txt: reg.correlativo || String(reg.id),
          analista: analistaOrig,
          celula: reg.asignado_celula || 'General',
          evento: 'rectificado',
          estado: 'Rectificado',
          nota: `Reasignado a ${nuevoAnalista || 'pool sin asignar'}`,
          origen: 'revision',
        });
      }

      return NextResponse.json({ success: true, message: `Decisión "${decision}" aplicada al caso #${registro_id}.` });
    }

    // ── D. RETIRAR PENDIENTES DE ANALISTA ───────────────────────────────────
    if (action === 'retirar_pendientes') {
      if (!rbac.isSupervisorOrAbove) return NextResponse.json({ error: 'Acceso restringido' }, { status: 403 });
      const { lote_id, analista, email, desactivar_hoy = false } = body;
      const keys = [analista, email].filter(Boolean);
      if (keys.length === 0) return NextResponse.json({ error: 'Identificador de analista requerido' }, { status: 400 });

      let q = (supabase.from('reclasificacion_registros') as any)
        .update({ asignado_a_usuario: null, asignado_en: null, updated_at: new Date().toISOString() })
        .eq('estado_revision', 'pendiente')
        .eq('consolidado', false);
      if (lote_id) q = q.eq('lote_id', lote_id);
      q = q.in('asignado_a_usuario', keys);

      const { data: retired, error } = await q.select('id');
      if (error) throw error;

      if (desactivar_hoy && analista) {
        await ((supabase.from('reclasificacion_equipo') as any)
          .update({ activo_hoy: false, updated_at: new Date().toISOString() })
          .eq('usuario', analista));
      }

      return NextResponse.json({
        success: true,
        retired_count: (retired || []).length,
        message: `Se retiraron ${(retired || []).length} pendientes al pool disponible.`,
      });
    }

    // ── E. GESTIÓN DE EQUIPO HUB & SPOKE ────────────────────────────────────
    if (action === 'guardar_analista') {
      if (!rbac.isSupervisorOrAbove) return NextResponse.json({ error: 'Acceso restringido' }, { status: 403 });
      const { id, usuario, nombre, email, celula = 'CELULA_1', activo_hoy = true, lote_inicial = 30, lote_recarga = 15 } = body;
      if (!usuario || !nombre) return NextResponse.json({ error: 'Usuario y nombre requeridos' }, { status: 400 });

      const cleanUser = String(usuario).trim().toLowerCase();
      const payload = {
        usuario: cleanUser,
        nombre: String(nombre).trim(),
        email: email ? String(email).trim().toLowerCase() : null,
        celula: String(celula).trim(),
        activo_hoy: Boolean(activo_hoy),
        lote_inicial: Math.max(1, Number(lote_inicial) || 30),
        lote_recarga: Math.max(1, Number(lote_recarga) || 15),
        updated_at: new Date().toISOString(),
      };

      const res = id
        ? await ((supabase.from('reclasificacion_equipo') as any).update(payload).eq('id', id).select().single())
        : await ((supabase.from('reclasificacion_equipo') as any).upsert(payload, { onConflict: 'usuario' }).select().single());

      if (res.error) throw res.error;
      return NextResponse.json({ success: true, member: res.data });
    }

    if (action === 'toggle_equipo') {
      if (!rbac.isSupervisorOrAbove) return NextResponse.json({ error: 'Acceso restringido' }, { status: 403 });
      const { id, activo_hoy } = body;
      const { error } = await ((supabase.from('reclasificacion_equipo') as any)
        .update({ activo_hoy: Boolean(activo_hoy), updated_at: new Date().toISOString() })
        .eq('id', id));
      if (error) throw error;
      return NextResponse.json({ success: true });
    }

    // ── F. GUARDAR CATÁLOGO EN CASCADA & ESQUEMA DINÁMICO ───────────────────
    if (action === 'guardar_config') {
      if (!rbac.isSupervisorOrAbove) return NextResponse.json({ error: 'Acceso restringido' }, { status: 403 });
      const { schema } = body;
      if (!schema) return NextResponse.json({ error: 'schema requerido' }, { status: 400 });

      const { error } = await ((supabase.from('reclasificacion_config') as any).upsert(
        {
          config_key: 'cascade_schema',
          payload: schema,
          updated_by: callerEmail,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'config_key' }
      ));
      if (error) throw error;
      return NextResponse.json({ success: true, message: 'Catálogo de cascada y esquema guardados.' });
    }

    // ── G. IMPORTAR NUEVO LOTE DESDE TSV/CSV/EXCEL ──────────────────────────
    if (action === 'importar_lote') {
      if (!rbac.isSupervisorOrAbove) return NextResponse.json({ error: 'Acceso restringido' }, { status: 403 });
      const { nombre_lote, rows } = body;
      if (!nombre_lote || !Array.isArray(rows) || rows.length === 0) {
        return NextResponse.json({ error: 'Nombre del lote y filas requeridos' }, { status: 400 });
      }

      const { data: lote, error: loteErr } = await ((supabase.from('reclasificacion_lotes') as any)
        .insert({
          nombre_lote: String(nombre_lote).trim(),
          descripcion: `Importación masiva (${rows.length} registros)`,
          archivo_origen: 'Importación Web / Sheets',
          total_registros: rows.length,
          total_reclasificados: 0,
          estado: 'activo',
          created_by: user.id,
        })
        .select()
        .single());
      if (loteErr) throw loteErr;

      const recordsToInsert = rows.map((r: any, idx: number) => ({
        lote_id: lote.id,
        n_fila: idx + 1,
        modo: r.modo || 'Incidencia',
        estado_geo: r.estado_geo || r.estado || '',
        municipio: r.municipio || '',
        parroquia: r.parroquia || '',
        correlativo: r.correlativo || r.id_registro || `REG-${idx + 1}`,
        status_original: r.status_original || r.status || 'Pendiente',
        codigo_situr: r.codigo_situr || '',
        codigo_cne: r.codigo_cne || '',
        nombre_obpp: r.nombre_obpp || r.obpp || '',
        responsable_nombre: r.responsable_nombre || r.responsable || '',
        cedula: r.cedula || '',
        telefono: r.telefono || '',
        codigo_incidencia: r.codigo_incidencia || '',
        descripcion_detallada: r.descripcion_detallada || r.descripcion || '',
        institucion_responsable: r.institucion_responsable || '',
        tipo_accion: r.tipo_accion || '',
        categoria: r.categoria || '',
        subcategoria: r.subcategoria || '',
        rama_area: r.rama_area || '',
        estado_revision: 'pendiente',
      }));

      for (let i = 0; i < recordsToInsert.length; i += 200) {
        const chunk = recordsToInsert.slice(i, i + 200);
        const { error: insErr } = await (supabase.from('reclasificacion_registros') as any).insert(chunk);
        if (insErr) throw insErr;
      }

      return NextResponse.json({ success: true, lote, inserted: recordsToInsert.length });
    }

    // ── H. REPARTIR LEGACY Y SELF_ASSIGN ────────────────────────────────────
    if (action === 'repartir') {
      if (!rbac.isSupervisorOrAbove) {
        return NextResponse.json({ error: 'Acceso restringido: Solo Supervisores o superiores pueden repartir lotes.' }, { status: 403 });
      }
      const { lote_id, operators } = body;
      if (!lote_id || !operators || !Array.isArray(operators) || operators.length === 0) {
        return NextResponse.json({ error: 'lote_id y lista de operators son requeridos' }, { status: 400 });
      }

      const { data, error } = await (supabase.rpc as any)('nexus_repartir_reclasificacion', {
        p_lote_id: lote_id,
        p_operators: operators,
      });

      if (error) {
        console.error('Error invoking nexus_repartir_reclasificacion:', error);
        return NextResponse.json({ error: error.message }, { status: 500 });
      }

      return NextResponse.json({ success: true, result: data });
    }

    // Auto-asignarse un bloque de casos pendientes para trabajar
    if (action === 'self_assign') {
      const { lote_id, count = 15 } = body;
      const targetUser = user.email || 'operador';

      const { data: unassigned, error: findError } = await (supabase
        .from('reclasificacion_registros')
        .select('id, correlativo')
        .eq('lote_id', lote_id)
        .eq('consolidado', false)
        .is('asignado_a_usuario', null)
        .limit(count) as any);

      if (findError) throw findError;
      if (!unassigned || unassigned.length === 0) {
        return NextResponse.json({ success: false, message: 'No hay más casos disponibles en este lote' });
      }

      const ids = unassigned.map((r: any) => r.id);
      const { error: updateError } = await ((supabase.from('reclasificacion_registros') as any)
        .update({
          asignado_a_usuario: targetUser,
          asignado_en: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .in('id', ids));

      if (updateError) throw updateError;

      return NextResponse.json({
        success: true,
        assigned_count: ids.length,
        user: targetUser,
      });
    }

    return NextResponse.json({ error: 'Acción no soportada' }, { status: 400 });
  } catch (err: any) {
    console.error('Reclasificacion POST error:', err);
    return NextResponse.json({ error: err.message || 'Error interno del servidor' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const rbac = await getUserRbacContext(supabase, user);
    const access = await checkModuleAccessAsync('reclasificacion', rbac, supabase);
    if (!access.allowed) {
      return NextResponse.json({ error: 'Módulo Reclasificación restringido o en mantenimiento.' }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    const {
      id,
      nuevo_status,
      nueva_rama_area,
      categoria,
      subcategoria,
      tipo_accion,
      institucion_responsable,
      observaciones,
      extra_campos,
      estado_revision = 'verificado',
    } = body;

    if (!id) {
      return NextResponse.json({ error: 'ID de registro es requerido' }, { status: 400 });
    }

    const userEmail = user.email || 'operador';
    const updateData: any = {
      nuevo_status,
      nueva_rama_area,
      observaciones,
      estado_revision,
      clasificado_por: userEmail,
      clasificado_en: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    if (categoria !== undefined) updateData.categoria = categoria;
    if (subcategoria !== undefined) updateData.subcategoria = subcategoria;
    if (tipo_accion !== undefined) updateData.tipo_accion = tipo_accion;
    if (institucion_responsable !== undefined) updateData.institucion_responsable = institucion_responsable;
    if (extra_campos !== undefined) updateData.extra_campos = extra_campos;

    const { data, error } = await ((supabase.from('reclasificacion_registros') as any)
      .update(updateData)
      .eq('id', id)
      .select());

    if (error) {
      console.error('Error updating reclasificacion record:', error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    // Actualizar contador del lote
    if (data && data.length > 0 && data[0].lote_id) {
      const saved = data[0];
      const loteId = saved.lote_id;
      const { count } = await (supabase
        .from('reclasificacion_registros')
        .select('*', { count: 'exact', head: true })
        .eq('lote_id', loteId)
        .in('estado_revision', ['verificado', 'corregido', 'descartado']) as any);

      if (count !== null) {
        await ((supabase.from('reclasificacion_lotes') as any)
          .update({ total_reclasificados: count, updated_at: new Date().toISOString() })
          .eq('id', loteId));
      }

      const evType =
        nuevo_status === 'Reintento'
          ? 'reintento'
          : nuevo_status === 'Incidencia'
            ? 'incidencia'
            : 'analizado';

      await (supabase.from('reclasificacion_eventos') as any).insert({
        lote_id: loteId,
        registro_id: saved.id,
        id_registro_txt: saved.correlativo || String(saved.id),
        analista: userEmail.split('@')[0],
        celula: saved.asignado_celula || 'General',
        evento: evType,
        estado: nuevo_status || estado_revision,
        nota: `${nueva_rama_area || ''} / ${categoria || ''} / ${subcategoria || ''}`.trim(),
        origen: 'triage_web',
      });
    }

    return NextResponse.json({
      success: true,
      record: data && data.length > 0 ? data[0] : null,
    });
  } catch (err: any) {
    console.error('Reclasificacion PATCH error:', err);
    return NextResponse.json({ error: err.message || 'Error interno del servidor' }, { status: 500 });
  }
}
