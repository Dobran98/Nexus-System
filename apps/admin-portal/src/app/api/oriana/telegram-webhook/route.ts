import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@intranet/auth/server';
import { getServiceSupabase, getUserRbacContext } from '@/lib/rbac';

export const dynamic = 'force-dynamic';

const VET_TZ = 'America/Caracas';

function getTodayVetYmd(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: VET_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function getMondayVetYmd(todayYmd: string): string {
  const [y, m, d] = todayYmd.split('-').map((n) => parseInt(n, 10));
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0));
  const dow = dt.getUTCDay();
  dt.setUTCDate(dt.getUTCDate() + (dow === 0 ? -6 : 1 - dow));
  return dt.toISOString().slice(0, 10);
}

function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map((n) => parseInt(n, 10));
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

async function sendTelegramReply(token: string, chatId: string, text: string) {
  await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    }),
  });
}

async function buildBalanceSummary(db: any, startYmd: string, endYmd: string, title: string): Promise<string> {
  const { data: rows } = await (db.from('registros') as any)
    .select('fecha_reporte, usuario_operador, modo_trabajo, area_trabajo, llamadas_efectivas, llamadas_incidencias, llamadas_totales')
    .gte('fecha_reporte', startYmd)
    .lte('fecha_reporte', endYmd)
    .limit(5000);

  const list = rows || [];
  if (list.length === 0) {
    return `📊 <b>${title}</b>\nPeríodo: <code>${startYmd}</code> al <code>${endYmd}</code>\n\nSin reportes registrados aún.`;
  }

  let totalEfec = 0;
  let totalFall = 0;
  let totalGen = 0;
  const byModo = new Map<string, { reps: number; efec: number; fall: number }>();
  const uniqueOps = new Set<string>();

  for (const r of list) {
    const ef = Number(r.llamadas_efectivas || 0);
    const fa = Number(r.llamadas_incidencias || 0);
    const tot = Number(r.llamadas_totales || ef + fa);
    totalEfec += ef;
    totalFall += fa;
    totalGen += tot;
    if (r.usuario_operador) uniqueOps.add(String(r.usuario_operador).trim());
    const modo = String(r.modo_trabajo || 'GENERAL').trim();
    const cur = byModo.get(modo) || { reps: 0, efec: 0, fall: 0 };
    cur.reps++;
    cur.efec += ef;
    cur.fall += fa;
    byModo.set(modo, cur);
  }

  const modeLines = Array.from(byModo.entries())
    .sort((a, b) => b[1].reps - a[1].reps)
    .slice(0, 12)
    .map(([m, s]) => `• <b>${m}</b>: ${s.reps} rep. | ✅ ${s.efec} | ❌ ${s.fall}`)
    .join('\n');

  const pctEfec = totalGen > 0 ? Math.round((totalEfec / totalGen) * 100) : 0;

  return [
    `📊 <b>${title}</b>`,
    `🗓️ Período: <code>${startYmd}</code> al <code>${endYmd}</code>`,
    `👥 Operadores que reportaron: <b>${uniqueOps.size}</b> (${list.length} reportes)`,
    `📞 Totales: <b>${totalGen}</b> | ✅ Efectivas: <b>${totalEfec}</b> (${pctEfec}%) | ❌ Fallidas: <b>${totalFall}</b>`,
    '',
    '<b>Desglose por Modo:</b>',
    modeLines,
  ].join('\n');
}

