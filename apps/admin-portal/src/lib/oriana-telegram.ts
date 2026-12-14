import { supabaseOriana } from './oriana-db';

const DEFAULT_CHAT_ID_TELEGRAM = '-1003081975085';

export function escapeHtml(str: any): string {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export interface TelegramSendResult {
  ok: boolean;
  error?: string;
  status?: number;
}

export interface TelegramBlockConfig {
  key: string;
  label: string;
  emoji: string;
  visible: boolean;
}

export interface TelegramModeTemplate {
  modo: string;
  enviar_telegram: boolean;
  titulo_personalizado: string;
  mostrar_header: boolean;
  mostrar_pie: boolean;
  texto_pie: string;
  bloques_orden: TelegramBlockConfig[];
  variables_ocultas: string[];
}

export const DEFAULT_TELEGRAM_BLOCKS: TelegramBlockConfig[] = [
  { key: 'operador', label: 'Operador / Analista', emoji: '👤', visible: true },
  { key: 'rol', label: 'Rol', emoji: '💼', visible: true },
  { key: 'jornada', label: 'Jornada / Sede', emoji: '🕒', visible: true },
  { key: 'fecha', label: 'Fecha de Reporte', emoji: '📅', visible: true },
  { key: 'modo', label: 'Modo de Trabajo', emoji: '⚙️', visible: true },
  { key: 'indicador', label: 'Indicador Macro', emoji: '🎯', visible: false },
  { key: 'campana', label: 'Campaña / Actividad', emoji: '📌', visible: true },
  { key: 'variables', label: 'Variables Personalizadas', emoji: '📊', visible: true },
  { key: 'llamadas_efectivas', label: 'Llamadas Efectivas', emoji: '📞', visible: true },
  { key: 'llamadas_totales', label: 'Llamadas Totales', emoji: '☎️', visible: true },
  { key: 'efectividad_pct', label: '% Efectividad', emoji: '📈', visible: false },
  { key: 'incidencias', label: 'Incidencias Abarcadas', emoji: '⚠️', visible: true },
  { key: 'estados', label: 'Estados Abarcados', emoji: '🗺️', visible: true },
  { key: 'detalles', label: 'Municipios / Detalles', emoji: '📝', visible: true },
];

export function normalizeTelegramTemplate(raw: any, modoKey = '__DEFAULT__'): TelegramModeTemplate {
  const rawBlocks = Array.isArray(raw?.bloques_orden) && raw.bloques_orden.length > 0
    ? raw.bloques_orden
    : DEFAULT_TELEGRAM_BLOCKS;

  const seen = new Set<string>();
  const mergedBlocks: TelegramBlockConfig[] = [];
  for (const b of rawBlocks) {
    if (!b || !b.key) continue;
    const def = DEFAULT_TELEGRAM_BLOCKS.find((d) => d.key === b.key);
    seen.add(b.key);
    mergedBlocks.push({
      key: String(b.key),
      label: String(b.label || def?.label || b.key),
      emoji: String(b.emoji ?? def?.emoji ?? '🔹'),
      visible: b.visible !== false,
    });
  }
  for (const def of DEFAULT_TELEGRAM_BLOCKS) {
    if (!seen.has(def.key)) {
      mergedBlocks.push({ ...def });
    }
  }

  return {
    modo: String(raw?.modo || modoKey),
    enviar_telegram: raw?.enviar_telegram !== false,
    titulo_personalizado: String(raw?.titulo_personalizado || '').trim(),
    mostrar_header: raw?.mostrar_header !== false,
    mostrar_pie: raw?.mostrar_pie !== false,
    texto_pie: String(raw?.texto_pie || '').trim(),
    bloques_orden: mergedBlocks,
    variables_ocultas: Array.isArray(raw?.variables_ocultas)
      ? raw.variables_ocultas.map((x: any) => String(x)).filter(Boolean)
      : [],
  };
}

export async function enviarTelegramDirectoDetallado(
  msg: string,
  targetChatId: string | null = null
): Promise<TelegramSendResult> {
  const token = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = String(targetChatId || process.env.CHAT_ID_TELEGRAM || DEFAULT_CHAT_ID_TELEGRAM).trim();

  if (!token) {
    const err = 'TELEGRAM_BOT_TOKEN no está configurado en las variables de entorno de Vercel.';
    console.warn('⚠️ ' + err);
    return { ok: false, error: err };
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: msg,
        parse_mode: 'HTML',
      }),
    });

    if (res.ok) {
      return { ok: true, status: res.status };
    }

    const errText = await res.text().catch(() => '');
    const err = `Telegram API HTTP ${res.status}: ${errText.slice(0, 220)}`;
    console.error('Error al enviar telegram directo:', err);
    return { ok: false, status: res.status, error: err };
  } catch (err: any) {
    const errMsg = err?.message || 'Error de red contactando api.telegram.org';
    console.error('Error al enviar telegram directo:', errMsg);
    return { ok: false, error: errMsg };
  }
}

