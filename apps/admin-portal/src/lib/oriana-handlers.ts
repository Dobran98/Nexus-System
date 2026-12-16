import crypto from 'crypto';
import { supabaseOriana, fetchAllRows } from './oriana-db';
import {
  enviarTelegramDirectoDetallado,
  encolarMensajeTelegram,
  construirMensajeTelegram,
  normalizeTelegramTemplate,
  DEFAULT_TELEGRAM_BLOCKS,
  TelegramModeTemplate,
  escapeHtml
} from './oriana-telegram';
import { buildXlsxUint8Array, ExcelSheet } from './excelExport';
import { recordErrorLog } from './errorLogger';

const VET_TZ = 'America/Caracas';

function getTodayVetYmd(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: VET_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function getMondayOfYmd(ymd: string): string {
  const [y, m, d] = ymd.split('-').map((n) => parseInt(n, 10));
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0));
  const dow = dt.getUTCDay(); // 0=Sun..6=Sat
  const diff = dow === 0 ? -6 : 1 - dow;
  dt.setUTCDate(dt.getUTCDate() + diff);
  return dt.toISOString().slice(0, 10);
}

function formatVetTime(iso: string): string {
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return '';
    return new Intl.DateTimeFormat('es-VE', {
      timeZone: VET_TZ,
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(dt);
  } catch {
    return '';
  }
}

function countBusinessDaysInclusive(startYmd: string, endYmd: string): number {
  if (!startYmd || !endYmd || endYmd < startYmd) return 1;
  const [sy, sm, sd] = startYmd.split('-').map(Number);
  const [ey, em, ed] = endYmd.split('-').map(Number);
  const cur = new Date(Date.UTC(sy, sm - 1, sd, 12, 0, 0));
  const end = new Date(Date.UTC(ey, em - 1, ed, 12, 0, 0));
  let count = 0;
  let guard = 0;
  while (cur <= end && guard < 400) {
    const dow = cur.getUTCDay();
    if (dow >= 1 && dow <= 5) count++;
    cur.setUTCDate(cur.getUTCDate() + 1);
    guard++;
  }
  return Math.max(1, count);
}

function hashSHA256(texto: string): string {
  return crypto.createHash('sha256').update(String(texto).trim()).digest('hex');
}

function formatDateDDMMYYYY(dateStr: string): string {
  if (!dateStr) return '';
  const parts = String(dateStr).substring(0, 10).split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return dateStr;
}

export async function handleOrianaAction(
  action: string,
  args: any[] = [],
  body: any = {},
  dbClient?: any
): Promise<any> {
  const db = dbClient || supabaseOriana;
  if (!db) throw new Error('Base de datos Supabase no disponible');

  switch (action) {
    // ── 1. VALIDAR USUARIO ───────────────────────────────────────────────────
    case 'validarUsuario': {
      const u = args[0] !== undefined ? args[0] : (body?.u || body?.usuario);
      const c = args[1] !== undefined ? args[1] : (body?.c || body?.clave);

      if (!u || !c) {
        return { success: false, message: 'Usuario y contraseña requeridos' };
      }

      const uIn = String(u).trim();
      const cIn = String(c).trim();
      const cInHash = hashSHA256(cIn);

      const { data, error } = await db
        .from('usuarios')
        .select('*')
        .ilike('usuario', uIn)
        .limit(1);

      if (error) throw error;
      if (!data || data.length === 0) {
        return { success: false, message: 'Credenciales incorrectas.' };
      }

      const row = data[0];
      const claveAlmacenada = String(row.clave || '').trim();
      const coincide = (claveAlmacenada === cInHash) || (claveAlmacenada === cIn);

      if (!coincide) {
        return { success: false, message: 'Credenciales incorrectas.' };
      }

      const finalTurno = (row.turno && String(row.turno).trim() !== '')
        ? String(row.turno).trim().toUpperCase()
        : 'MAÑANA';

      return {
        success: true,
        nombre: row.nombre_apellido || row.usuario,
        rol: String(row.rol || 'Operador').trim(),
        turno: finalTurno,
        idFisico: String(row.id_user || '').trim()
      };
    }

    // ── 2. OBTENER ÁREAS ─────────────────────────────────────────────────────
    case 'obtenerAreas': {
      const { data, error } = await db
        .from('areas_trabajo')
        .select('id_area, nombre_area')
        .order('id_area', { ascending: true });

      if (error) throw error;
      return (data || []).map((r: any) => ({
        id: r.id_area,
        nombre: r.nombre_area
      }));
    }

    // ── 3. OBTENER REGLAS DE ACCESO ──────────────────────────────────────────
    case 'obtenerReglasAcceso': {
      const { data, error } = await db
        .from('reglas_acceso')
        .select('perfil, modos_permitidos');

      if (error) throw error;

      const rules: Record<string, string[]> = {
        ADMIN: ['*'],
        ANALISTA: [],
        OPERADOR: []
      };
      let superRules = {
        analistasTodos: true,
        todosModos: false
      };

      (data || []).forEach((r: any) => {
        const perfil = String(r.perfil || '').toUpperCase().trim();
        const modosStr = String(r.modos_permitidos || '').trim();
        if (perfil === '__SUPER_RULES__') {
          try {
            const parsed = JSON.parse(modosStr);
            if (parsed && typeof parsed === 'object') {
              superRules = {
                analistasTodos: parsed.analistasTodos !== false,
                todosModos: parsed.todosModos === true
              };
            }
          } catch {}
          return;
        }
        if (perfil) {
          rules[perfil] = (modosStr === '*') ? ['*'] : modosStr.split(',').map((m: string) => m.trim()).filter(Boolean);
        }
      });

      return {
        rules,
        superRules
      };
    }

    // ── 4. OBTENER CONFIGURACIÓN VINCULADA ────────────────────────────────────
    case 'obtenerConfiguracionVinculada': {
      const { data, error } = await db
        .from('configuracion')
        .select('*');

      if (error) throw error;

      const config: Record<string, any> = {};
      (data || []).forEach((r: any) => {
        const modo = String(r.modo || '').trim();
        if (modo) {
          const campStr = r.campanas ? String(r.campanas).trim() : '';
          const campArray = campStr ? campStr.split(',').map((c: string) => c.trim()).filter(Boolean) : [];
          config[modo] = campArray;
        }
      });

      return config;
    }

    // ── 5. OBTENER TODAS LAS VARIABLES ───────────────────────────────────────
    case 'obtenerTodasVariables': {
      const data = await fetchAllRows(() =>
        db.from('config_variables').select('*').order('id', { ascending: true })
      );

      const result: Record<string, any[]> = {};
      (data || []).forEach((r: any) => {
        const modo = String(r.modo || '').trim();
        const variable = String(r.variable || '').trim();
        if (!modo || !variable) return;

        if (!result[modo]) result[modo] = [];
        result[modo].push({
          variable,
          etiqueta: String(r.etiqueta || variable).trim() || variable,
          tipo: String(r.tipo || 'NUMERO').trim().toUpperCase(),
          obligatorio: !!r.obligatorio,
          padre: String(r.depende_de || '').trim()
        });
      });

      return result;
    }

    // ── 6. OBTENER EMOJIS ────────────────────────────────────────────────────
    case 'obtenerEmojis': {
      const data = await fetchAllRows(() => db.from('config_emojis').select('*'));
      const result = { modos: {} as Record<string, string>, campanas: {} as Record<string, string>, variables: {} as Record<string, string> };

      (data || []).forEach((r: any) => {
        const tipo = String(r.tipo || '').trim().toUpperCase();
        const nombre = String(r.nombre || '').trim();
        const emoji = String(r.emoji || '').trim();
        if (!nombre || !emoji) return;

        if (tipo === 'MODO') result.modos[nombre] = emoji;
        else if (tipo === 'CAMPAÑA' || tipo === 'CAMPANA') result.campanas[nombre] = emoji;
        else if (tipo === 'VARIABLE') result.variables[nombre] = emoji;
      });

      return result;
    }

    // ── 7. OBTENER INDICADORES ───────────────────────────────────────────────
    case 'obtenerIndicadores': {
      const data = await fetchAllRows(() => db.from('config_indicadores').select('*'));
      return (data || []).map((r: any) => ({
        indicador: String(r.indicador || '').trim(),
        modo: String(r.modo || '').trim()
      })).filter((r: any) => r.indicador && r.modo);
    }

    // ── 8. OBTENER DESTINATARIOS ─────────────────────────────────────────────
    case 'obtenerDestinatarios': {
      const data = await fetchAllRows(() => db.from('config_destinatarios').select('*'));
      return (data || []).map((r: any) => ({
        chatId: String(r.chat_id || '').trim(),
        frecuencia: String(r.frecuencia || 'DIARIO').trim().toUpperCase(),
        activo: r.activo !== false
      })).filter((r: any) => r.chatId);
    }

    // ── 9. OBTENER LISTA USUARIOS ────────────────────────────────────────────
    case 'obtenerListaUsuarios': {
      const { data, error } = await db
        .from('usuarios')
        .select('usuario, nombre_apellido, estado')
        .neq('estado', 'Inactivo')
        .order('nombre_apellido', { ascending: true });

      if (error) throw error;
      return (data || []).map((r: any) => ({
        usuario: r.usuario,
        nombre: r.nombre_apellido || r.usuario
      }));
    }

    // ── 10. GUARDAR REGISTRO ─────────────────────────────────────────────────
    case 'guardarRegistro': {
      const pkg = args[0] || body?.pkg;
      if (!pkg || !Array.isArray(pkg.registros) || pkg.registros.length === 0) {
        return { success: false, message: 'Paquete de registros inválido o vacío.' };
      }

      const regs = pkg.registros;
      const rolUp = String(pkg.rol || '').toUpperCase().trim();
      const isOperatorRole = rolUp.includes('OPERADOR') || rolUp === '';
      const isPrivilegedBypass =
        !isOperatorRole &&
        (rolUp.includes('ANALISTA') ||
          rolUp.includes('ADMIN') ||
          rolUp.includes('SUPER') ||
          rolUp.includes('FUNDADOR') ||
          rolUp.includes('COORDINADOR') ||
          rolUp.includes('DEV'));

      // Verificación de duplicados para operadores (incluye 'Analista - Operador')
      if (!isPrivilegedBypass) {
        for (const d of regs) {
          const uOp = String(d.usuario || '').trim();
          const fRep = String(d.fechaReporte || '').trim();
          const cCamp = String(d.campana || '').trim();

          const { data: dups } = await db
            .from('registros')
            .select('id')
            .ilike('usuario_operador', uOp)
            .eq('fecha_reporte', fRep)
            .ilike('campana', cCamp)
            .limit(1);

          if (dups && dups.length > 0) {
            return {
              success: false,
              message: `⛔ Ya existe reporte de "${cCamp}" para el día ${fRep}.`
            };
          }
        }
      }

      // Validación matemática estricta en servidor: Efectivas + Fallidas = Totales (si el modo usa esas variables)
      for (const d of regs) {
        if (d.variables && typeof d.variables === 'object') {
          const v = d.variables;
          const hasTot = Object.prototype.hasOwnProperty.call(v, 'Llamadas Totales');
          const hasEf = Object.prototype.hasOwnProperty.call(v, 'Llamadas Efectivas');
          const hasFal = Object.prototype.hasOwnProperty.call(v, 'Llamadas Fallidas');
          if (hasTot && hasEf && hasFal) {
            const tot = Number(v['Llamadas Totales']) || 0;
            const ef = Number(v['Llamadas Efectivas']) || 0;
            const fal = Number(v['Llamadas Fallidas']) || 0;
            if (ef + fal !== tot) {
              return {
                success: false,
                message: `⛔ Inconsistencia matemática en "${d.modo}": Llamadas Efectivas (${ef}) + Llamadas Fallidas (${fal}) = ${ef + fal}, pero Llamadas Totales es ${tot}. Deben coincidir exactamente.`
              };
            }
          }
        }
      }

      // Preparar filas
      const nowIso = new Date().toISOString();
      const rowsToInsert = regs.map((d: any) => {
        let ef = d.efectivas;
        let kVal = d.municipios;
        const mUp = String(d.modo || '').toUpperCase();
        const esCustom = (d.variables && typeof d.variables === 'object' && Object.keys(d.variables).length > 0);

        if (mUp.includes('ESPECIAL') || mUp.includes('ESEQUIBO') ||
            mUp.includes('ANALISTA') || mUp.includes('CUALITATIV') || esCustom) {
          ef = d.efectivas;
          kVal = d.detalle;
        }

        const efVal = (ef !== undefined && ef !== '') ? parseInt(ef) || 0 : 0;

        return {
          id_operador: String(d.idOperador || 'S/ID'),
          fecha_registro: nowIso,
          fecha_reporte: String(d.fechaReporte || ''),
          usuario_operador: String(d.usuario || '').toUpperCase().trim(),
          modo_trabajo: String(d.modo || '').trim(),
          campana: String(d.campana || '').trim(),
          llamadas_efectivas: efVal,
          llamadas_totales: parseInt(d.totales) || 0,
          incidencias_reportadas: parseInt(d.incidencias) || 0,
          estados_abarcados: String(d.estados || ''),
          municipios_detalles: kVal ? String(kVal) : '',
          variables: (d.variables && typeof d.variables === 'object') ? d.variables : {}
        };
      });

      const { error: insertErr } = await db.from('registros').insert(rowsToInsert);
      if (insertErr) throw insertErr;

      // Notificar a Telegram (respetando plantillas personalizadas y visibilidad por modo)
      let telegramSent = false;
      let telegramSkippedByConfig = false;
      let telegramError: string | null = null;
      try {
        const uFirst = regs[0].usuario;
        const { data: uData } = await db
          .from('usuarios')
          .select('*')
          .ilike('usuario', String(uFirst).trim())
          .limit(1);

        const userInfo = uData && uData.length > 0 ? {
          nombre: uData[0].nombre_apellido || uData[0].usuario,
          rol: uData[0].rol,
          turno: uData[0].turno
        } : {
          nombre: uFirst,
          rol: pkg.rol || 'Operador',
          turno: pkg.turnoUsuario || 'DIURNO'
        };

        const [emojis, varDefsRaw, indicadoresRaw, templatesRes] = await Promise.all([
          handleOrianaAction('obtenerEmojis', [], {}, db),
          handleOrianaAction('obtenerTodasVariables', [], {}, db),
          handleOrianaAction('obtenerIndicadores', [], {}, db),
          handleOrianaAction('obtenerPlantillasTelegram', [], {}, db)
        ]);

        const templatesMap: Record<string, TelegramModeTemplate> = {};
        (Array.isArray(templatesRes) ? templatesRes : []).forEach((t: any) => {
          if (t?.modo) {
            const norm = normalizeTelegramTemplate(t, t.modo);
            templatesMap[t.modo] = norm;
            templatesMap[String(t.modo).toUpperCase()] = norm;
          }
        });

        const telegramMsg = construirMensajeTelegram(
          regs,
          false,
          pkg.turnoUsuario || 'DIURNO',
          userInfo,
          {},
          emojis,
          varDefsRaw,
          indicadoresRaw,
          templatesMap
        );

        if (!telegramMsg) {
          telegramSkippedByConfig = true;
        } else {
          const tgResult = await enviarTelegramDirectoDetallado(telegramMsg);
          telegramSent = tgResult.ok;
          if (!tgResult.ok) {
            telegramError = tgResult.error || 'Error enviando mensaje a Telegram';
            await encolarMensajeTelegram(
              {
                msg: telegramMsg,
                mensaje: telegramMsg,
                registros: rowsToInsert,
                error: telegramError
              },
              'PENDIENTE',
              db
            );
            void recordErrorLog(
              {
                module: 'oriana',
                route: '/api/oriana/guardarRegistro',
                actionTrigger: 'ORIANA:telegram_send',
                message: telegramError,
                httpStatus: tgResult.status || 500,
                severity: 'warning',
                source: 'api',
              },
              db
            );
          }
        }
      } catch (tgErr: any) {
        telegramError = tgErr?.message || 'Excepción en despacho a Telegram';
        console.warn('Advertencia en notificación Telegram:', tgErr);
      }

      return {
        success: true,
        telegramSent,
        telegramSkippedByConfig,
        telegramError,
        message: telegramSkippedByConfig
          ? '✅ Reporte guardado en la base de datos (emisión a Telegram oculta según personalización de este modo).'
          : telegramSent
            ? '✅ Reporte guardado y enviado al grupo de Telegram exitosamente.'
            : '✅ Reporte guardado en la base de datos (⚠️ pendiente de envío a Telegram; verificar TELEGRAM_BOT_TOKEN).'
      };
    }

    // ── 11. OBTENER DATOS DASHBOARD ──────────────────────────────────────────
    case 'obtenerDatosDashboard': {
      const f1 = args[0] || body?.f1;
      const f2 = args[1] || body?.f2;
      const usuario = args[2] || body?.usuario || 'TODOS';

      if (!f1 || !f2) {
        return { success: false, message: 'Rango de fechas requerido' };
      }

      const [varDefs, metasRes] = await Promise.all([
        fetchAllRows(() => db.from('config_variables').select('variable, etiqueta')),
        db.from('oriana_metas_modos').select('*').eq('activo', true),
      ]);
      const labelMap: Record<string, string> = {};
      (varDefs || []).forEach((v: any) => {
        labelMap[v.variable] = v.etiqueta || v.variable;
      });

      const data = await fetchAllRows(() => {
        let q = db
          .from('registros')
          .select('modo_trabajo, usuario_operador, llamadas_efectivas, llamadas_totales, variables, fecha_reporte')
          .gte('fecha_reporte', f1)
          .lte('fecha_reporte', f2);

        if (usuario !== 'TODOS' && usuario) {
          q = q.ilike('usuario_operador', usuario.trim());
        }
        return q;
      });

      const map: Record<string, { efectivas: number; totales: number; registros: number; vars: Record<string, number> }> = {};
      const mapVars: Record<string, number> = {};
      let totalEfec = 0;
      let totalTot = 0;

      (data || []).forEach((r: any) => {
        const modo = String(r.modo_trabajo || '').trim().toUpperCase();
        const efec = parseInt(r.llamadas_efectivas) || 0;
        const tot = parseInt(r.llamadas_totales) || 0;

        if (!map[modo]) map[modo] = { efectivas: 0, totales: 0, registros: 0, vars: {} };
        map[modo].efectivas += efec;
        map[modo].totales += tot;
        map[modo].registros += 1;
        totalEfec += efec;
        totalTot += tot;

        const vars = (r.variables && typeof r.variables === 'object') ? r.variables : {};
        Object.keys(vars).forEach(k => {
          const num = parseFloat(vars[k]);
          if (!isNaN(num)) {
            mapVars[k] = (mapVars[k] || 0) + num;
            map[modo].vars[k] = (map[modo].vars[k] || 0) + num;
          }
        });
      });

      const daysCount = countBusinessDaysInclusive(f1, f2);
      const metasByModo: Record<string, any> = {};
      (metasRes?.data || []).forEach((mt: any) => {
        if (mt?.modo && Number(mt.meta_diaria) > 0) {
          metasByModo[String(mt.modo).trim().toUpperCase()] = mt;
        }
      });

      const metasProgreso = Object.keys(metasByModo).map((mKey) => {
        const mt = metasByModo[mKey];
        const mStats = map[mKey] || { efectivas: 0, totales: 0, registros: 0, vars: {} };
        const varObj = String(mt.variable_objetivo || '').trim();
        let actual = mStats.efectivas;
        if (varObj && varObj !== '__EFECTIVAS__') {
          if (varObj === '__REGISTROS__') actual = mStats.registros;
          else actual = Number(mStats.vars[varObj] || 0);
        }
        const metaDiaria = Number(mt.meta_diaria) || 0;
        const metaPeriodo = metaDiaria * daysCount;
        const pct = metaPeriodo > 0 ? Math.round((actual / metaPeriodo) * 1000) / 10 : 0;
        return {
          modo: mt.modo,
          variableObjetivo: varObj || 'Efectivas / Principal',
          unidadLabel: mt.unidad_label || 'unidades',
          metaDiaria,
          metaPeriodo,
          diasHabiles: daysCount,
          actual,
          pct,
        };
      }).sort((a, b) => b.pct - a.pct);

      const arr = Object.keys(map)
        .map(k => ({
          modo: k,
          efectivas: map[k].efectivas,
          totales: map[k].totales,
          registros: map[k].registros,
          metaPeriodo: metasByModo[k] ? Number(metasByModo[k].meta_diaria) * daysCount : null,
        }))
        .sort((a, b) => b.efectivas - a.efectivas);

      const variablesTotales = Object.keys(mapVars)
        .map(k => ({ variable: k, etiqueta: labelMap[k] || k, total: mapVars[k] }))
        .sort((a, b) => b.total - a.total);

      return { datos: arr, totalEfec, totalTot, variablesTotales, metasProgreso, diasHabiles: daysCount };
    }

    // ── 12. OBTENER REGISTROS ADMIN ──────────────────────────────────────────
    case 'obtenerRegistrosAdmin': {
      const p = parseInt(args[0]) || 1;
      const c = parseInt(args[1]) || 20;
      const t1 = args[2] ? String(args[2]).toLowerCase().trim() : '';
      const t2 = args[3] ? String(args[3]).toLowerCase().trim() : '';
      const fd = args[4] ? String(args[4]).trim() : '';
      const arrModos = Array.isArray(args[5]) ? args[5].map((m: any) => String(m).toUpperCase().trim()) : [];
      const arrOps = Array.isArray(args[6]) ? args[6].map((o: any) => String(o).toUpperCase().trim()) : [];
      const tipoTabla = args[7] || '';
      const arrTurnos = Array.isArray(args[8]) ? args[8].map((t: any) => String(t).toUpperCase().trim()) : [];

      const uData = await fetchAllRows(() => db.from('usuarios').select('usuario, turno'));
      const dictTurnos: Record<string, string> = {};
      (uData || []).forEach((u: any) => {
        dictTurnos[String(u.usuario).toLowerCase().trim()] = String(u.turno || 'MAÑANA').toUpperCase().trim();
      });

      const data = await fetchAllRows(() => {
        let query = db.from('registros').select('*');
        if (fd) query = query.eq('fecha_reporte', fd);
        if (arrModos.length > 0) query = query.in('modo_trabajo', arrModos);
        if (arrOps.length > 0) query = query.in('usuario_operador', arrOps);
        return query.order('id', { ascending: false });
      });

      const filtered = (data || []).filter((r: any) => {
        const uKey = String(r.usuario_operador || '').toLowerCase().trim();
        const turnoOp = dictTurnos[uKey] || 'MAÑANA';
        const mRow = String(r.modo_trabajo || '').toUpperCase().trim();
        const isAnalyst = mRow.includes('ANALISTA') || mRow.includes('CUALITATIV');

        if (tipoTabla === 'ANALISTAS' && !isAnalyst) return false;
        if (tipoTabla === 'REGULARES' && isAnalyst) return false;
        if (arrTurnos.length > 0 && !arrTurnos.includes(turnoOp)) return false;

        const strRow = `${r.usuario_operador} ${r.modo_trabajo} ${r.campana} ${r.estados_abarcados} ${r.municipios_detalles}`.toLowerCase();
        if (t1 && !strRow.includes(t1)) return false;
        if (t2 && !strRow.includes(t2)) return false;

        return true;
      });

      const total = filtered.length;
      const pags = Math.ceil(total / c) || 1;
      const curP = Math.min(Math.max(1, p), pags);
      const slice = filtered.slice((curP - 1) * c, curP * c);

      const datos = slice.map((r: any) => {
        const uKey = String(r.usuario_operador || '').toLowerCase().trim();
        return {
          rowId: r.id,
          id: r.id_operador || 'S/ID',
          fecha: formatDateDDMMYYYY(r.fecha_reporte),
          usuario: r.usuario_operador,
          turno: dictTurnos[uKey] || 'MAÑANA',
          modo: r.modo_trabajo,
          campana: r.campana,
          efectivas: r.llamadas_efectivas,
          totales: r.llamadas_totales,
          incidencias: r.incidencias_reportadas,
          estados: r.estados_abarcados,
          municipios: r.municipios_detalles,
          adminEf: r.admin_efectivas,
          adminInc: r.admin_incidencias,
          variables: r.variables
        };
      });

      return {
        datos,
        total,
        pags,
        p: curP
      };
    }

    // ── 13. GUARDAR VALIDACIÓN ADMIN ─────────────────────────────────────────
    case 'guardarValidacionAdmin': {
      const rowId = args[0] || body?.rowId;
      const ef = args[1] !== undefined ? args[1] : body?.ef;
      const inc = args[2] !== undefined ? args[2] : body?.inc;
      const user = args[3] || body?.user || 'Admin';
      const rol = args[4] || body?.rol || '';

      if (!rowId) return { success: false, message: 'Fila inválida' };

      const efVal = (ef !== '' && ef !== null && ef !== undefined) ? Number(ef) : null;
      const incVal = (inc !== '' && inc !== null && inc !== undefined) ? Number(inc) : null;

      const { error: updErr } = await db
        .from('registros')
        .update({
          admin_efectivas: efVal,
          admin_incidencias: incVal
        })
        .eq('id', rowId);

      if (updErr) throw updErr;

      await db.from('logs_auditoria').insert({
        usuario: user,
        accion: 'VALIDACIÓN INDIVIDUAL',
        detalle: `Fila ID ${rowId}: Efec=${ef}, Inc=${inc}`,
        rol: rol || ''
      });

      return { success: true };
    }

    // ── 14. GUARDAR VALIDACIÓN MASIVA ────────────────────────────────────────
    case 'guardarValidacionMasiva': {
      const lista = args[0] || body?.lista || [];
      const user = args[1] || body?.user || 'Admin';
      const rol = args[2] || body?.rol || '';

      let actualizados = 0;
      for (const item of lista) {
        if (item.rowId) {
          const efVal = (item.efectivas !== '' && item.efectivas !== null && item.efectivas !== undefined) ? Number(item.efectivas) : null;
          const incVal = (item.incidencias !== '' && item.incidencias !== null && item.incidencias !== undefined) ? Number(item.incidencias) : null;

          const { error } = await db
            .from('registros')
            .update({
              admin_efectivas: efVal,
              admin_incidencias: incVal
            })
            .eq('id', item.rowId);

          if (!error) actualizados++;
        }
      }

      await db.from('logs_auditoria').insert({
        usuario: user,
        accion: 'VALIDACIÓN MASIVA',
        detalle: `${actualizados} filas actualizadas`,
        rol: rol || ''
      });

      return { success: true, actualizados };
    }

    // ── 15. GUARDAR NUEVA CONFIGURACIÓN ──────────────────────────────────────
    case 'guardarNuevaConfiguracion': {
      const modo = args[0] || body?.modo;
      const payload = args[1] !== undefined ? args[1] : body?.payload;

      if (!modo || String(modo).trim().toLowerCase().includes('seleccione un modo')) {
        return { success: false, message: 'Debe seleccionar o escribir un modo válido.' };
      }

      let campanasStr = '';
      if (typeof payload === 'string') {
        campanasStr = payload;
      } else if (payload && typeof payload === 'object') {
        const camps = Array.isArray(payload.campanas) ? payload.campanas : [];
        campanasStr = camps.join(', ');
      }

      const { error } = await db.from('configuracion').upsert({
        modo: String(modo).trim(),
        campanas: campanasStr,
        updated_at: new Date().toISOString()
      }, { onConflict: 'modo' });

      if (error) throw error;
      return { success: true, message: 'Configuración guardada exitosamente.' };
    }

    // ── 16. GUARDAR VARIABLES MODO ───────────────────────────────────────────
    case 'guardarVariablesModo': {
      const modo = args[0] || body?.modo;
      const lista = args[1] || body?.lista || [];

      if (!modo || String(modo).trim().toLowerCase().includes('seleccione un modo')) {
        return { success: false, message: 'Debe seleccionar o escribir un modo válido.' };
      }
      const mBusca = String(modo).trim();

      await db.from('config_variables').delete().eq('modo', mBusca);

      if (Array.isArray(lista) && lista.length > 0) {
        const rows = lista.map((v: any) => {
          const variable = String(v.variable || '').trim();
          return {
            modo: mBusca,
            variable,
            etiqueta: String(v.etiqueta || '').trim() || variable,
            tipo: String(v.tipo || '').toUpperCase() === 'TEXTO' ? 'TEXTO' : 'NUMERO',
            obligatorio: v.obligatorio === true || String(v.obligatorio).toUpperCase() === 'SI',
            depende_de: String(v.padre || '').trim()
          };
        }).filter((r: any) => r.variable);

        if (rows.length > 0) {
          const { error: insErr } = await db.from('config_variables').insert(rows);
          if (insErr) throw insErr;
        }
      }

      return { success: true, message: 'Variables de evaluación guardadas correctamente.' };
    }

    // ── 17. GUARDAR ÁREAS ────────────────────────────────────────────────────
    case 'guardarAreas': {
      const lista = args[0] || body?.areas || [];
      await db.from('areas_trabajo').delete().neq('id_area', 'dummy_never_match');

      if (Array.isArray(lista) && lista.length > 0) {
        const rows = lista.map((a: any, idx: number) => ({
          id_area: String(a.id || idx + 1),
          nombre_area: String(a.nombre || '').trim()
        })).filter((r: any) => r.nombre_area);

        if (rows.length > 0) {
          const { error } = await db.from('areas_trabajo').insert(rows);
          if (error) throw error;
        }
      }

      return { success: true, message: 'Áreas guardadas correctamente.' };
    }

    // ── 18. GUARDAR REGLAS DE ACCESO ─────────────────────────────────────────
    case 'guardarReglasAcceso': {
      const rulesData = args[0] || body?.rules || {};
      const superRulesData = args[1] || body?.superRules || null;
      const rows = Object.keys(rulesData).map(perfil => {
        const list = rulesData[perfil];
        const val = (Array.isArray(list) && list.length === 1 && list[0] === '*') ? '*' : (Array.isArray(list) ? list.join(',') : String(list));
        return {
          perfil: perfil.toUpperCase().trim(),
          modos_permitidos: val
        };
      });

      if (superRulesData && typeof superRulesData === 'object') {
        rows.push({
          perfil: '__SUPER_RULES__',
          modos_permitidos: JSON.stringify({
            analistasTodos: superRulesData.analistasTodos !== false,
            todosModos: superRulesData.todosModos === true
          })
        });
      }

      for (const row of rows) {
        const { error } = await db.from('reglas_acceso').upsert(row, { onConflict: 'perfil' });
        if (error) throw error;
      }

      return { success: true, message: 'Reglas y super reglas de acceso guardadas correctamente.' };
    }

    // ── 19. GUARDAR EMOJIS ───────────────────────────────────────────────────
    case 'guardarEmojis': {
      const lista = args[0] || body?.lista || [];
      await db.from('config_emojis').delete().neq('id', 0);

      if (Array.isArray(lista) && lista.length > 0) {
        const rows = lista.map((e: any) => ({
          tipo: String(e.tipo || '').trim().toUpperCase(),
          nombre: String(e.nombre || '').trim(),
          emoji: String(e.emoji || '').trim()
        })).filter((r: any) => r.nombre && r.emoji);

        if (rows.length > 0) {
          const { error } = await db.from('config_emojis').insert(rows);
          if (error) throw error;
        }
      }

      return { success: true, message: 'Repositorio de emojis guardado correctamente.' };
    }

    // ── 20. GUARDAR INDICADORES ──────────────────────────────────────────────
    case 'guardarIndicadores': {
      const lista = args[0] || body?.lista || [];
      await db.from('config_indicadores').delete().neq('id', 0);

      if (Array.isArray(lista) && lista.length > 0) {
        const rows = lista.map((i: any) => ({
          indicador: String(i.indicador || '').trim(),
          modo: String(i.modo || '').trim().toUpperCase()
        })).filter((r: any) => r.indicador && r.modo);

        if (rows.length > 0) {
          const { error } = await db.from('config_indicadores').insert(rows);
          if (error) throw error;
        }
      }

      return { success: true, message: 'Indicadores macro guardados correctamente.' };
    }

    // ── 21. GUARDAR DESTINATARIOS ────────────────────────────────────────────
    case 'guardarDestinatarios': {
      const lista = args[0] || body?.lista || [];
      await db.from('config_destinatarios').delete().neq('id', 0);

      if (Array.isArray(lista) && lista.length > 0) {
        const seen = new Set<string>();
        const rows = lista
          .map((d: any) => ({
            chat_id: String(d.chatId || '').trim(),
            frecuencia: String(d.frecuencia || 'DIARIO').trim().toUpperCase() === 'SEMANAL' ? 'SEMANAL' : 'DIARIO',
            activo: d.activo !== false
          }))
          .filter((r: any) => {
            if (!r.chat_id) return false;
            const k = `${r.chat_id}__${r.frecuencia}`;
            if (seen.has(k)) return false;
            seen.add(k);
            return true;
          });

        if (rows.length > 0) {
          const { error } = await db.from('config_destinatarios').insert(rows);
          if (error) throw error;
        }
      }

      return { success: true, message: 'Destinatarios guardados correctamente.' };
    }

    // ── 22. GENERAR REPORTE XLSX MULTI-PESTAÑA REAL (.xlsx) ──────────────────
    case 'generarReporteXLSX': {
      const f1 = args[0] || body?.f1;
      const f2 = args[1] || body?.f2;
      const fm = args[2] || body?.fm || 'TODOS';

      const [data, indicadoresRaw, varDefsRaw, usuariosRaw] = await Promise.all([
        fetchAllRows(() => {
          let q = db.from('registros').select('*');
          if (f1) q = q.gte('fecha_reporte', f1);
          if (f2) q = q.lte('fecha_reporte', f2);
          if (fm !== 'TODOS' && fm) q = q.eq('modo_trabajo', fm);
          return q.order('fecha_reporte', { ascending: true });
        }),
        handleOrianaAction('obtenerIndicadores', [], {}, db),
        handleOrianaAction('obtenerTodasVariables', [], {}, db),
        fetchAllRows(() => db.from('usuarios').select('usuario, nombre_apellido, turno, institucion')),
      ]);

      const turnoByUser: Record<string, { turno: string; nombre: string }> = {};
      (usuariosRaw || []).forEach((u: any) => {
        const k1 = String(u.usuario || '').trim().toUpperCase();
        const k2 = String(u.nombre_apellido || '').trim().toUpperCase();
        const info = { turno: u.turno || 'Diurno', nombre: u.nombre_apellido || u.usuario || '' };
        if (k1) turnoByUser[k1] = info;
        if (k2) turnoByUser[k2] = info;
      });

      const indByModo: Record<string, string> = {};
      (indicadoresRaw || []).forEach((ind: any) => {
        const mKey = String(ind.modo || '').trim().toUpperCase();
        if (mKey && ind.indicador) {
          indByModo[mKey] = indByModo[mKey] ? `${indByModo[mKey]} / ${ind.indicador}` : String(ind.indicador).trim();
        }
      });

      // Descubrir todas las variables personalizadas presentes en el dataset
      const allVarKeys: string[] = [];
      const seenVarKeys = new Set<string>();
      const registerVarKey = (k: string) => {
        if (!k || seenVarKeys.has(k)) return;
        seenVarKeys.add(k);
        allVarKeys.push(k);
      };
      Object.values(varDefsRaw || {}).forEach((arr: any) => {
        (Array.isArray(arr) ? arr : []).forEach((v: any) => registerVarKey(String(v.variable || '').trim()));
      });
      (data || []).forEach((r: any) => {
        const vObj = r.variables && typeof r.variables === 'object' ? r.variables : {};
        Object.keys(vObj).forEach((k) => registerVarKey(k));
      });

      // 1) Hoja: Resumen Indicadores
      const indAgg: Record<string, {
        indicador: string;
        modo: string;
        registros: number;
        operadores: Set<string>;
        efectivas: number;
        totales: number;
        incidencias: number;
        vars: Record<string, number>;
      }> = {};

      // 2) Hoja: Ranking Operadores
      const opAgg: Record<string, {
        operador: string;
        turno: string;
        registros: number;
        modos: Set<string>;
        efectivas: number;
        totales: number;
        incidencias: number;
        vars: Record<string, number>;
      }> = {};

      // Agrupar filas por Indicador/Modo para hojas individuales
      const byIndicatorGroup: Record<string, { title: string; modo: string; rows: any[] }> = {};

      (data || []).forEach((r: any) => {
        const modoRaw = String(r.modo_trabajo || 'SIN MODO').trim();
        const modoUp = modoRaw.toUpperCase();
        const indNombre = indByModo[modoUp] || modoRaw;
        const opKey = String(r.usuario_operador || 'DESCONOCIDO').trim().toUpperCase();
        const opInfo = turnoByUser[opKey];
        const ef = Number(r.llamadas_efectivas) || 0;
        const tot = Number(r.llamadas_totales) || 0;
        const inc = Number(r.incidencias_reportadas) || 0;
        const vObj = r.variables && typeof r.variables === 'object' ? r.variables : {};

        if (!indAgg[modoUp]) {
          indAgg[modoUp] = {
            indicador: indNombre,
            modo: modoRaw,
            registros: 0,
            operadores: new Set(),
            efectivas: 0,
            totales: 0,
            incidencias: 0,
            vars: {},
          };
        }
        const ia = indAgg[modoUp];
        ia.registros++;
        ia.operadores.add(opKey);
        ia.efectivas += ef;
        ia.totales += tot;
        ia.incidencias += inc;

        if (!opAgg[opKey]) {
          opAgg[opKey] = {
            operador: opInfo?.nombre || opKey,
            turno: opInfo?.turno || 'Diurno',
            registros: 0,
            modos: new Set(),
            efectivas: 0,
            totales: 0,
            incidencias: 0,
            vars: {},
          };
        }
        const oa = opAgg[opKey];
        oa.registros++;
        oa.modos.add(modoRaw);
        oa.efectivas += ef;
        oa.totales += tot;
        oa.incidencias += inc;

        Object.entries(vObj).forEach(([k, val]) => {
          const n = Number(val);
          if (Number.isFinite(n)) {
            ia.vars[k] = (ia.vars[k] || 0) + n;
            oa.vars[k] = (oa.vars[k] || 0) + n;
          }
        });

        if (!byIndicatorGroup[modoUp]) {
          byIndicatorGroup[modoUp] = { title: indNombre, modo: modoRaw, rows: [] };
        }
        byIndicatorGroup[modoUp].rows.push(r);
      });

      const sheets: ExcelSheet[] = [];

      // Sheet 1: Resumen Indicadores
      sheets.push({
        name: 'Resumen Indicadores',
        columns: [
          { key: 'indicador', header: 'Indicador Macro', width: 28 },
          { key: 'modo', header: 'Modo de Trabajo', width: 28 },
          { key: 'registros', header: 'Reportes', width: 12 },
          { key: 'operadores', header: 'Operadores Activos', width: 18 },
          { key: 'efectivas', header: 'Efectivas / Principal', width: 20 },
          { key: 'totales', header: 'Llamadas Totales', width: 18 },
          { key: 'incidencias', header: 'Incidencias', width: 14 },
          { key: 'variablesResumen', header: 'Totales de Variables', width: 42 },
        ],
        rows: Object.values(indAgg)
          .sort((a, b) => b.registros - a.registros)
          .map((ia) => ({
            indicador: ia.indicador,
            modo: ia.modo,
            registros: ia.registros,
            operadores: ia.operadores.size,
            efectivas: ia.efectivas,
            totales: ia.totales,
            incidencias: ia.incidencias,
            variablesResumen: Object.entries(ia.vars)
              .map(([k, v]) => `${k}: ${v}`)
              .join(' | '),
          })),
      });

      // Sheet 2: Ranking Operadores
      sheets.push({
        name: 'Ranking Operadores',
        columns: [
          { key: 'operador', header: 'Operador / Analista', width: 28 },
          { key: 'turno', header: 'Turno / Sede', width: 16 },
          { key: 'registros', header: 'Reportes Enviados', width: 18 },
          { key: 'modos', header: 'Modos Trabajados', width: 32 },
          { key: 'efectivas', header: 'Total Efectivas / Act.', width: 20 },
          { key: 'totales', header: 'Total Llamadas', width: 16 },
          { key: 'incidencias', header: 'Incidencias', width: 14 },
          { key: 'variablesResumen', header: 'Variables Acumuladas', width: 42 },
        ],
        rows: Object.values(opAgg)
          .sort((a, b) => b.efectivas - a.efectivas || b.registros - a.registros)
          .map((oa) => ({
            operador: oa.operador,
            turno: oa.turno,
            registros: oa.registros,
            modos: Array.from(oa.modos).join(', '),
            efectivas: oa.efectivas,
            totales: oa.totales,
            incidencias: oa.incidencias,
            variablesResumen: Object.entries(oa.vars)
              .map(([k, v]) => `${k}: ${v}`)
              .join(' | '),
          })),
      });

      // Sheet 3: Base Completa (con TODAS las variables expandidas como columnas)
      sheets.push({
        name: 'Base Completa',
        columns: [
          { key: 'id', header: 'ID', width: 10 },
          { key: 'fecha_reporte', header: 'Fecha Reporte', width: 15 },
          { key: 'usuario', header: 'Operador', width: 24 },
          { key: 'turno', header: 'Turno', width: 14 },
          { key: 'indicador', header: 'Indicador Macro', width: 24 },
          { key: 'modo', header: 'Modo de Trabajo', width: 26 },
          { key: 'campana', header: 'Campaña / Actividad', width: 34 },
          { key: 'efectivas', header: 'Efectivas / Principal', width: 18 },
          { key: 'totales', header: 'Llamadas Totales', width: 16 },
          { key: 'incidencias', header: 'Incidencias', width: 13 },
          ...allVarKeys.map((k) => ({ key: `v__${k}`, header: k, width: 18 })),
          { key: 'estados', header: 'Estados Abarcados', width: 28 },
          { key: 'detalles', header: 'Municipios / Detalles', width: 36 },
          { key: 'val_efec', header: 'Val. Efec Admin', width: 16 },
          { key: 'val_inc', header: 'Val. Inc Admin', width: 16 },
        ],
        rows: (data || []).map((r: any) => {
          const opKey = String(r.usuario_operador || '').trim().toUpperCase();
          const modoUp = String(r.modo_trabajo || '').trim().toUpperCase();
          const vObj = r.variables && typeof r.variables === 'object' ? r.variables : {};
          const rowObj: Record<string, any> = {
            id: r.id,
            fecha_reporte: r.fecha_reporte || '',
            usuario: r.usuario_operador || '',
            turno: turnoByUser[opKey]?.turno || 'Diurno',
            indicador: indByModo[modoUp] || r.modo_trabajo || '',
            modo: r.modo_trabajo || '',
            campana: r.campana || '',
            efectivas: Number(r.llamadas_efectivas) || 0,
            totales: Number(r.llamadas_totales) || 0,
            incidencias: Number(r.incidencias_reportadas) || 0,
            estados: r.estados_abarcados || '',
            detalles: r.municipios_detalles || '',
            val_efec: r.admin_efectivas ?? '',
            val_inc: r.admin_incidencias ?? '',
          };
          allVarKeys.forEach((k) => {
            rowObj[`v__${k}`] = vObj[k] !== undefined && vObj[k] !== null ? vObj[k] : '';
          });
          return rowObj;
        }),
      });

      // Sheets 4..N: Una hoja dedicada por cada Indicador / Modo con sus variables propias
      Object.values(byIndicatorGroup)
        .sort((a, b) => b.rows.length - a.rows.length)
        .slice(0, 15)
        .forEach((grp) => {
          const modoDefs = (varDefsRaw?.[grp.modo] || varDefsRaw?.[grp.modo.toUpperCase()] || []) as any[];
          const grpVarKeys: string[] = [];
          const grpSeen = new Set<string>();
          modoDefs.forEach((vd: any) => {
            const k = String(vd.variable || '').trim();
            if (k && !grpSeen.has(k)) {
              grpSeen.add(k);
              grpVarKeys.push(k);
            }
          });
          grp.rows.forEach((r: any) => {
            const vObj = r.variables && typeof r.variables === 'object' ? r.variables : {};
            Object.keys(vObj).forEach((k) => {
              if (k && !grpSeen.has(k)) {
                grpSeen.add(k);
                grpVarKeys.push(k);
              }
            });
          });

          const hasVars = grpVarKeys.length > 0;
          sheets.push({
            name: grp.title || grp.modo,
            columns: [
              { key: 'fecha_reporte', header: 'Fecha', width: 14 },
              { key: 'usuario', header: 'Operador', width: 24 },
              { key: 'campana', header: 'Campaña / Actividad', width: 34 },
              ...(hasVars
                ? grpVarKeys.map((k) => ({ key: `v__${k}`, header: k, width: 18 }))
                : [
                    { key: 'efectivas', header: 'Efectivas / Act.', width: 16 },
                    { key: 'totales', header: 'Totales', width: 14 },
                    { key: 'incidencias', header: 'Incidencias', width: 14 },
                  ]),
              { key: 'estados', header: 'Estados Abarcados', width: 26 },
              { key: 'detalles', header: 'Detalles / Observaciones', width: 34 },
              { key: 'val_efec', header: 'Val. Efec Admin', width: 15 },
            ],
            rows: grp.rows.map((r: any) => {
              const vObj = r.variables && typeof r.variables === 'object' ? r.variables : {};
              const out: Record<string, any> = {
                fecha_reporte: r.fecha_reporte || '',
                usuario: r.usuario_operador || '',
                campana: r.campana || '',
                efectivas: Number(r.llamadas_efectivas) || 0,
                totales: Number(r.llamadas_totales) || 0,
                incidencias: Number(r.incidencias_reportadas) || 0,
                estados: r.estados_abarcados || '',
                detalles: r.municipios_detalles || '',
                val_efec: r.admin_efectivas ?? '',
              };
              grpVarKeys.forEach((k) => {
                out[`v__${k}`] = vObj[k] !== undefined && vObj[k] !== null ? vObj[k] : '';
              });
              return out;
            }),
          });
        });

      const xlsxBytes = buildXlsxUint8Array(sheets);
      const base64 = Buffer.from(xlsxBytes).toString('base64');
      const filename = `Reporte_Oriana_${f1 || 'inicio'}_${f2 || 'fin'}.xlsx`;

      return { success: true, base64, filename, sheetsCount: sheets.length, totalRows: (data || []).length };
    }

    // ── 23. SEMÁFORO DE CUMPLIMIENTO EN VIVO ASYS ↔ ORIANA ───────────────────
    case 'obtenerSemaforoCumplimiento': {
      const fecha = String(args[0] || body?.fecha || getTodayVetYmd()).trim().slice(0, 10);
      const weekMonday = getMondayOfYmd(fecha);
      const dayStartIso = `${fecha}T00:00:00-04:00`;
      const dayEndIso = `${fecha}T23:59:59.999-04:00`;

      const [{ data: usuarios }, { data: profiles }, { data: asistencias }, { data: registros }, { data: weeklyDist }] =
        await Promise.all([
          db.from('usuarios').select('usuario, nombre_apellido, rol, sub_rol, turno, institucion, estado, user_id, id_user, email'),
          db.from('profiles').select('id, is_active'),
          db
            .from('asistencias')
            .select('id_usuario, nombre_completo, tipo, timestamp, turno, institucion')
            .gte('timestamp', dayStartIso)
            .lte('timestamp', dayEndIso)
            .order('timestamp', { ascending: true }),
          db
            .from('registros')
            .select('usuario_operador, id_operador, modo_trabajo, campana, fecha_registro, llamadas_efectivas')
            .eq('fecha_reporte', fecha),
          db
            .from('asys_distribucion_semanal')
            .select('user_id, sede_codigo, hora_entrada, hora_salida, area_nombre')
            .eq('semana_inicio', weekMonday),
        ]);

      const inactiveProfiles = new Set<string>();
      (profiles || []).forEach((p: any) => {
        if (p?.id && p.is_active === false) inactiveProfiles.add(String(p.id).toLowerCase());
      });

      const weeklyByUid = new Map<string, any>();
      (weeklyDist || []).forEach((w: any) => {
        if (w?.user_id) weeklyByUid.set(String(w.user_id).toLowerCase(), w);
      });

      const isLeadership = (u: any) => {
        const s = `${u.rol || ''} ${u.sub_rol || ''} ${u.email || ''}`.toLowerCase();
        return (
          s.includes('superadmin') ||
          s.includes('fundador') ||
          s.includes('admin') ||
          s.includes('coordinador') ||
          s.includes('supervisor') ||
          s.includes('transitorio') ||
          s.includes('visitante') ||
          s.includes('transeunte') ||
          s.includes('brando')
        );
      };

      const activeOps = (usuarios || []).filter((u: any) => {
        if (String(u.estado || 'Activo').toLowerCase() === 'inactivo') return false;
        if (u.user_id && inactiveProfiles.has(String(u.user_id).toLowerCase())) return false;
        if (isLeadership(u)) return false;
        return true;
      });

      // Mapa de alias -> colaborador
      const aliasToUser = new Map<string, any>();
      activeOps.forEach((u: any) => {
        [u.user_id, u.id_user, u.usuario, u.email, u.nombre_apellido].forEach((k) => {
          const clean = String(k || '').trim().toLowerCase();
          if (clean) aliasToUser.set(clean, u);
        });
      });

      const resolveOp = (idVal: any, nameVal: any) => {
        const k1 = String(idVal || '').trim().toLowerCase();
        const k2 = String(nameVal || '').trim().toLowerCase();
        return (k1 && aliasToUser.get(k1)) || (k2 && aliasToUser.get(k2)) || null;
      };

      // Entradas de ASYS del día
      const entradaByUid = new Map<string, { horaEntrada: string; tieneSalida: boolean; horaSalida: string; user: any }>();
      (asistencias || []).forEach((a: any) => {
        const u = resolveOp(a.id_usuario, a.nombre_completo);
        if (!u) return;
        const key = String(u.user_id || u.usuario).toLowerCase();
        const tipoLow = String(a.tipo || '').toLowerCase();
        if (!entradaByUid.has(key)) {
          entradaByUid.set(key, { horaEntrada: '', tieneSalida: false, horaSalida: '', user: u });
        }
        const entry = entradaByUid.get(key)!;
        if (tipoLow === 'entrada' && !entry.horaEntrada) {
          entry.horaEntrada = formatVetTime(a.timestamp);
        }
        if (tipoLow === 'salida') {
          entry.tieneSalida = true;
          entry.horaSalida = formatVetTime(a.timestamp);
        }
      });

      // Reportes en Oriana del día
      const reportesByUid = new Map<string, { count: number; modos: Set<string>; ultimoHora: string; user: any }>();
      (registros || []).forEach((r: any) => {
        const u = resolveOp(r.usuario_operador, r.usuario_operador);
        const key = u ? String(u.user_id || u.usuario).toLowerCase() : `ext:${String(r.usuario_operador || '').toLowerCase()}`;
        if (!reportesByUid.has(key)) {
          reportesByUid.set(key, {
            count: 0,
            modos: new Set(),
            ultimoHora: '',
            user: u || { nombre_apellido: r.usuario_operador, usuario: r.usuario_operador, turno: 'N/A', institucion: '' },
          });
        }
        const rep = reportesByUid.get(key)!;
        rep.count++;
        if (r.modo_trabajo) rep.modos.add(String(r.modo_trabajo));
        if (r.fecha_registro) rep.ultimoHora = formatVetTime(r.fecha_registro);
      });

      const cumplieron: any[] = [];
      const pendientes: any[] = [];
      const sinEntradaConReporte: any[] = [];

      entradaByUid.forEach((asysInfo, key) => {
        if (!asysInfo.horaEntrada) return;
        const u = asysInfo.user;
        const wk = weeklyByUid.get(key);
        const sedeLabel = wk
          ? `${wk.sede_codigo} (${wk.hora_entrada} - ${wk.hora_salida})`
          : (u.turno || 'Diurno');
        const rep = reportesByUid.get(key);
        const item = {
          userId: u.user_id || u.usuario,
          usuario: u.usuario,
          nombre: u.nombre_apellido || u.usuario,
          turno: u.turno || 'Diurno',
          sedeHorario: sedeLabel,
          horaSalidaOficial: wk?.hora_salida || (String(u.turno || '').toLowerCase().includes('comp') || String(u.turno || '').toLowerCase().includes('mix') ? '18:00' : '16:00'),
          horaEntradaAsys: asysInfo.horaEntrada,
          horaSalidaAsys: asysInfo.horaSalida || '',
          reportesHoy: rep?.count || 0,
          modosReportados: rep ? Array.from(rep.modos).join(', ') : '',
          horaUltimoReporte: rep?.ultimoHora || '',
        };
        if (rep && rep.count > 0) cumplieron.push(item);
        else pendientes.push(item);
      });

      reportesByUid.forEach((rep, key) => {
        const asysInfo = entradaByUid.get(key);
        if (!asysInfo || !asysInfo.horaEntrada) {
          sinEntradaConReporte.push({
            usuario: rep.user.usuario,
            nombre: rep.user.nombre_apellido || rep.user.usuario,
            turno: rep.user.turno || 'Diurno',
            reportesHoy: rep.count,
            modosReportados: Array.from(rep.modos).join(', '),
            horaUltimoReporte: rep.ultimoHora || '',
          });
        }
      });

      cumplieron.sort((a, b) => a.nombre.localeCompare(b.nombre));
      pendientes.sort((a, b) => a.nombre.localeCompare(b.nombre));
      sinEntradaConReporte.sort((a, b) => a.nombre.localeCompare(b.nombre));

      const totalPresentes = cumplieron.length + pendientes.length;
      const pctCumplimiento = totalPresentes > 0 ? Math.round((cumplieron.length / totalPresentes) * 100) : 0;

      return {
        success: true,
        fecha,
        resumen: {
          totalPresentesAsys: totalPresentes,
          cumplieron: cumplieron.length,
          pendientes: pendientes.length,
          sinEntradaConReporte: sinEntradaConReporte.length,
          pctCumplimiento,
        },
        cumplieron,
        pendientes,
        sinEntradaConReporte,
      };
    }

    // ── 24. METAS DIARIAS POR MODO ───────────────────────────────────────────
    case 'obtenerMetasModos': {
      const { data, error } = await db.from('oriana_metas_modos').select('*').order('modo', { ascending: true });
      if (error) return [];
      return data || [];
    }

    case 'guardarMetasModos': {
      const lista = args[0] || body?.lista || [];
      const updatedBy = String(args[1] || body?.updatedBy || 'Admin');
      if (!Array.isArray(lista)) return { success: false, message: 'Lista de metas inválida.' };

      for (const item of lista) {
        const modo = String(item?.modo || '').trim();
        if (!modo) continue;
        const metaDiaria = Math.max(0, Number(item.meta_diaria ?? item.metaDiaria) || 0);
        const variableObjetivo = String(item.variable_objetivo ?? item.variableObjetivo ?? '').trim();
        const unidadLabel = String(item.unidad_label ?? item.unidadLabel ?? 'unidades').trim() || 'unidades';
        const activo = item.activo !== false && metaDiaria > 0;
        const { error } = await db.from('oriana_metas_modos').upsert(
          {
            modo,
            meta_diaria: metaDiaria,
            variable_objetivo: variableObjetivo,
            unidad_label: unidadLabel,
            activo,
            updated_by: updatedBy,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'modo' }
        );
        if (error) throw error;
      }
      return { success: true, message: 'Metas diarias por modo guardadas correctamente.' };
    }

    // ── 25. PLANTILLAS PERSONALIZADAS DE MENSAJES TELEGRAM POR MODO ──────────
    case 'obtenerPlantillasTelegram': {
      const { data, error } = await db.from('oriana_telegram_templates').select('*').order('modo', { ascending: true });
      if (error) {
        return [normalizeTelegramTemplate({}, '__DEFAULT__')];
      }
      const rows = (data || []).map((r: any) => normalizeTelegramTemplate(r, r.modo));
      if (!rows.some((r: any) => r.modo === '__DEFAULT__')) {
        rows.unshift(normalizeTelegramTemplate({}, '__DEFAULT__'));
      }
      return rows;
    }

    case 'guardarPlantillaTelegram': {
      const payload = args[0] || body?.template || body;
      const updatedBy = String(args[1] || body?.updatedBy || 'Admin');
      const modo = String(payload?.modo || '').trim();
      if (!modo) return { success: false, message: 'Debe seleccionar un modo para personalizar.' };

      const norm = normalizeTelegramTemplate(payload, modo);
      const { error } = await db.from('oriana_telegram_templates').upsert(
        {
          modo: norm.modo,
          enviar_telegram: norm.enviar_telegram,
          titulo_personalizado: norm.titulo_personalizado,
          mostrar_header: norm.mostrar_header,
          mostrar_pie: norm.mostrar_pie,
          texto_pie: norm.texto_pie,
          bloques_orden: norm.bloques_orden,
          variables_ocultas: norm.variables_ocultas,
          updated_by: updatedBy,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'modo' }
      );
      if (error) throw error;
      return {
        success: true,
        template: norm,
        message: norm.enviar_telegram
          ? `Plantilla de Telegram guardada para "${modo === '__DEFAULT__' ? 'Plantilla General' : modo}".`
          : `Emisión a Telegram OCULTADA para "${modo === '__DEFAULT__' ? 'Plantilla General' : modo}" (los datos seguirán guardándose y exportándose normalmente).`,
      };
    }

    case 'generarReporteWord': {
      const f1 = args[0] || body?.f1 || '';
      const f2 = args[1] || body?.f2 || '';
      const modo = args[2] || body?.modo || '';
      let query = db.from('registros').select('*').order('fecha_reporte', { ascending: false }).limit(500);
      if (f1) query = query.gte('fecha_reporte', f1);
      if (f2) query = query.lte('fecha_reporte', f2);
      if (modo && modo !== 'TODOS') query = query.eq('modo_trabajo', modo);
      const { data, error } = await query;
      if (error) return { success: false, message: error.message };
      const rowsHtml = (data || [])
        .map(
          (r: any) =>
            `<tr><td>${r.fecha_reporte || ''}</td><td>${r.usuario_operador || ''}</td><td>${r.modo_trabajo || ''}</td><td>${r.campana || ''}</td><td>${r.llamadas_efectivas || 0}</td><td>${r.llamadas_totales || 0}</td></tr>`
        )
        .join('');
      const docHtml = `<html><head><meta charset="utf-8"><title>Reporte Oriana</title></head><body><h2>Reporte de Gestión Oriana (${f1 || 'Inicio'} - ${f2 || 'Hoy'})</h2><table border="1" cellspacing="0" cellpadding="4"><thead><tr><th>Fecha</th><th>Usuario</th><th>Modo</th><th>Campaña</th><th>Efectivas</th><th>Totales</th></tr></thead><tbody>${rowsHtml}</tbody></table></body></html>`;
      return {
        success: true,
        base64: Buffer.from(docHtml, 'utf-8').toString('base64'),
        filename: `Reporte_Oriana_${f1 || 'inicio'}_${f2 || 'fin'}.doc`,
      };
    }

    case 'actualizarHojasPorModo':
    case 'actualizarArchivosIndicadores': {
      return {
        success: true,
        message: 'Sincronización consolidada directamente en Supabase (sin hojas externas pendientes).',
      };
    }

    // ── 26. EDICIÓN AUDITADA DE REPORTES DEL DÍA (COORDINADOR / ADMIN) ───────
    case 'editarRegistroAuditado': {
      const payload = args[0] || body;
      const registroId = Number(payload?.registroId || payload?.rowId || payload?.id);
      const motivo = String(payload?.motivo || payload?.reason || '').trim();
      const editorEmail = String(payload?.editorEmail || body?.editorEmail || 'Coordinación').trim();
      const editorRole = String(payload?.editorRole || body?.editorRole || 'Coordinador').trim();

      if (!Number.isFinite(registroId) || registroId <= 0) {
        return { success: false, message: 'ID de registro inválido.' };
      }
      if (motivo.length < 5) {
        return { success: false, message: 'Debe indicar el motivo de la corrección auditada (mínimo 5 caracteres).' };
      }

      const { data: beforeRow, error: fetchErr } = await db
        .from('registros')
        .select('*')
        .eq('id', registroId)
        .maybeSingle();
      if (fetchErr || !beforeRow) {
        return { success: false, message: 'Registro no encontrado en Oriana.' };
      }

      const newEfec =
        payload.efectivas !== undefined && payload.efectivas !== ''
          ? Math.max(0, Number(payload.efectivas) || 0)
          : Number(beforeRow.llamadas_efectivas ?? 0);
      const newFallidas =
        payload.fallidas !== undefined && payload.fallidas !== ''
          ? Math.max(0, Number(payload.fallidas) || 0)
          : Number(beforeRow.llamadas_incidencias ?? 0);
      const newTotales = newEfec + newFallidas;
      const newCampana =
        payload.campana !== undefined && String(payload.campana).trim() !== ''
          ? String(payload.campana).trim()
          : beforeRow.campana;
      const newObs =
        payload.observaciones !== undefined
          ? String(payload.observaciones).trim()
          : beforeRow.observaciones || '';

      const patchData: Record<string, any> = {
        llamadas_efectivas: newEfec,
        llamadas_incidencias: newFallidas,
        llamadas_totales: newTotales,
        campana: newCampana,
        observaciones: newObs
          ? `${newObs} [Editado por ${editorEmail}: ${motivo}]`
          : `[Editado por ${editorEmail}: ${motivo}]`,
      };

      const { data: afterRow, error: updErr } = await db
        .from('registros')
        .update(patchData)
        .eq('id', registroId)
        .select('*')
        .single();
      if (updErr) return { success: false, message: 'Error actualizando registro: ' + updErr.message };

      await db.from('oriana_audit_edits').insert({
        registro_id: registroId,
        edited_by: editorEmail,
        edited_role: editorRole,
        reason: motivo,
        before_data: {
          llamadas_efectivas: beforeRow.llamadas_efectivas,
          llamadas_incidencias: beforeRow.llamadas_incidencias,
          llamadas_totales: beforeRow.llamadas_totales,
          campana: beforeRow.campana,
          observaciones: beforeRow.observaciones,
        },
        after_data: {
          llamadas_efectivas: afterRow?.llamadas_efectivas ?? newEfec,
          llamadas_incidencias: afterRow?.llamadas_incidencias ?? newFallidas,
          llamadas_totales: afterRow?.llamadas_totales ?? newTotales,
          campana: afterRow?.campana ?? newCampana,
          observaciones: afterRow?.observaciones ?? patchData.observaciones,
        },
      });

      return {
        success: true,
        message: `Registro #${registroId} corregido y auditado (${newEfec} efectivas + ${newFallidas} fallidas = ${newTotales} totales).`,
      };
    }

    case 'obtenerHistorialEdiciones': {
      const regId = args[0] ? Number(args[0]) : null;
      let q = db.from('oriana_audit_edits').select('*').order('created_at', { ascending: false }).limit(50);
      if (regId) q = q.eq('registro_id', regId);
      const { data } = await q;
      return data || [];
    }

    // ── 27. BOT PRIVADO DE TELEGRAM (PIN DE VINCULACIÓN Y AUTORIZADOS) ───────
    case 'generarPinBotPrivado': {
      const actor = args[0] || body || {};
      const userId = String(actor.userId || actor.id || '').trim() || 'coord';
      const userEmail = String(actor.email || actor.userEmail || '').trim().toLowerCase();
      const userRole = String(actor.role || actor.userRole || 'Coordinador').trim();
      const roleLow = userRole.toLowerCase();
      const allowed =
        roleLow.includes('admin') ||
        roleLow.includes('coord') ||
        roleLow.includes('super') ||
        roleLow.includes('fundador') ||
        roleLow.includes('dev');
      if (!allowed || !userEmail) {
        return { success: false, message: 'Solo Administradores y Coordinadores pueden vincular el Bot Privado.' };
      }

      const pin = String(Math.floor(100000 + Math.random() * 900000));
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      const { error } = await db.from('oriana_bot_link_pins').insert({
        pin,
        user_id: userId,
        user_email: userEmail,
        user_role: userRole,
        expires_at: expiresAt,
        used: false,
      });
      if (error) return { success: false, message: 'Error generando PIN: ' + error.message };
      return {
        success: true,
        pin,
        expiresAt,
        command: `/vincular ${pin}`,
        message: `PIN generado (${pin}, válido por 10 minutos). Envíalo en chat privado al bot con: /vincular ${pin}`,
      };
    }

    case 'obtenerBotAutorizados': {
      const { data } = await db
        .from('oriana_bot_autorizados')
        .select('*')
        .eq('activo', true)
        .order('linked_at', { ascending: false });
      return data || [];
    }

    case 'revocarBotAutorizado': {
      const chatId = String(args[0] || body?.chatId || '').trim();
      if (!chatId) return { success: false, message: 'Chat ID requerido.' };
      const { error } = await db
        .from('oriana_bot_autorizados')
        .update({ activo: false })
        .eq('chat_id', chatId);
      if (error) return { success: false, message: error.message };
      return { success: true, message: 'Acceso al Bot Privado revocado correctamente.' };
    }

    case 'instalarTriggersReportes': {
      return {
        success: true,
        message: 'Los cortes y reportes automáticos ya operan de forma nativa en Nexus / Supabase.',
      };
    }

    default:
      return { success: false, message: `Acción '${action}' no reconocida en Oriana API.` };
  }
}