async function buildPendientesAsysOriana(db: any, todayYmd: string): Promise<string> {
  const [{ data: usuarios }, { data: profiles }, { data: asistencias }, { data: registros }] = await Promise.all([
    (db.from('usuarios') as any).select('user_id, id_user, usuario, email, nombre_apellido, rol, sub_rol, estado'),
    (db.from('profiles') as any).select('id, is_active'),
    (db.from('asistencias') as any)
      .select('id_usuario, nombre_completo, tipo')
      .gte('timestamp', `${todayYmd}T00:00:00-04:00`)
      .eq('tipo', 'Entrada'),
    (db.from('registros') as any).select('usuario_operador, email_operador').eq('fecha_reporte', todayYmd),
  ]);

  const inactiveIds = new Set<string>();
  (profiles || []).forEach((p: any) => {
    if (p?.id && p.is_active === false) inactiveIds.add(String(p.id).toLowerCase());
  });

  const activeOps = (usuarios || []).filter((u: any) => {
    if (String(u.estado || 'Activo').toLowerCase() === 'inactivo') return false;
    if (u.user_id && inactiveIds.has(String(u.user_id).toLowerCase())) return false;
    const s = `${u.rol || ''} ${u.sub_rol || ''} ${u.email || ''}`.toLowerCase();
    return !(
      s.includes('superadmin') ||
      s.includes('fundador') ||
      s.includes('admin') ||
      s.includes('coordinador') ||
      s.includes('supervisor') ||
      s.includes('transitorio') ||
      s.includes('visitante') ||
      s.includes('brando')
    );
  });

  const aliasToOp = new Map<string, any>();
  activeOps.forEach((u: any) => {
    [u.user_id, u.id_user, u.usuario, u.email, u.nombre_apellido].forEach((k) => {
      const c = String(k || '').trim().toLowerCase();
      if (c) aliasToOp.set(c, u);
    });
  });

  const presentOps = new Map<string, string>();
  (asistencias || []).forEach((a: any) => {
    const op =
      aliasToOp.get(String(a.id_usuario || '').trim().toLowerCase()) ||
      aliasToOp.get(String(a.nombre_completo || '').trim().toLowerCase());
    if (op) presentOps.set(String(op.user_id), op.nombre_apellido || op.usuario);
  });

  const reportedOps = new Set<string>();
  (registros || []).forEach((r: any) => {
    const op =
      aliasToOp.get(String(r.email_operador || '').trim().toLowerCase()) ||
      aliasToOp.get(String(r.usuario_operador || '').trim().toLowerCase());
    if (op) reportedOps.add(String(op.user_id));
  });

  const pendingNames: string[] = [];
  presentOps.forEach((name, uid) => {
    if (!reportedOps.has(uid)) pendingNames.push(name);
  });
  pendingNames.sort((a, b) => a.localeCompare(b));

  return [
    `🚦 <b>Semáforo ASYS ↔ Oriana (${todayYmd})</b>`,
    `🟢 Presentes en ASYS hoy: <b>${presentOps.size}</b>`,
    `✅ Ya reportaron en Oriana: <b>${presentOps.size - pendingNames.length}</b>`,
    `⏳ Pendientes por reportar: <b>${pendingNames.length}</b>`,
    '',
    pendingNames.length > 0
      ? pendingNames.slice(0, 35).map((n, i) => `${i + 1}. ${n}`).join('\n')
      : '🎉 ¡Todos los operadores presentes hoy ya enviaron su reporte en Oriana!',
  ].join('\n');
}

async function buildOperadorSummary(db: any, queryName: string, todayYmd: string): Promise<string> {
  const fromYmd = addDaysYmd(todayYmd, -6);
  const { data: rows } = await (db.from('registros') as any)
    .select('fecha_reporte, usuario_operador, modo_trabajo, llamadas_efectivas, llamadas_incidencias, llamadas_totales')
    .gte('fecha_reporte', fromYmd)
    .ilike('usuario_operador', `%${queryName}%`)
    .order('fecha_reporte', { ascending: false })
    .limit(50);

  const list = rows || [];
  if (list.length === 0) {
    return `🔎 No se encontraron reportes en los últimos 7 días para "<b>${queryName}</b>".`;
  }
  let ef = 0;
  let fa = 0;
  const lines = list.slice(0, 12).map((r: any) => {
    const e = Number(r.llamadas_efectivas || 0);
    const f = Number(r.llamadas_incidencias || 0);
    ef += e;
    fa += f;
    return `• <code>${r.fecha_reporte}</code> | ${r.modo_trabajo}: ✅ ${e} / ❌ ${f}`;
  });
  return [
    `👤 <b>Resumen 7 días — ${list[0].usuario_operador}</b>`,
    `📋 Reportes: <b>${list.length}</b> | ✅ Efectivas: <b>${ef}</b> | ❌ Fallidas: <b>${fa}</b>`,
    '',
    ...lines,
  ].join('\n');
}