export async function enviarTelegramDirecto(msg: string, targetChatId: string | null = null): Promise<boolean> {
  const res = await enviarTelegramDirectoDetallado(msg, targetChatId);
  return res.ok;
}

export async function encolarMensajeTelegram(
  payload: any,
  estado = 'PENDIENTE',
  dbClient?: any
): Promise<boolean> {
  const db = dbClient || supabaseOriana;
  if (!db) return false;
  try {
    const { error } = await db.from('cola_telegram').insert({
      estado,
      intentos: 0,
      payload,
    });
    if (error) throw error;
    return true;
  } catch (err) {
    console.error('Error al encolar telegram en supabase:', err);
    return false;
  }
}

function getTemplateForMode(
  modo: string,
  templatesMap: Record<string, TelegramModeTemplate>
): TelegramModeTemplate {
  const mTrim = String(modo || '').trim();
  const mUp = mTrim.toUpperCase();
  const found =
    templatesMap[mTrim] ||
    templatesMap[mUp] ||
    templatesMap['__DEFAULT__'];
  return normalizeTelegramTemplate(found, mTrim || '__DEFAULT__');
}

export function construirMensajeTelegram(
  regs: any[],
  todoElDia: boolean,
  turnoBase: string,
  usuarioInfo: any = {},
  configMap: any = {},
  emojis: any = { modos: {}, campanas: {}, variables: {} },
  variablesDefs: any = {},
  indicadores: any[] = [],
  templatesMap: Record<string, TelegramModeTemplate> = {}
): string {
  if (!regs || regs.length === 0) return '';

  // Filtrar registros cuyos modos tienen desactivada la emisión a Telegram
  const regsVisibles = regs.filter((d) => {
    const tpl = getTemplateForMode(d.modo, templatesMap);
    return tpl.enviar_telegram !== false;
  });

  if (regsVisibles.length === 0) {
    return '';
  }

  const primer = regsVisibles[0];
  const primaryTpl = getTemplateForMode(primer.modo, templatesMap);
  const nombreCompleto = usuarioInfo.nombre || primer.usuario;
  const rolBase = usuarioInfo.rol || 'Operador';
  const turnoReal = usuarioInfo.turno || turnoBase || 'DIURNO';
  const turnoEfectivo = String(turnoReal).toUpperCase().trim();
  const fechaReporte = primer.fechaReporte;
  const msgJornada = escapeHtml(turnoEfectivo);

  let msg = '';

  // Encabezado configurable
  if (primaryTpl.mostrar_header) {
    const titulo = primaryTpl.titulo_personalizado || 'REPORTE DE OPERATIVIDAD';
    msg += `📊 <b>${escapeHtml(titulo)}</b> 📊\n➖➖➖➖➖➖➖➖➖➖\n`;
  }

  const headerKeys = new Set(['operador', 'rol', 'jornada', 'fecha']);
  const headerBlocks = primaryTpl.bloques_orden.filter((b) => headerKeys.has(b.key) && b.visible);
  headerBlocks.forEach((b) => {
    const em = b.emoji ? `${b.emoji} ` : '';
    if (b.key === 'operador') msg += `${em}<b>${escapeHtml(b.label)}:</b> ${escapeHtml(nombreCompleto)}\n`;
    else if (b.key === 'rol') msg += `${em}<b>${escapeHtml(b.label)}:</b> ${escapeHtml(rolBase)}\n`;
    else if (b.key === 'jornada') msg += `${em}<b>${escapeHtml(b.label)}:</b> ${msgJornada}\n`;
    else if (b.key === 'fecha') msg += `${em}<b>${escapeHtml(b.label)}:</b> ${escapeHtml(fechaReporte)}\n`;
  });

  if (primaryTpl.mostrar_header || headerBlocks.length > 0) {
    msg += `➖➖➖➖➖➖➖➖➖➖\n\n`;
  }

  const totalsPorModo: Record<string, { sums: Record<string, number>; hiddenVars: Set<string> }> = {};

  regsVisibles.forEach((d) => {
    const mRaw = String(d.modo || '').trim();
    const m = mRaw.toUpperCase();
    const tpl = getTemplateForMode(mRaw, templatesMap);
    const hiddenVarsSet = new Set((tpl.variables_ocultas || []).map((v) => String(v).trim().toLowerCase()));

    let ic = '🔹';
    if (m.includes('1X10')) ic = '🟡';
    else if (m.includes('INCIDENCIA')) ic = '🟥';
    else if (m.includes('ESPECIAL')) ic = '🔸';
    else if (m.includes('ESEQUIBO')) ic = '🛑';
    else if (m.includes('ANALISTA') || m.includes('CUALITATIV')) ic = '🧠';
    else if (m.includes('LLAMADA') || m.includes('ISSABEL')) ic = '📞';

    const modeEmoji = emojis.modos?.[m] || emojis.modos?.[mRaw] || ic;
    const varsObj = d.variables && typeof d.variables === 'object' ? d.variables : {};
    const hasCustomVars = Object.keys(varsObj).length > 0;
    const ef = parseInt(d.efectivas) || 0;
    const tot = parseInt(d.totales) || 0;
    const inc = parseInt(d.incidencias) || 0;

    if (hasCustomVars) {
      if (!totalsPorModo[m]) totalsPorModo[m] = { sums: {}, hiddenVars: hiddenVarsSet };
      Object.keys(varsObj).forEach((k) => {
        if (hiddenVarsSet.has(k.trim().toLowerCase())) return;
        const num = parseFloat(varsObj[k]);
        if (!isNaN(num)) totalsPorModo[m].sums[k] = (totalsPorModo[m].sums[k] || 0) + num;
      });
    }

    const indMatch = (indicadores || []).filter((i) => String(i.modo).trim().toUpperCase() === m);
    const nombreInd = indMatch.length ? indMatch.map((i) => i.indicador).join(' / ') : '';

    // Calcular % efectividad si aplica (desde variables o campos base)
    let effPctStr = '';
    if (hasCustomVars) {
      const vTot = Number(varsObj['Llamadas Totales'] ?? varsObj['Totales'] ?? 0);
      const vEf = Number(varsObj['Llamadas Efectivas'] ?? varsObj['Efectivas'] ?? 0);
      if (vTot > 0) effPctStr = `${Math.round((vEf / vTot) * 1000) / 10}%`;
    } else if (tot > 0) {
      effPctStr = `${Math.round((ef / tot) * 1000) / 10}%`;
    }

    const bodyBlocks = tpl.bloques_orden.filter((b) => !headerKeys.has(b.key) && b.visible);

    bodyBlocks.forEach((b) => {
      const em = b.emoji ? `${b.emoji} ` : '';
      switch (b.key) {
        case 'modo': {
          msg += `${modeEmoji} <b>${escapeHtml(b.label.toUpperCase())}: ${escapeHtml(mRaw)}</b>\n`;
          break;
        }
        case 'indicador': {
          if (nombreInd) {
            msg += `   ${em}<b>${escapeHtml(b.label)}:</b> ${escapeHtml(nombreInd)}\n`;
          }
          break;
        }
        case 'campana': {
          if (d.campana) {
            const campEmoji = emojis.campanas?.[String(d.campana).trim()] || b.emoji || '📌';
            msg += `   ${campEmoji} <b>${escapeHtml(b.label)}:</b> ${escapeHtml(d.campana)}\n`;
          }
          break;
        }
        case 'variables': {
          if (hasCustomVars) {
            const defs = variablesDefs[mRaw] || variablesDefs[m] || [];
            const orden = defs.length
              ? defs
              : Object.keys(varsObj).map((k) => ({ variable: k, etiqueta: k, padre: '' }));

            orden.forEach((vd: any) => {
              if (varsObj[vd.variable] === undefined) return;
              if (hiddenVarsSet.has(String(vd.variable).trim().toLowerCase())) return;
              const esPadre = !vd.padre;
              const varEmoji = emojis.variables?.[vd.variable] || (esPadre ? '📊' : '└');
              const indent = esPadre ? '   ' : '      ';
              msg += `${indent}${varEmoji} ${escapeHtml(vd.etiqueta || vd.variable)}: <b>${escapeHtml(varsObj[vd.variable])}</b>\n`;
            });
          }
          break;
        }
        case 'llamadas_efectivas': {
          if (!hasCustomVars) {
            if (m.includes('ANALISTA') || m.includes('CUALITATIV')) {
              msg += `   ${em}Total Actividades Realizadas: <b>${ef}</b>\n`;
            } else {
              msg += `   ${em}${escapeHtml(b.label)}: <b>${ef}</b>\n`;
            }
          }
          break;
        }
        case 'llamadas_totales': {
          if (!hasCustomVars && tot > 0) {
            const lbl = m.includes('ANALISTA') || m.includes('CUALITATIV') ? 'Datos Analizados' : b.label;
            msg += `   ${em}${escapeHtml(lbl)}: <b>${tot}</b>\n`;
          }
          break;
        }
        case 'efectividad_pct': {
          if (effPctStr) {
            msg += `   ${em}${escapeHtml(b.label)}: <b>${effPctStr}</b>\n`;
          }
          break;
        }
        case 'incidencias': {
          if (!hasCustomVars && (inc > 0 || m.includes('INCIDENCIA') || m.includes('1X10'))) {
            msg += `   ${em}${escapeHtml(b.label)}: <b>${inc}</b>\n`;
          }
          break;
        }
        case 'estados': {
          if (d.estados && String(d.estados).trim()) {
            msg += `   ${em}<b>${escapeHtml(b.label)}:</b> ${escapeHtml(d.estados)}\n`;
          }
          break;
        }
        case 'detalles': {
          const detTxt = String(d.detalle || d.municipios || '').trim();
          if (detTxt) {
            if (m.includes('ANALISTA') || m.includes('CUALITATIV')) {
              detTxt.split('\n').forEach((line) => {
                if (line.trim()) msg += `   ✔️ ${escapeHtml(line.trim())}\n`;
              });
            } else {
              msg += `   ${em}<b>${escapeHtml(b.label)}:</b> ${escapeHtml(detTxt)}\n`;
            }
          }
          break;
        }
      }
    });

    msg += `\n`;
  });

  if (primaryTpl.mostrar_pie) {
    msg += `➖➖➖➖➖➖➖➖➖➖\n`;
    msg += `📋 <b>TOTAL ACTIVIDADES REPORTADAS: ${regsVisibles.length}</b>\n`;

    const modosConVars = Object.keys(totalsPorModo).sort();
    if (modosConVars.length > 0) {
      msg += `\n📊 <b>TOTALES POR INDICADOR:</b>\n`;
      modosConVars.forEach((mKey) => {
        const entry = totalsPorModo[mKey];
        const sumKeys = Object.keys(entry.sums);
        if (sumKeys.length === 0) return;

        const indMatch = (indicadores || []).filter((i) => String(i.modo).trim().toUpperCase() === mKey);
        const nombreInd = indMatch.length ? indMatch.map((i) => i.indicador).join(' / ') : mKey;
        const emojiModo = emojis.modos?.[mKey] || '🔹';

        msg += `${emojiModo} <b>${escapeHtml(nombreInd)}</b>${nombreInd !== mKey ? ` <i>(${escapeHtml(mKey)})</i>` : ''}\n`;

        const defs = variablesDefs[mKey] || [];
        const orden = defs.length
          ? defs
          : sumKeys.map((k) => ({ variable: k, etiqueta: k, padre: '' }));

        orden.forEach((vd: any) => {
          if (entry.sums[vd.variable] === undefined) return;
          if (entry.hiddenVars.has(String(vd.variable).trim().toLowerCase())) return;
          const esPadre = !vd.padre;
          const indent = esPadre ? '   ' : '      ';
          const pref = esPadre ? '📊' : '└';
          const varEmoji = emojis.variables?.[vd.variable] || pref;
          msg += `${indent}${varEmoji} ${escapeHtml(vd.etiqueta || vd.variable)}: <b>${entry.sums[vd.variable]}</b>\n`;
        });
      });
    }

    if (primaryTpl.texto_pie) {
      msg += `\n${escapeHtml(primaryTpl.texto_pie)}\n`;
    }
  }

  if (msg.length > 4000) {
    msg = msg.substring(0, 4000) + '\n\n⚠️ <i>[MENSAJE RECORTADO]</i>';
  }

  return msg.trim();
}