// POST: Webhook recibido desde Telegram Bot API
export async function POST(req: NextRequest) {
  try {
    const token = process.env.ORIANA_TELEGRAM_TOKEN || process.env.TELEGRAM_BOT_TOKEN || '';
    if (!token) {
      return NextResponse.json({ ok: true, skipped: 'ORIANA_TELEGRAM_TOKEN not configured' });
    }

    const update = await req.json().catch(() => ({}));
    const msg = update?.message;
    if (!msg || !msg.chat || !msg.text) {
      return NextResponse.json({ ok: true });
    }

    // Exclusivo para chats privados (ignora grupos/canales para no interrumpir los envíos masivos)
    if (msg.chat.type !== 'private') {
      return NextResponse.json({ ok: true, ignored: 'not_private_chat' });
    }

    const chatId = String(msg.chat.id);
    const text = String(msg.text || '').trim();
    const parts = text.split(/\s+/);
    const cmd = (parts[0] || '').toLowerCase().split('@')[0];
    const argRest = parts.slice(1).join(' ').trim();

    const db = getServiceSupabase();

    // 1. Comando de vinculación con PIN generado desde Oriana (solo Admin / Coordinadores)
    if (cmd === '/vincular') {
      if (!/^\d{6}$/.test(argRest)) {
        await sendTelegramReply(
          token,
          chatId,
          '🔐 Uso correcto: <code>/vincular 123456</code>\n\nGenera tu PIN de 6 dígitos en <b>Oriana → Configuración → Telegram → Bot Privado</b> (exclusivo Admin/Coordinadores).'
        );
        return NextResponse.json({ ok: true });
      }

      const { data: pinRow } = await (db.from('oriana_bot_link_pins') as any)
        .select('*')
        .eq('pin', argRest)
        .eq('used', false)
        .maybeSingle();

      if (!pinRow || new Date(pinRow.expires_at).getTime() < Date.now()) {
        await sendTelegramReply(
          token,
          chatId,
          '❌ PIN inválido o expirado (dura 10 minutos). Genera uno nuevo desde <b>Oriana → Configuración → Telegram</b>.'
        );
        return NextResponse.json({ ok: true });
      }

      const tgName = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ') || 'Coordinador';
      await (db.from('oriana_bot_autorizados') as any).upsert(
        {
          chat_id: chatId,
          telegram_username: msg.from?.username || '',
          telegram_name: tgName,
          user_id: pinRow.user_id,
          user_email: pinRow.user_email,
          user_role: pinRow.user_role,
          activo: true,
          linked_at: new Date().toISOString(),
        },
        { onConflict: 'chat_id' }
      );
      await (db.from('oriana_bot_link_pins') as any).update({ used: true }).eq('pin', argRest);

      await sendTelegramReply(
        token,
        chatId,
        `✅ <b>Cuenta vinculada con éxito</b>\nUsuario Nexus: <code>${pinRow.user_email}</code> (${pinRow.user_role})\n\nComandos disponibles:\n• /hoy — Balance consolidado de hoy\n• /semana — Balance semanal (Lunes a hoy)\n• /pendientes — Semáforo ASYS ↔ Oriana hoy\n• /operador Nombre — Resumen 7 días por operador\n• /ayuda — Ver comandos`
      );
      return NextResponse.json({ ok: true });
    }

    // 2. Validar autorización activa del chat privado
    const { data: authBot } = await (db.from('oriana_bot_autorizados') as any)
      .select('*')
      .eq('chat_id', chatId)
      .eq('activo', true)
      .maybeSingle();

    if (!authBot) {
      await sendTelegramReply(
        token,
        chatId,
        '🛡️ <b>Bot Privado de Balances — Oriana Nexus</b>\n\nEste chat es exclusivo para <b>Administradores y Coordinadores</b>.\nPara autorizarte:\n1. Entra en <b>Oriana → Configuración → Telegram</b>.\n2. Pulsa <b>Generar PIN</b>.\n3. Envíame aquí: <code>/vincular TU_PIN</code>'
      );
      return NextResponse.json({ ok: true });
    }

    // Revalidar que el usuario siga activo en Nexus
    const { data: userActive } = await (db.from('usuarios') as any)
      .select('estado, rol, sub_rol')
      .ilike('email', authBot.user_email)
      .maybeSingle();
    if (userActive && String(userActive.estado || 'Activo').toLowerCase() === 'inactivo') {
      await (db.from('oriana_bot_autorizados') as any).update({ activo: false }).eq('chat_id', chatId);
      await sendTelegramReply(token, chatId, '⛔ Tu cuenta en Nexus fue desactivada. Acceso revocado.');
      return NextResponse.json({ ok: true });
    }

    await (db.from('oriana_bot_autorizados') as any)
      .update({ last_command_at: new Date().toISOString() })
      .eq('chat_id', chatId);

    const todayYmd = getTodayVetYmd();

    if (cmd === '/hoy') {
      const reply = await buildBalanceSummary(db, todayYmd, todayYmd, 'Balance Diario Oriana (Hoy)');
      await sendTelegramReply(token, chatId, reply);
    } else if (cmd === '/semana') {
      const monday = getMondayVetYmd(todayYmd);
      const reply = await buildBalanceSummary(db, monday, todayYmd, 'Balance Semanal Oriana');
      await sendTelegramReply(token, chatId, reply);
    } else if (cmd === '/pendientes') {
      const reply = await buildPendientesAsysOriana(db, todayYmd);
      await sendTelegramReply(token, chatId, reply);
    } else if (cmd === '/operador') {
      if (!argRest) {
        await sendTelegramReply(token, chatId, 'Uso: <code>/operador Nombre</code> (ej. <code>/operador Maria</code>)');
      } else {
        const reply = await buildOperadorSummary(db, argRest, todayYmd);
        await sendTelegramReply(token, chatId, reply);
      }
    } else {
      await sendTelegramReply(
        token,
        chatId,
        `🤖 <b>Oriana Bot Privado</b> (${authBot.user_email})\n\nComandos disponibles:\n• <code>/hoy</code> — Balance consolidado de hoy\n• <code>/semana</code> — Balance semanal (Lunes a hoy)\n• <code>/pendientes</code> — Quiénes entraron en ASYS y faltan en Oriana\n• <code>/operador Nombre</code> — Resumen 7 días de un operador`
      );
    }

    return NextResponse.json({ ok: true });
  } catch (err: any) {
    console.error('POST /api/oriana/telegram-webhook error:', err);
    return NextResponse.json({ ok: true, error: err?.message });
  }
}

// PUT: Registrar automáticamente el webhook en Telegram desde Oriana Config (Admin / Coordinador)
export async function PUT(req: NextRequest) {
  try {
    const supabase = createSupabaseServerClient();
    const { data: authData, error } = await supabase.auth.getUser();
    if (error || !authData?.user) {
      return NextResponse.json({ success: false, error: 'No autenticado' }, { status: 401 });
    }
    const rbac = await getUserRbacContext(supabase, authData.user);
    if (!rbac.isAdminOrCoord) {
      return NextResponse.json({ success: false, error: 'Solo Admin o Coordinador puede activar el webhook.' }, { status: 403 });
    }

    const token = process.env.ORIANA_TELEGRAM_TOKEN || process.env.TELEGRAM_BOT_TOKEN || '';
    if (!token) {
      return NextResponse.json(
        { success: false, error: 'Falta configurar ORIANA_TELEGRAM_TOKEN en Vercel Environment Variables.' },
        { status: 400 }
      );
    }

    const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || 'nexus-system-three.vercel.app';
    const proto = host.includes('localhost') ? 'http' : 'https';
    const webhookUrl = `${proto}://${host}/api/oriana/telegram-webhook`;

    const tgRes = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: webhookUrl, allowed_updates: ['message'] }),
    });
    const tgJson = await tgRes.json();
    if (!tgJson.ok) {
      return NextResponse.json({ success: false, error: tgJson.description || 'Error registrando webhook en Telegram' }, { status: 502 });
    }

    return NextResponse.json({
      success: true,
      webhookUrl,
      message: `Webhook del Bot Privado activado en ${webhookUrl}. Ya puedes escribir /vincular PIN al bot en privado.`,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Error activando webhook' }, { status: 500 });
  }
}
