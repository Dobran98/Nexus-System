import { supabaseBriana } from './briana-db';
import { createSupabaseServerClient } from '@intranet/auth/server';
import { getUserRbacContext } from './rbac';

// =============================================================================
// BRIANA · MODO CONVOCATORIA / GESTIÓN POR DIRECTORIO (Backend Supabase)
// =============================================================================

const CONV_RESERVA_TTL = 8 * 60 * 1000; // 8 min; el modal renueva cada 60 s.
const CONV_REINTENTO_SI = 'si';
const CONV_REINTENTO_NO = 'no';
const CONV_FICHA_VACIO = '____________';
const CONV_FICHA_INSTRUCCION = `Completa los campos marcados con ${CONV_FICHA_VACIO} y devuelve esta ficha.`;

const CONV_BASE_HEADERS = [
  'ID_Gestion',
  'ID_Registro_Directorio',
  'Estado',
  'Municipio',
  'Parroquia',
  'Entidad / Comuna',
  'CODIGO_COM',
  'Responsable',
  'Telefono',
  'Estatus_Llamada',
  'Intentos',
  'Fecha_Reintento',
  'Hora_Reintento',
  'Operador',
  'Fecha_Convocatoria',
  'Fecha_Hora_Gestion',
];

const CONV_ESTATUS = ['Pendiente', 'Exitosa', 'Fallida'];

const CONV_EMOJI = {
  bandera: '\u{1F1FB}\u{1F1EA}',
  fecha: '\u{1F4C5}',
  hora: '\u{1F550}',
  comuna: '\u{1F3D8}\u{FE0F}',
  personas: '\u{1F465}',
  numero: '\u{1F522}',
  correo: '\u{1F4E7}',
  telefono: '\u{1F4DE}',
  documento: '\u{1FAAA}',
  direccion: '\u{1F4CD}',
  pin: '\u{1F4CC}',
  nota: '\u{270F}\u{FE0F}',
};

const ESTADOS_VENEZUELA = [
  'Amazonas', 'Anzoátegui', 'Apure', 'Aragua', 'Barinas', 'Bolívar',
  'Carabobo', 'Cojedes', 'Delta Amacuro', 'Distrito Capital', 'Falcón',
  'Guárico', 'La Guaira', 'Lara', 'Mérida', 'Miranda', 'Monagas',
  'Nueva Esparta', 'Portuguesa', 'Sucre', 'Táchira', 'Trujillo',
  'Yaracuy', 'Zulia',
];

// -----------------------------------------------------------------------------
// Utilidades de fecha (hora Venezuela UTC-4), normalización y parsing
// -----------------------------------------------------------------------------
function getCaracasParts(date: Date = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Caracas',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = fmt.formatToParts(date);
  const map: Record<string, string> = {};
  parts.forEach((p) => {
    map[p.type] = p.value;
  });
  const hh = map.hour === '24' ? '00' : map.hour;
  const yyyyMMdd = `${map.year}-${map.month}-${map.day}`;
  const hhmm = `${hh}:${map.minute}`;
  const full = `${yyyyMMdd} ${hhmm}:${map.second}`;
  const stamp = `${map.year}${map.month}${map.day}_${hh}${map.minute}`;
  return { yyyyMMdd, hhmm, full, stamp };
}

function convocarNorm(valor: any): string {
  return (valor == null ? '' : String(valor)).trim().toLowerCase();
}

function convocarNormLimpia(valor: any): string {
  return convocarNorm(valor)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function convocarKey(nombre: string): string {
  return convocarNorm(nombre).replace(/[^\wáéíóúñ]+/g, '_');
}

function convocarSanitizar(nombre: string): string {
  return (nombre || '').toString().replace(/[\\/:*?"<>|]/g, '-').trim();
}

function convocarIdCorto(): string {
  return 'CONV-' + Date.now().toString(36).toUpperCase() + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
}

function convocarIdGestion(): string {
  return 'G-' + Date.now().toString(36).toUpperCase() + '-' + Math.random().toString(36).slice(2, 7).toUpperCase();
}

function convocarIdNorm(valor: any): string {
  let s = convocarNorm(valor).trim();
  if (/^\d+\.0+$/.test(s)) s = s.replace(/\.0+$/, '');
  return s.replace(/[^0-9a-z]/g, '').replace(/^0+(?=\d)/, '');
}

function convocarNumero(valor: any): number {
  if (valor == null || valor === '') return 0;
  const n = parseFloat(String(valor).replace(/[^\d.,-]/g, '').replace(',', '.'));
  return isNaN(n) ? 0 : n;
}

function convocarNumeroEntero(valor: any): number {
  const limpio = (valor == null ? '' : String(valor)).replace(/[^0-9]/g, '');
  return limpio ? parseInt(limpio, 10) : 0;
}

function convocarFechaISO(valor: any): string {
  if (valor instanceof Date && !isNaN(valor.getTime())) {
    return getCaracasParts(valor).yyyyMMdd;
  }
  const s = String(valor == null ? '' : valor).trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}

function convocarIndiceColumna(headers: string[], patron: RegExp): number {
  const normalized = (headers || []).map(convocarNorm);
  for (let i = 0; i < normalized.length; i++) {
    if (patron.test(normalized[i])) return i;
  }
  return -1;
}

function convocarParseFormulario(camposRaw: any, seccionesRaw?: any): { campos: any[]; secciones: any[] } {
  let parsed = camposRaw;
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed || '[]');
    } catch {
      parsed = [];
    }
  }
  let campos: any[] = [];
  let secciones: any[] = [];
  if (Array.isArray(parsed)) {
    campos = parsed;
  } else if (parsed && typeof parsed === 'object') {
    campos = Array.isArray(parsed.campos) ? parsed.campos : [];
    secciones = Array.isArray(parsed.secciones) ? parsed.secciones : [];
  }
  if (!secciones.length && Array.isArray(seccionesRaw)) secciones = seccionesRaw;
  if (typeof seccionesRaw === 'string' && seccionesRaw) {
    try {
      secciones = JSON.parse(seccionesRaw);
    } catch {
      /* noop */
    }
  }
  return { campos, secciones };
}

function convocarEtiquetaCampo(campo: any): string {
  return String((campo && (campo.label || campo.nombre)) || '').trim();
}

function convocarTipoCampo(campo: any): string {
  return convocarNormLimpia(campo && campo.tipo);
}

// -----------------------------------------------------------------------------
// Campos internos, estado de llamada, contactos efectivos y reintentos
// -----------------------------------------------------------------------------
function convocarEsEtiquetaEstadoLlamada(etiqueta: string): boolean {
  return /\b(estado|estatus)\b[^a-z0-9]*\b(?:de\s*)?(?:la\s*)?llamada\b/.test(convocarNormLimpia(etiqueta));
}

function convocarEsCampoEstadoLlamadaPrincipal(etiqueta: string): boolean {
  return /^(estado|estatus)(?:\s+de)?\s*(?:la\s+)?llamada\s*[?:*]*$/.test(convocarNormLimpia(etiqueta));
}

function convocarSeccionInterna(nombre: string): boolean {
  return /datos del nuevo responsable|nuevo responsable|responsable nuevo/.test(convocarNormLimpia(nombre));
}

function convocarIdsSeccionesInternas(secciones: any[]): Record<string, boolean> {
  const ids: Record<string, boolean> = {};
  (secciones || []).forEach((s) => {
    if (s && convocarSeccionInterna(s.nombre || s.label || '')) ids[s.id] = true;
  });
  return ids;
}

function convocarEsCampoInterno(campo: any, secciones: any[]): boolean {
  if (!campo) return true;
  const idsInternas = convocarIdsSeccionesInternas(secciones);
  if (campo.seccion && idsInternas[campo.seccion]) return true;
  const etiqueta = convocarNormLimpia(campo.label || campo.nombre || '');
  if (!etiqueta) return true;
  if (convocarEsEtiquetaEstadoLlamada(etiqueta)) return true;
  return false;
}

function convocarCamposParaFicha(campos: any[], secciones: any[]): any[] {
  return (campos || []).filter((c) => !convocarEsCampoInterno(c, secciones));
}

function convocarExtraerOpcionesCampo(campo: any): string[] {
  let raw = campo && campo.opciones;
  if (!raw || (Array.isArray(raw) && !raw.length)) {
    raw = (campo && (campo.opcionesMultiples || campo.opciones_multiples || campo.valores || campo.items || campo.choices || campo.opcionesCascada)) || [];
  }
  if ((!raw || (Array.isArray(raw) && !raw.length)) && campo && Array.isArray(campo.saltos)) {
    raw = campo.saltos.map((s: any) => s && s.opcion);
  }
  if (typeof raw === 'string') {
    return raw.split(/[\n;,|]+/).map((v) => v.trim()).filter(Boolean);
  }
  if (!Array.isArray(raw)) return [];
  return raw
    .map((o: any) => {
      if (o == null) return '';
      if (typeof o === 'string') return o.trim();
      return String(o.valor || o.value || o.label || o.nombre || o.etiqueta || o.texto || o.opcion || o.opcionMultiple || '').trim();
    })
    .filter(Boolean);
}

function convocarValorEstadoLlamada(campos: Record<string, any>): string {
  const datos = campos || {};
  let principal = '';
  let amplio = '';
  Object.keys(datos).forEach((k) => {
    const valor = String(datos[k] == null ? '' : datos[k]).trim();
    if (!valor) return;
    if (convocarEsCampoEstadoLlamadaPrincipal(k)) principal = valor;
    else if (convocarEsEtiquetaEstadoLlamada(k) && !amplio) amplio = valor;
  });
  return principal || amplio;
}

function convocarCampoEstadoLlamadaDefinido(definicion: any[]): boolean {
  return (definicion || []).some((c) => convocarEsEtiquetaEstadoLlamada(convocarEtiquetaCampo(c)));
}

function convocarEsContactoEfectivo(valor: any): boolean {
  const v = convocarNormLimpia(valor);
  if (!v) return false;
  const negacion = /\b(no|sin|nunca|jamas|ni|rechazad|rechazo)\b[^.!?]{0,40}\b(convocad|confirm|contest|contact|particip|asist|acept|interes|efectiv)/;
  if (negacion.test(v) || /fallid|fallo|equivocad|buzon|sin cobertura/.test(v)) return false;
  return /convocad|otra organizacion|contacto efectivo|efectiv|confirmad|confirmo|contest|contact|positiv|interesad|interes|aceptad|acepto|asistir|participar|exitos/.test(v);
}

function convocarEstatusEsPendiente(estatus: any): boolean {
  return /pendiente|por confirmar|reintentar/.test(convocarNormLimpia(estatus));
}

function convocarEsTextoNoParticipacion(valor: any): boolean {
  const v = convocarNormLimpia(valor);
  return /no\s+pueden?\s+participar|no\s+puede\s+participar|no\s+particip|no\s+pueden?\s+asistir|no\s+asist|no\s+acept|no\s+interes|rechazad|rechazo/.test(v);
}

function convocarEstatusEsFallida(estatus: any): boolean {
  return (
    convocarEsTextoNoParticipacion(estatus) ||
    /fallid|fallo|no contesta|equivocad|no participa|no convocad|sin convocatoria|no acept|no interes|rechazad|rechazo|buzon|sin cobertura/.test(
      convocarNormLimpia(estatus)
    )
  );
}

function convocarEstatusEsExitosa(estatus: any): boolean {
  return convocarEsContactoEfectivo(estatus);
}

function convocarEstatusEsContactoEfectivo(estatus: any): boolean {
  return convocarEstatusEsExitosa(estatus) || convocarEstatusEsPendiente(estatus);
}

function convocarEstatusCanonico(estatus: any): string {
  if (convocarEstatusEsExitosa(estatus)) return 'Exitosa';
  if (convocarEstatusEsFallida(estatus)) return 'Fallida';
  if (convocarEstatusEsPendiente(estatus)) return 'Pendiente';
  return convocarNormLimpia(estatus) ? 'Pendiente' : '';
}

function convocarTieneConfigEfectivos(meta: any): boolean {
  return !!(meta && Array.isArray(meta.estadosEfectivos));
}

function convocarEsEfectivoConfigurado(valor: any, meta: any): boolean {
  const v = convocarNormLimpia(valor);
  if (!v) return false;
  const lista = (meta && meta.estadosEfectivos) || [];
  return lista.some((e: any) => convocarNormLimpia(e) === v);
}

function convocarEsEfectivoPara(valor: any, meta: any): boolean {
  return convocarTieneConfigEfectivos(meta) ? convocarEsEfectivoConfigurado(valor, meta) : convocarEsContactoEfectivo(valor);
}

function convocarOpcionEsContactoEfectivo(valor: any): boolean {
  return convocarEsContactoEfectivo(valor) || convocarEstatusEsPendiente(valor);
}

function convocarOpcionesEstadoLlamada(campos: any[]): string[] {
  const ops: string[] = [];
  const lista = campos || [];
  const principales = lista.filter((c) => convocarEsCampoEstadoLlamadaPrincipal(convocarEtiquetaCampo(c)));
  const usar = principales.length ? principales : lista.filter((c) => convocarEsEtiquetaEstadoLlamada(convocarEtiquetaCampo(c)));
  usar.forEach((c) => {
    convocarExtraerOpcionesCampo(c).forEach((v) => {
      if (v && !ops.includes(v)) ops.push(v);
    });
  });
  return ops;
}

function convocarNormalizarEstadosEfectivos(config: any, campos: any[], anterior: any): string[] {
  const opciones = convocarOpcionesEstadoLlamada(campos);
  const enviados = config && Array.isArray(config.estadosEfectivos) ? config.estadosEfectivos : null;
  const previos = anterior && Array.isArray(anterior.estadosEfectivos) ? anterior.estadosEfectivos : [];
  const mismo = (a: string, b: string) => convocarNormLimpia(a) === convocarNormLimpia(b);
  return opciones.filter((op) => {
    const estaba = previos.some((e: string) => mismo(e, op));
    if (enviados) {
      const marcado = enviados.some((e: string) => mismo(e, op));
      return marcado || (!estaba && convocarOpcionEsContactoEfectivo(op));
    }
    return estaba || convocarOpcionEsContactoEfectivo(op);
  });
}

function convocarEstatusLlamadaDesdeCampos(campos: Record<string, any>, definicion: any[], meta: any): string {
  const v = convocarNormLimpia(convocarValorEstadoLlamada(campos));
  const definido = convocarCampoEstadoLlamadaDefinido(definicion);
  if (!v) return definido ? 'Pendiente' : '';
  if (/pendiente|por confirmar|sin confirmar|reintentar/.test(v)) return 'Pendiente';
  if (convocarEsEfectivoPara(v, meta)) return 'Exitosa';
  if (
    convocarEsTextoNoParticipacion(v) ||
    /fallid|fallo|no contesta|equivocad|no participa|no convocad|sin convocatoria|no acept|no interes|rechazad|rechazo|buzon|sin cobertura/.test(v)
  ) {
    return 'Fallida';
  }
  return definido ? 'Pendiente' : '';
}

function convocarClaveOpcion(valor: any): string {
  return convocarNormLimpia(valor).replace(/[^a-z0-9]/g, '');
}

function convocarOpcionEsDefinitiva(valor: any): boolean {
  const v = convocarNormLimpia(valor);
  if (!v) return false;
  return /ya\s+no\s+es\s+responsable|no\s+es\s+(el\s+)?responsable|renunc|no\s+asignad|numero\s+(no\s+asignad|suspendid|equivocad|inactiv|no\s+existe)|suspendid|equivocad|alcalde|definitiv|cierr(e|ado)|bloquead|bloqueo|rechazad|rechazo|abandon|se\s+niega|niega|negativ|desinteres|no\s+(?:estar\s+)?interesad|no\s+interes/.test(v);
}

function convocarOpcionRequiereCierre(valor: any, meta: any): boolean {
  const clave = convocarClaveOpcion(valor);
  if (!clave) return false;
  const mapa = meta && meta.reintentoPorOpcion && typeof meta.reintentoPorOpcion === 'object' ? meta.reintentoPorOpcion : {};
  const decidido = mapa[clave];
  if (decidido === CONV_REINTENTO_NO) return true;
  if (decidido === CONV_REINTENTO_SI) return false;
  return convocarOpcionEsDefinitiva(valor);
}

function convocarOpcionesReintento(campos: any[]): string[] {
  const ops: string[] = [];
  (campos || []).forEach((c) => {
    if (!convocarEsEtiquetaEstadoLlamada(convocarEtiquetaCampo(c))) return;
    convocarExtraerOpcionesCampo(c).forEach((v) => {
      if (v && !ops.includes(v)) ops.push(v);
    });
  });
  return ops;
}

function convocarValoresEstadoLlamada(campos: Record<string, any>): string[] {
  const datos = campos || {};
  const valores: string[] = [];
  Object.keys(datos).forEach((k) => {
    if (!convocarEsEtiquetaEstadoLlamada(k)) return;
    const valor = String(datos[k] == null ? '' : datos[k]).trim();
    if (valor && !valores.includes(valor)) valores.push(valor);
  });
  return valores;
}

function convocarCierreDefinitivoDesdeCampos(campos: Record<string, any>, meta: any): boolean {
  return convocarValoresEstadoLlamada(campos).some((v) => convocarOpcionRequiereCierre(v, meta));
}

function convocarNormalizarReintentoPorOpcion(config: any, campos: any[], anterior: any): Record<string, string> {
  const opciones = convocarOpcionesReintento(campos);
  const enviado = config && config.reintentoPorOpcion && typeof config.reintentoPorOpcion === 'object' ? config.reintentoPorOpcion : null;
  const previo = anterior && anterior.reintentoPorOpcion && typeof anterior.reintentoPorOpcion === 'object' ? anterior.reintentoPorOpcion : {};
  const resultado: Record<string, string> = {};
  opciones.forEach((op) => {
    const clave = convocarClaveOpcion(op);
    if (!clave) return;
    let decision = '';
    if (enviado && Object.prototype.hasOwnProperty.call(enviado, clave)) decision = enviado[clave];
    else if (Object.prototype.hasOwnProperty.call(previo, clave)) decision = previo[clave];
    if (decision === CONV_REINTENTO_SI || decision === CONV_REINTENTO_NO) {
      resultado[clave] = decision;
    }
  });
  return resultado;
}

function convocarAutoAgendar() {
  const ahora = new Date();
  const cita = new Date(ahora.getTime() + 30 * 60 * 1000);
  const hoy = getCaracasParts(ahora).yyyyMMdd;
  const pCita = getCaracasParts(cita);
  if (pCita.yyyyMMdd !== hoy) return { fecha: hoy, hora: '23:59' };
  return { fecha: pCita.yyyyMMdd, hora: pCita.hhmm };
}

function convocarValidarReintento(estatus: boolean | string, fecha: string, hora: string): string {
  const requiere = estatus === true || convocarEstatusEsPendiente(estatus);
  if (!requiere) return '';
  const f = String(fecha == null ? '' : fecha).trim();
  const h = String(hora == null ? '' : hora).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f)) {
    return 'La llamada quedó Pendiente: indica la fecha en que se debe volver a llamar.';
  }
  if (!/^\d{1,2}:\d{2}$/.test(h)) {
    return 'La llamada quedó Pendiente: indica la hora en que se debe volver a llamar.';
  }
  return '';
}

function convocarConstruirHeaders(campos: any[]): string[] {
  const usados: Record<string, boolean> = {};
  CONV_BASE_HEADERS.forEach((h) => {
    usados[convocarNorm(h)] = true;
  });
  const dinamicos: string[] = [];

  const agregar = (valor: string) => {
    let nombre = (valor == null ? '' : String(valor)).trim();
    if (!nombre) return;
    let clave = convocarNorm(nombre);
    if (usados[clave]) {
      let sufijo = 2;
      while (usados[clave + '_' + sufijo]) sufijo++;
      nombre = `${nombre} (${sufijo})`;
      clave = convocarNorm(nombre);
    }
    usados[clave] = true;
    dinamicos.push(nombre);
  };

  (campos || []).forEach((c) => {
    if (!c || !c.label || c.tipo === 'guion') return;
    agregar(c.label);
    if (c.tipo === 'suma_validada') {
      (c.items || []).forEach(agregar);
    }
  });
  return CONV_BASE_HEADERS.concat(dinamicos);
}

function convocarCampoSumaPorDefecto(campos: any[]): string {
  const candidato = (campos || []).find(
    (c) =>
      c.tipo === 'numerico' ||
      c.tipo === 'porcentaje' ||
      c.tipo === 'suma_validada' ||
      c.sumable === true ||
      /cantidad|personas|movilizar|beneficiarios|total/i.test(c.label || '')
  );
  return candidato ? candidato.label : '';
}

function convocarCamposKPI(campos: any[]): any[] {
  return (campos || []).filter((c) => c && c.label && c.tipo !== 'guion');
}

function convocarNormalizarKPIs(configKpis: any, campos: any[], anteriores: any, campoLegacy: any, metaLegacy: any) {
  const elegibles = convocarCamposKPI(campos);
  const tipos: Record<string, string> = {};
  elegibles.forEach((c) => {
    tipos[convocarNormLimpia(c.label)] = c.tipo || '';
  });

  let fuente: any[] = [];
  if (Array.isArray(configKpis) && configKpis.length) fuente = configKpis;
  else if (Array.isArray(anteriores) && anteriores.length) fuente = anteriores;
  else if (campoLegacy) fuente = [{ campo: campoLegacy, tipo: 'suma', meta: metaLegacy }];

  const vistos: Record<string, boolean> = {};
  const salida: any[] = [];
  fuente.forEach((k) => {
    if (!k) return;
    const campo = String(k.campo || k.label || '').trim();
    if (!campo) return;
    const clave = convocarNormLimpia(campo);
    if (!Object.prototype.hasOwnProperty.call(tipos, clave) || vistos[clave]) return;

    let tipo = k.tipo;
    if (tipo !== 'suma' && tipo !== 'conteo') {
      tipo = /numerico|porcentaje|suma_validada/.test(tipos[clave]) ? 'suma' : 'conteo';
    }
    salida.push({
      campo,
      tipo,
      meta: Math.max(0, convocarNumero(k.meta)),
    });
    vistos[clave] = true;
  });
  return salida;
}

function convocarEsSeccionExitosa(nombre: string): boolean {
  return /exitosa|exitoso|exito|confirmada|confirmado/.test(convocarNormLimpia(nombre));
}

function convocarCamposInfoCompleta(campos: any[], secciones: any[], configurados: any): string[] {
  const lista = (campos || []).filter((c) => c && c.label && c.tipo !== 'guion' && !convocarEsCampoInterno(c, secciones));
  const porLabel: Record<string, any> = {};
  lista.forEach((c) => {
    porLabel[String(c.label)] = c;
  });

  if (Array.isArray(configurados)) {
    return configurados.filter((l) => porLabel[String(l)]).map((l) => String(l));
  }
  const ids: Record<string, boolean> = {};
  (secciones || []).forEach((s) => {
    if (s && convocarEsSeccionExitosa(s.nombre || s.label || '')) ids[s.id] = true;
  });
  const deSeccion = lista.filter((c) => c.seccion && ids[c.seccion]).map((c) => String(c.label));
  if (deSeccion.length) return deSeccion;
  return lista.filter((c) => c.obligatorio === true || c.obligatorio === 'true').map((c) => String(c.label));
}

function convocarNormalizarCamposInfoCompleta(config: any, campos: any[], secciones: any[], anterior: any): string[] {
  const porLabel: Record<string, boolean> = {};
  (campos || []).forEach((c) => {
    if (c && c.label && c.tipo !== 'guion') porLabel[String(c.label)] = true;
  });
  if (config && Array.isArray(config.camposInfoCompleta)) {
    return config.camposInfoCompleta.filter((l: any) => porLabel[String(l)]).map((l: any) => String(l));
  }
  if (anterior && Array.isArray(anterior.camposInfoCompleta)) {
    return anterior.camposInfoCompleta.filter((l: any) => porLabel[String(l)]).map((l: any) => String(l));
  }
  return convocarCamposInfoCompleta(campos, secciones, null);
}

function convocarLabelsInfoCompleta(elegidos: string[], campos: any[]): string[] {
  const porLabel: Record<string, any> = {};
  (campos || []).forEach((c) => {
    if (c && c.label) porLabel[String(c.label)] = c;
  });
  const out: string[] = [];
  (elegidos || []).forEach((l) => {
    const label = String(l);
    if (!out.includes(label)) out.push(label);
    const c = porLabel[label];
    if (c && c.tipo === 'suma_validada') {
      (c.items || []).forEach((item: string) => {
        const nombre = String(item);
        if (!out.includes(nombre)) out.push(nombre);
      });
    }
  });
  return out;
}

function convocarCamposInfoCompletaMeta(meta: any): string[] {
  const campos = (meta && meta.campos) || [];
  return convocarLabelsInfoCompleta(convocarCamposInfoCompleta(campos, (meta && meta.secciones) || [], meta && meta.camposInfoCompleta), campos);
}

function convocarValorCampoGestion(gestion: Record<string, any>, label: string): string {
  const g = gestion || {};
  const v = g[label] != null ? g[label] : g[String(label) + ' (2)'];
  return v == null ? '' : String(v).trim();
}

function convocarGestionTieneInfoCompleta(gestion: Record<string, any>, camposRequeridos: string[]): boolean {
  if (!convocarEstatusEsExitosa((gestion || {})['Estatus_Llamada'])) return false;
  const requeridos = camposRequeridos || [];
  if (!requeridos.length) return true;
  return requeridos.every((label) => convocarValorCampoGestion(gestion, label) !== '');
}

function convocarNumeroWhatsApp(telefono: any): string {
  let d = String(telefono == null ? '' : telefono).replace(/\D/g, '');
  if (!d) return '';
  if (d.length === 11 && d.charAt(0) === '0') d = '58' + d.slice(1);
  else if (d.length === 10) d = '58' + d;
  else if (d.length === 12 && d.startsWith('58')) { /* ok */ }
  else if (d.length > 12) d = '58' + d.slice(-10);
  return d;
}

function convocarUrlsWhatsApp(texto: string, numero: string) {
  if (!numero) return { web: '', api: '', movil: '' };
  const q = encodeURIComponent(String(texto == null ? '' : texto));
  return {
    web: `https://web.whatsapp.com/send?phone=${numero}&text=${q}`,
    api: `https://api.whatsapp.com/send?phone=${numero}&text=${q}`,
    movil: `whatsapp://send?phone=${numero}&text=${q}`,
  };
}

function convocarValidarSumas(campos: any[], valores: Record<string, any>): string {
  const datos = valores || {};
  for (let i = 0; i < (campos || []).length; i++) {
    const c = campos[i];
    if (!c || c.tipo !== 'suma_validada') continue;
    const etiqueta = c.label || 'el total';
    const items = Array.isArray(c.items) ? c.items : [];
    const totalRaw = datos[etiqueta];
    if (String(totalRaw == null ? '' : totalRaw).trim() === '') return `Escribe el total en "${etiqueta}".`;
    if (!items.length) return `El bloque "${etiqueta}" no tiene ítems configurados.`;
    let suma = 0;
    for (let j = 0; j < items.length; j++) {
      const v = datos[items[j]];
      if (String(v == null ? '' : v).trim() === '') return `Completa todos los ítems de "${etiqueta}".`;
      suma += convocarNumeroEntero(v);
    }
    const total = convocarNumeroEntero(totalRaw);
    if (suma !== total) return `La suma de los ítems (${suma}) debe ser igual al total (${total}) en "${etiqueta}".`;
  }
  return '';
}

// -----------------------------------------------------------------------------
// Formateo de Ficha WhatsApp
// -----------------------------------------------------------------------------
function convocarEsPregunta(campo: any): boolean {
  const tipo = convocarTipoCampo(campo);
  const etiqueta = convocarEtiquetaCampo(campo);
  return ['radio', 'checkbox', 'cascada', 'select_busqueda'].includes(tipo) || /\?\s*$/.test(etiqueta);
}

function convocarEmojiCampo(campo: any): string {
  const tipo = convocarTipoCampo(campo);
  const etiqueta = convocarNormLimpia(convocarEtiquetaCampo(campo));
  if (tipo === 'fecha' || /fecha/.test(etiqueta)) return CONV_EMOJI.fecha;
  if (tipo === 'hora' || /hora|horario/.test(etiqueta)) return CONV_EMOJI.hora;
  if (/consejos?\s+comunales?|comuna|comunitari/.test(etiqueta)) return CONV_EMOJI.comuna;
  if (/cantidad\s+(?:de\s+)?personas|personas\s+a\s+movilizar|movilizar|beneficiarios|participantes|asistentes/.test(etiqueta)) return CONV_EMOJI.personas;
  if (tipo === 'numerico' || tipo === 'porcentaje' || tipo === 'suma_validada') return CONV_EMOJI.numero;
  if (tipo === 'correo' || /correo|email/.test(etiqueta)) return CONV_EMOJI.correo;
  if (tipo === 'telefono' || tipo === 'telefono_ve' || /telefono|celular|\bmovil\b/.test(etiqueta)) return CONV_EMOJI.telefono;
  if (tipo === 'documento_identidad' || /cedula|\bdocumentos?\s+(?:de\s+)?identidad\b/.test(etiqueta)) return CONV_EMOJI.documento;
  if (/direccion/.test(etiqueta)) return CONV_EMOJI.direccion;
  return CONV_EMOJI.pin;
}

function convocarValorFicha(valor: any): string {
  const lineas = String(valor == null ? '' : valor)
    .split(/\r?\n/)
    .map((l) => l.replace(/[\t ]+$/, ''));
  while (lineas.length && !lineas[0].trim()) lineas.shift();
  while (lineas.length && !lineas[lineas.length - 1].trim()) lineas.pop();
  if (!lineas.length) return '';
  const subtotales = lineas.slice(1).some((l) => /^\s*(?:[-*•]\s*)?[^:\n]+:\s*\d+(?:[.,]\d+)?\s*$/.test(l));
  if (!subtotales) return lineas.join('\n');
  return [lineas[0]]
    .concat(lineas.slice(1).filter((l) => !!l.trim()).map((l) => '* ' + l.replace(/^\s*(?:[-*•]\s*)/, '')))
    .join('\n');
}

function convocarLineaFicha(campo: any, valor: any, incluirVacio: boolean): string {
  const etiqueta = convocarEtiquetaCampo(campo);
  if (!etiqueta) return '';
  const valorListo = convocarValorFicha(valor) || (incluirVacio ? CONV_FICHA_VACIO : '');
  if (!valorListo) return '';
  const emoji = convocarEmojiCampo(campo);
  const esPregunta = convocarEsPregunta(campo);
  const rotulo = esPregunta ? etiqueta : /:\s*$/.test(etiqueta) ? etiqueta : etiqueta + ':';
  const salto = valorListo.indexOf('\n');
  const primera = salto === -1 ? valorListo : valorListo.slice(0, salto);
  const resto = salto === -1 ? '' : valorListo.slice(salto + 1);
  if (esPregunta) {
    const respuesta = valorListo.replace(/^\*\s*/gm, '').replace(/\n/g, '\n- ');
    return `${emoji} ${rotulo}\n- ${respuesta}\n`;
  }
  const inline = emoji === CONV_EMOJI.numero || /^\d+(?:[.,]\d+)?\s*$/.test(primera);
  if (inline) {
    return `${emoji} ${rotulo} ${primera}\n${resto ? resto + '\n' : ''}`;
  }
  return `${emoji} ${rotulo}\n${valorListo}\n`;
}

function convocarFicha(gestion: Record<string, any>, meta: any, completa = false): string {
  const fecha = convocarFechaISO(gestion['Fecha_Convocatoria']) || (gestion['Fecha_Hora_Gestion'] || '').toString().slice(0, 10);
  const em = CONV_EMOJI;
  const estatus = convocarEstatusCanonico(gestion['Estatus_Llamada']) || 'Pendiente';
  let texto =
    `${em.bandera} Convocatoria: ${meta.nombre}\n` +
    `Fecha: ${fecha}\n\n` +
    `${em.pin} Estado: ${gestion['Estado'] || ''}\n` +
    `${em.pin} Municipio: ${gestion['Municipio'] || ''}\n` +
    `${em.pin} Parroquia: ${gestion['Parroquia'] || ''}\n` +
    `${em.pin} Entidad / Comuna: ${gestion['Entidad / Comuna'] || ''}\n` +
    `${em.pin} Responsable: ${gestion['Responsable'] || ''} | Tel: ${gestion['Telefono'] || ''}\n\n` +
    `--- DATOS REPORTADOS ---\n`;

  if (completa && !convocarEstatusEsExitosa(estatus)) {
    texto += `${em.nota} ${CONV_FICHA_INSTRUCCION}\n`;
  }

  convocarCamposParaFicha(meta.campos || [], meta.secciones || []).forEach((c) => {
    if (!c || !c.label || c.tipo === 'guion') return;
    const v = gestion[c.label] || gestion[c.label + ' (2)'] || '';
    texto += convocarLineaFicha(c, v, completa);
    if (c.tipo === 'suma_validada') {
      (c.items || []).forEach((item: string) => {
        const valorItem = gestion[item] || gestion[item + ' (2)'] || (completa ? CONV_FICHA_VACIO : '');
        if (valorItem) texto += `* ${item}: ${valorItem}\n`;
      });
    }
  });

  return texto.replace(/\n{3,}/g, '\n\n').trim();
}

// -----------------------------------------------------------------------------
// Acceso a datos en Supabase (con paginación completa > 1,000 filas)
// -----------------------------------------------------------------------------
function rowToMeta(r: any) {
  if (!r) return null;
  return {
    id: r.conv_id,
    nombre: r.nombre,
    fecha: r.fecha || '',
    fechaConvocatoria: r.fecha_convocatoria || '',
    modalidad: r.modalidad || 'Convocatoria',
    formNombre: r.form_nombre || '',
    carpetaId: r.conv_id,
    carpetaUrl: '',
    sheetId: r.conv_id,
    dirHeaders: Array.isArray(r.dir_headers) ? r.dir_headers : [],
    headers: Array.isArray(r.headers) ? r.headers : [],
    campos: Array.isArray(r.campos) ? r.campos : [],
    secciones: Array.isArray(r.secciones) ? r.secciones : [],
    estados: Array.isArray(r.estados) ? r.estados : [],
    estadosPorOperador: r.estados_por_operador || {},
    estadosEfectivos: Array.isArray(r.estados_efectivos) ? r.estados_efectivos : undefined,
    reintentoPorOpcion: r.reintento_por_opcion || {},
    camposInfoCompleta: Array.isArray(r.campos_info_completa) ? r.campos_info_completa : undefined,
    kpis: Array.isArray(r.kpis) ? r.kpis : [],
    campoSuma: r.campo_suma || '',
    meta: Number(r.meta_num || 0),
    wsPersonal: r.ws_personal || '',
    dialogo: r.dialogo || '',
    creada: r.creada,
  };
}

async function fetchMeta(nombre: string) {
  if (!nombre) return null;
  const key = convocarKey(nombre);
  const { data } = await supabaseBriana
    .from('briana_convocatoria_meta')
    .select('*')
    .eq('campana_key', key)
    .maybeSingle();
  return rowToMeta(data);
}

async function fetchCampana(nombre: string) {
  const { data } = await supabaseBriana
    .from('briana_campanas')
    .select('*')
    .ilike('nombre', nombre.trim())
    .limit(1);
  return data && data.length ? data[0] : null;
}

async function fetchRolUsuario(usuario: string): Promise<string> {
  if (!usuario) return '';
  const buscado = convocarNorm(usuario);

  // 1) Tabla usuarios legacy/sincronizada
  const { data: uRows } = await supabaseBriana
    .from('usuarios')
    .select('usuario, primer_nombre, rol, sub_rol')
    .limit(500);
  if (uRows) {
    const match = uRows.find(
      (u: any) => convocarNorm(u.usuario) === buscado || convocarNorm(u.primer_nombre) === buscado
    );
    if (match) {
      const r = convocarNorm(match.rol);
      const sr = convocarNorm(match.sub_rol);
      if (r.includes('admin') || sr.includes('admin') || r.includes('super') || sr.includes('coord')) return 'admin';
      if (r.includes('analist') || sr.includes('analist')) return 'analista';
      if (r.includes('coord') || r.includes('superv')) return 'admin';
      return r || 'operador';
    }
  }

  // 2) Sesión SSR autenticada en Nexus (fallback seguro con cookies + RBAC)
  try {
    const supabase = createSupabaseServerClient();
    const { data: authData } = await supabase.auth.getUser();
    if (authData?.user) {
      const rbac = await getUserRbacContext(supabase, authData.user);
      if (rbac.isFundadorDev || rbac.isSuperAdmin || rbac.isAdminOrCoord || rbac.isSupervisorOrAbove) {
        return 'admin';
      }
      if (rbac.roleNames.includes('data_analyst')) {
        return 'analista';
      }
    }
  } catch {
    /* puede ejecutarse sin cookies de sesión */
  }

  return '';
}

async function isAdminOrAnalyst(usuario: string): Promise<boolean> {
  const rol = await fetchRolUsuario(usuario);
  return rol === 'admin' || rol === 'analista';
}

async function requireAdmin(usuario: string) {
  if (!(await isAdminOrAnalyst(usuario))) {
    throw new Error('Acceso no autorizado: esta acción es solo para admin/analista.');
  }
}

async function fetchDirectorio(nombre: string, meta?: any): Promise<{ headers: string[]; rows: any[] }> {
  const m = meta || (await fetchMeta(nombre));
  if (!m) return { headers: [], rows: [] };
  const key = convocarKey(nombre);

  const all: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabaseBriana
      .from('briana_convocatoria_directorio')
      .select('fila_idx, id_registro, datos')
      .eq('campana_key', key)
      .order('fila_idx', { ascending: true })
      .range(from, from + 999);
    if (error || !data || data.length === 0) break;
    all.push(...data);
    if (data.length < 1000) break;
  }

  if (all.length > 0) {
    const headers: string[] =
      Array.isArray(m.dirHeaders) && m.dirHeaders.length
        ? m.dirHeaders
        : Object.keys(all[0].datos || {});
    const rows = all.map((r) => ({
      ...(r.datos || {}),
      _idx: r.fila_idx,
      _id: r.id_registro,
    }));
    return { headers, rows };
  }

  // Retrocompatibilidad: usar briana_data_campanas si no se subió CSV dedicado aún
  const { data: legacy } = await supabaseBriana
    .from('briana_data_campanas')
    .select('fila_numero, datos')
    .eq('campana_nombre', nombre)
    .order('fila_numero', { ascending: true })
    .limit(1000);
  if (!legacy || legacy.length === 0) return { headers: [], rows: [] };
  const headers = Object.keys(legacy[0].datos || {});
  const rows = legacy.map((r, idx) => ({
    ...(r.datos || {}),
    _idx: r.fila_numero || idx + 1,
    _id: String(r.fila_numero || idx + 1),
  }));
  return { headers, rows };
}

function gestionRowToObj(r: any): Record<string, any> {
  return {
    ...(r.campos || {}),
    ID_Gestion: r.id_gestion || '',
    ID_Registro_Directorio: r.id_registro || '',
    Estado: r.estado || '',
    Municipio: r.municipio || '',
    Parroquia: r.parroquia || '',
    'Entidad / Comuna': r.entidad_comuna || '',
    CODIGO_COM: r.codigo_com || '',
    Responsable: r.responsable || '',
    Telefono: r.telefono || '',
    Estatus_Llamada: r.estatus_llamada || 'Pendiente',
    Intentos: String(r.intentos ?? 1),
    Fecha_Reintento: r.fecha_reintento || '',
    Hora_Reintento: r.hora_reintento || '',
    Operador: r.operador || '',
    Fecha_Convocatoria: r.fecha_convocatoria || '',
    Fecha_Hora_Gestion: r.fecha_hora_gestion || '',
  };
}

async function fetchGestiones(nombre: string): Promise<Record<string, any>[]> {
  const key = convocarKey(nombre);
  const all: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabaseBriana
      .from('briana_convocatoria_gestiones')
      .select('*')
      .eq('campana_key', key)
      .order('id', { ascending: true })
      .range(from, from + 999);
    if (error || !data || data.length === 0) break;
    all.push(...data);
    if (data.length < 1000) break;
  }
  return all.map(gestionRowToObj);
}

async function fetchReservaMapa(nombre: string): Promise<Record<string, { id: string; usuario: string; expira: number }>> {
  const key = convocarKey(nombre);
  const ahora = Date.now();
  const { data } = await supabaseBriana
    .from('briana_convocatoria_reservas')
    .select('*')
    .eq('campana_key', key)
    .gt('expira_ms', ahora);
  const mapa: Record<string, any> = {};
  (data || []).forEach((r: any) => {
    mapa[convocarIdNorm(r.id_registro)] = {
      id: convocarIdNorm(r.id_registro),
      usuario: r.usuario,
      expira: Number(r.expira_ms),
    };
  });
  return mapa;
}

// -----------------------------------------------------------------------------
// Lógica pura de directorio, entidad, última gestión, filtros, KPIs y reportes
// -----------------------------------------------------------------------------
function convocarValorPareceCodigoCom(valor: string): boolean {
  const v = convocarNorm(valor);
  if (!v) return false;
  return /^(com|comuna|cod)[_-]?\d/.test(v) || /^\d{5,}$/.test(v) || /^[a-z]{2,5}[_-]\d{4,}$/.test(v);
}

function convocarIndiceColumnaEntidad(headers: string[], rows: any[]): number {
  const candidatos: number[] = [];
  (headers || []).forEach((h, i) => {
    const n = convocarNorm(h);
    if (!/entidad|comuna|comunal/.test(n)) return;
    if (/parroqu/.test(n)) return;
    if (/codigo|code|\bid\b|(^|_)id([_]|$)/.test(n) && !/nombre|descripcion|desc|detalle|razon|denominacion/.test(n)) return;
    candidatos.push(i);
  });
  if (!candidatos.length) return convocarIndiceColumna(headers || [], /entidad|comuna/);

  const muestra = (rows || []).slice(0, 25);
  const scored = candidatos.map((i) => {
    const n = convocarNorm(headers[i]);
    let score = 0;
    if (/nombre|descripcion|desc|detalle|razon|denominacion/.test(n)) score += 20;
    if (/entidad/.test(n)) score += 5;
    if (/comuna|comunal/.test(n)) score += 3;
    const valores = muestra.map((r) => r[headers[i]] || '').filter(Boolean);
    if (valores.length) {
      const codigos = valores.filter(convocarValorPareceCodigoCom).length;
      if (codigos / valores.length > 0.5) score -= 40;
      else if (!codigos) score += 5;
    }
    return { i, score };
  });
  scored.sort((a, b) => b.score - a.score || a.i - b.i);
  return scored[0].i;
}

function convocarEstadosDeOperador(meta: any, usuario: string): string[] {
  const todos = (meta?.estados || []).slice();
  const asignados = (meta?.estadosPorOperador || {})[usuario];
  if (!asignados || !asignados.length) return todos;
  if (asignados.includes('TODOS')) return todos;
  const set = asignados.map(convocarNorm);
  const res = todos.filter((e: string) => set.includes(convocarNorm(e)));
  return res.length ? res : todos;
}

function convocarIndiceUltimasGestiones(gestiones: Record<string, any>[]): Record<string, Record<string, any>> {
  const ultimas: Record<string, Record<string, any>> = {};
  (gestiones || []).forEach((g, i) => {
    const id = convocarIdNorm(g['ID_Registro_Directorio']);
    const clave = id || `__G__${g['ID_Gestion'] || `__F__${i}`}`;
    const actual = ultimas[clave];
    if (!actual) {
      ultimas[clave] = g;
      return;
    }
    if (String(g['Fecha_Hora_Gestion'] || '') >= String(actual['Fecha_Hora_Gestion'] || '')) {
      ultimas[clave] = g;
    }
  });
  return ultimas;
}

function convocarMapaIntentos(gestiones: Record<string, any>[]): Record<string, number> {
  const mapa: Record<string, number> = {};
  (gestiones || []).forEach((g, i) => {
    const id = convocarIdNorm(g['ID_Registro_Directorio']);
    const clave = id || `__G__${g['ID_Gestion'] || `__F__${i}`}`;
    mapa[clave] = (mapa[clave] || 0) + 1;
    const guardado = convocarNumeroEntero(g['Intentos']);
    if (guardado > mapa[clave]) mapa[clave] = guardado;
  });
  return mapa;
}

function convocarMapaLlamadasPorRegistro(gestiones: Record<string, any>[]): Record<string, number> {
  const mapa: Record<string, number> = {};
  (gestiones || []).forEach((g, i) => {
    const id = convocarIdNorm(g['ID_Registro_Directorio']);
    const clave = id || `__G__${g['ID_Gestion'] || `__F__${i}`}`;
    mapa[clave] = (mapa[clave] || 0) + 1;
  });
  return mapa;
}

function convocarRegistroParaFicha(fila: Record<string, any> | null, headers: string[]): Record<string, any> {
  const registro: Record<string, any> = {};
  (headers || []).forEach((h) => {
    registro[h] = (fila || {})[h];
  });
  const alias: Record<string, string[]> = {
    Estado: ['Estado', 'ESTADO', 'estado', 'Estado / Comuna'],
    Municipio: ['Municipio', 'MUNICIPIO', 'municipio'],
    Parroquia: ['Parroquia', 'PARROQUIA', 'parroquia'],
    'Entidad / Comuna': ['Entidad / Comuna', 'ENTIDAD / COMUNA', 'Entidad', 'Comuna', 'COMUNA'],
    Responsable: ['Responsable', 'RESPONSABLE', 'responsable', 'Contacto'],
    Telefono: ['Telefono', 'Teléfono', 'TELEFONO', 'telefono', 'Telefono_VE', 'Telefono Contacto'],
  };
  Object.keys(alias).forEach((destino) => {
    for (const origen of alias[destino]) {
      const valor = (fila || {})[origen];
      if (valor !== undefined && valor !== null && String(valor).trim() !== '') {
        registro[destino] = valor;
        break;
      }
    }
  });
  return registro;
}

function convocarReporteMezclar(principal: Record<string, any> | null, respaldo: Record<string, any> | null) {
  const salida: Record<string, any> = {};
  Object.keys(respaldo || {}).forEach((k) => {
    salida[k] = respaldo![k];
  });
  Object.keys(principal || {}).forEach((k) => {
    if (principal![k] !== undefined && principal![k] !== null && String(principal![k]).trim() !== '') {
      salida[k] = principal![k];
    }
  });
  return salida;
}

function convocarEnriquecerGestionesEnMemoria(direct: { headers: string[]; rows: any[] }, gestiones: Record<string, any>[]) {
  if (!gestiones.length) return;
  const idxDirCod = convocarIndiceColumna(direct.headers, /codigo.*com|id.*comuna/);
  const idxDirEnt = convocarIndiceColumnaEntidad(direct.headers, direct.rows);
  const colCod = idxDirCod !== -1 ? direct.headers[idxDirCod] : '';
  const colEnt = idxDirEnt !== -1 ? direct.headers[idxDirEnt] : '';
  if (!colCod && !colEnt) return;
  const mapa: Record<string, { codigo: string; entidad: string }> = {};
  (direct.rows || []).forEach((r) => {
    mapa[convocarIdNorm(r._id)] = {
      codigo: colCod ? String(r[colCod] || '').trim() : '',
      entidad: colEnt ? String(r[colEnt] || '').trim() : '',
    };
  });
  gestiones.forEach((g) => {
    const datos = mapa[convocarIdNorm(g['ID_Registro_Directorio'])] || { codigo: '', entidad: '' };
    if (colCod && !g['CODIGO_COM'] && datos.codigo) g['CODIGO_COM'] = datos.codigo;
    if (colEnt && (!g['Entidad / Comuna'] || convocarValorPareceCodigoCom(g['Entidad / Comuna'])) && datos.entidad) {
      g['Entidad / Comuna'] = datos.entidad;
    }
  });
}

function convocarFiltrarGestionesLista(
  gestiones: Record<string, any>[],
  meta: any,
  usuario: string,
  filtros: any,
  esAdmin: boolean
) {
  filtros = filtros || {};
  const permitidos = convocarEstadosDeOperador(meta, usuario).map(convocarNorm);
  const fEstado = convocarNorm(filtros.estado);
  const fMuni = convocarNorm(filtros.municipio);
  const fEstatus = convocarNorm(filtros.estatus);
  const txt = convocarNorm(filtros.texto);
  const soloCompletas = !!(filtros.soloCompletas === true && esAdmin);
  const camposInfo = soloCompletas ? convocarCamposInfoCompletaMeta(meta) : [];

  return (gestiones || []).filter((g) => {
    if (permitidos.length && !permitidos.includes(convocarNorm(g['Estado']))) return false;
    if (fEstado && convocarNorm(g['Estado']) !== fEstado) return false;
    if (fMuni && convocarNorm(g['Municipio']) !== fMuni) return false;
    if (fEstatus && convocarNorm(convocarEstatusCanonico(g['Estatus_Llamada'])) !== fEstatus) return false;
    if (txt) {
      const buscable = [g['Responsable'], g['Telefono'], g['Entidad / Comuna'], g['CODIGO_COM'], g['Parroquia']]
        .join(' ')
        .toLowerCase();
      if (!buscable.includes(txt)) return false;
    }
    if (soloCompletas && !convocarGestionTieneInfoCompleta(g, camposInfo)) return false;
    return true;
  });
}

function convocarCalcularKPIs(
  meta: any,
  direct: { headers: string[]; rows: any[] },
  gestiones: Record<string, any>[],
  usuario: string,
  filtros: any,
  esAdmin: boolean,
  opciones: any = {}
) {
  filtros = filtros || {};
  const baseTodas = opciones.base === 'todas';
  const filtradas = convocarFiltrarGestionesLista(gestiones, meta, usuario, filtros, esAdmin);
  const ultimasAll = convocarIndiceUltimasGestiones(gestiones);
  const ultimasFiltradas = convocarFiltrarGestionesLista(
    Object.keys(ultimasAll).map((k) => ultimasAll[k]),
    meta,
    usuario,
    filtros,
    esAdmin
  );
  const baseEstado = baseTodas ? filtradas : ultimasFiltradas;

  const llamadasPorRegistro = convocarMapaLlamadasPorRegistro(filtradas);
  const llamadasTotales = filtradas.length;

  const filasUniverso = (direct.rows || []).map((r, i) => {
    const id = convocarIdNorm(r._id) || `__DIR__${i}`;
    const plantilla = convocarRegistroParaFicha(r, direct.headers || []);
    const g = ultimasAll[id] || null;
    const fila = convocarReporteMezclar(g, plantilla);
    fila._id = id;
    fila['Estatus_Llamada'] = g ? g['Estatus_Llamada'] || '' : '';
    return fila;
  });
  const universo = convocarFiltrarGestionesLista(filasUniverso, meta, usuario, filtros, esAdmin);
  const sinGestionar = universo.filter((f) => !llamadasPorRegistro[f._id]).length;
  const totalRegistros = universo.length;

  const camposInfo = convocarCamposInfoCompletaMeta(meta);
  const esCount = (fn: (s: any) => boolean) => baseEstado.filter((g) => fn(g['Estatus_Llamada'])).length;
  const confirmadas = esCount(convocarEstatusEsExitosa);
  const pendientes = esCount(convocarEstatusEsPendiente);
  const fallidas = esCount(convocarEstatusEsFallida);
  const contactosEfectivos = esCount(convocarEstatusEsContactoEfectivo);
  const conInformacionCompleta = baseEstado.filter((g) => convocarGestionTieneInfoCompleta(g, camposInfo)).length;

  const propias = filtradas.filter((g) => convocarNorm(g['Operador'] || '') === convocarNorm(usuario));
  const statsOperador = {
    usuario: usuario || '',
    registros: propias.length,
    llamadas: propias.length,
    intentos: propias.length,
    exitosas: propias.filter((g) => convocarEstatusEsExitosa(g['Estatus_Llamada'])).length,
    conInformacionCompleta: propias.filter((g) => convocarGestionTieneInfoCompleta(g, camposInfo)).length,
    fallidas: propias.filter((g) => convocarEstatusEsFallida(g['Estatus_Llamada'])).length,
    pendientes: propias.filter((g) => convocarEstatusEsPendiente(g['Estatus_Llamada'])).length,
    contactosEfectivos: propias.filter((g) => convocarEstatusEsContactoEfectivo(g['Estatus_Llamada'])).length,
    efectividad: 0,
  };
  statsOperador.efectividad = statsOperador.registros
    ? Math.round((statsOperador.contactosEfectivos / statsOperador.registros) * 100)
    : 0;

  const campo = meta.campoSuma || '';
  const suma = campo ? filtradas.reduce((acc, g) => acc + convocarNumero(g[campo]), 0) : 0;
  const metaMeta = convocarNumero(meta.meta);

  const kpis = (Array.isArray(meta.kpis) ? meta.kpis : [])
    .map((k: any) => {
      if (!k || !k.campo) return null;
      const campoKpi = k.campo;
      const metaKpi = convocarNumero(k.meta);
      const tipo = k.tipo === 'conteo' ? 'conteo' : 'suma';
      let valor =
        tipo === 'conteo'
          ? filtradas.filter((g) => String(g[campoKpi] == null ? '' : g[campoKpi]).trim() !== '').length
          : filtradas.reduce((acc, g) => acc + convocarNumero(g[campoKpi]), 0);
      valor = Math.round(valor * 100) / 100;
      return {
        campo: campoKpi,
        label: campoKpi,
        tipo,
        valor,
        meta: metaKpi,
        avance: metaKpi > 0 ? Math.min(100, Math.round((valor / metaKpi) * 100)) : 0,
      };
    })
    .filter(Boolean);

  const pct = (n: number, den: number) => (den > 0 ? Math.round((n / den) * 100) : 0);
  const unidadesAnalizadas = baseTodas ? llamadasTotales + sinGestionar : totalRegistros;

  return {
    base: baseTodas ? 'todas' : 'vigente',
    unidadesAnalizadas,
    totalRegistros,
    gestionados: Object.keys(llamadasPorRegistro).length,
    llamadasRealizadas: llamadasTotales,
    intentos: llamadasTotales,
    confirmadas,
    conInformacionCompleta,
    camposInfoCompleta: camposInfo,
    contactosEfectivos,
    fallidas,
    reintentos: pendientes,
    pendientes,
    sinGestionar,
    tasaEfectividad: pct(contactosEfectivos, unidadesAnalizadas),
    tasaExito: pct(confirmadas, unidadesAnalizadas),
    tasaFallida: pct(fallidas, unidadesAnalizadas),
    llamadasPorRegistro: totalRegistros ? Math.round((llamadasTotales / totalRegistros) * 100) / 100 : 0,
    balance: confirmadas - fallidas,
    statsOperador,
    meta: metaMeta,
    avance: metaMeta > 0 ? Math.min(100, Math.round((confirmadas / metaMeta) * 100)) : 0,
    campoSuma: campo,
    sumaCampo: Math.round(suma * 100) / 100,
    kpis,
  };
}

function convocarOrdenFichasCronologico(items: any[]) {
  return (items || []).slice().sort((a, b) => {
    const fa = String((a && (a['Fecha_Hora_Gestion'] || a.fechaHora || a.fecha || '')) || '');
    const fb = String((b && (b['Fecha_Hora_Gestion'] || b.fechaHora || b.fecha || '')) || '');
    if (fa !== fb) return fa.localeCompare(fb);
    const ia = String((a && (a['ID_Gestion'] || a.idGestion || '')) || '');
    const ib = String((b && (b['ID_Gestion'] || b.idGestion || '')) || '');
    return ia.localeCompare(ib);
  });
}

function convocarReporteCampoEstadoLlamada(meta: any, especifico: boolean): string {
  const campos = (meta && meta.campos) || [];
  if (especifico) {
    const hijos = campos.filter((c: any) => {
      const etiqueta = convocarEtiquetaCampo(c);
      return convocarEsEtiquetaEstadoLlamada(etiqueta) && /especif|detall|segundo/.test(convocarNormLimpia(etiqueta));
    });
    return hijos.length ? convocarEtiquetaCampo(hijos[0]) : '';
  }
  const principales = campos.filter((c: any) => convocarEsCampoEstadoLlamadaPrincipal(convocarEtiquetaCampo(c)));
  if (principales.length) return convocarEtiquetaCampo(principales[0]);
  const amplios = campos.filter((c: any) => convocarEsEtiquetaEstadoLlamada(convocarEtiquetaCampo(c)));
  return amplios.length ? convocarEtiquetaCampo(amplios[0]) : 'Estatus_Llamada';
}

function convocarReporteDimensiones(meta: any) {
  const salida: { clave: string; titulo: string; campo: string }[] = [];
  const vistos: Record<string, boolean> = {};
  const agregar = (clave: string, titulo: string, campo: string, permitirRepetido = false) => {
    if (!campo || (!permitirRepetido && vistos[campo])) return;
    vistos[campo] = true;
    salida.push({ clave, titulo, campo });
  };
  agregar('estado', 'Por Estado', 'Estado');
  agregar('municipio', 'Por Municipio', 'Municipio');
  agregar('parroquia', 'Por Parroquia', 'Parroquia');
  agregar('entidad', 'Por Entidad / Comuna', 'Entidad / Comuna');
  agregar('codigoCom', 'Por CODIGO_COM', 'CODIGO_COM');
  agregar('operador', 'Por Operador', 'Operador');
  agregar('estatus', 'Por estatus derivado', '_estatus');
  agregar('balance', 'Balance Exitosa / Fallida', '_estatus', true);
  agregar('estadoLlamada', 'Por ESTADO DE LA LLAMADA', convocarReporteCampoEstadoLlamada(meta, false));
  agregar('estadoLlamadaEspecifico', 'Por ESTADO DE LA LLAMADA ESPECÍFICO', convocarReporteCampoEstadoLlamada(meta, true));
  agregar('fechaConvocatoria', 'Por fecha de la convocatoria', 'Fecha_Convocatoria');
  agregar('fechaGestion', 'Por fecha de gestión', 'Fecha_Hora_Gestion');
  (meta?.campos || []).forEach((campo: any, i: number) => {
    const etiqueta = convocarEtiquetaCampo(campo);
    if (!etiqueta || campo.tipo === 'guion') return;
    if (convocarEsCampoInterno(campo, meta?.secciones || [])) return;
    agregar('campo_' + i, 'Por ' + etiqueta, etiqueta);
  });
  return salida;
}

function convocarReporteBaseDatos(
  meta: any,
  direct: { headers: string[]; rows: any[] },
  gestiones: Record<string, any>[],
  usuario: string,
  filtros: any,
  opciones: { base: string },
  esAdmin: boolean
) {
  const ultimas = convocarIndiceUltimasGestiones(gestiones);
  const intentos = convocarMapaLlamadasPorRegistro(gestiones);
  const porId: Record<string, any> = {};
  (direct.rows || []).forEach((r, i) => {
    const id = convocarIdNorm(r._id) || `__DIR__${i}`;
    porId[id] = r;
  });

  let base: Record<string, any>[] = [];
  if (opciones.base === 'todas') {
    const vistos: Record<string, boolean> = {};
    base = (gestiones || []).map((g, i) => {
      const id = convocarIdNorm(g['ID_Registro_Directorio']) || `__G__${g['ID_Gestion'] || `__F__${i}`}`;
      const plantilla = porId[id] ? convocarRegistroParaFicha(porId[id], direct.headers) : null;
      const fila = convocarReporteMezclar(g, plantilla);
      fila._id = id;
      fila._intentos = 1;
      fila._estatus = convocarEstatusCanonico(g['Estatus_Llamada']) || 'Pendiente';
      fila._ultima = ultimas[id] === g;
      fila._soloGestion = !plantilla;
      vistos[id] = true;
      return fila;
    });
    Object.keys(porId).forEach((id) => {
      if (vistos[id]) return;
      const fila = convocarReporteMezclar({}, convocarRegistroParaFicha(porId[id], direct.headers));
      fila._id = id;
      fila._intentos = 0;
      fila._estatus = 'Sin gestionar';
      fila._ultima = false;
      fila._soloGestion = false;
      base.push(fila);
    });
  } else {
    const usados: Record<string, boolean> = {};
    (direct.rows || []).forEach((r, i) => {
      const id = convocarIdNorm(r._id) || `__DIR__${i}`;
      const normalizado = convocarRegistroParaFicha(r, direct.headers);
      const g = ultimas[id];
      const fila = convocarReporteMezclar(g || {}, normalizado);
      fila._id = id;
      fila._intentos = intentos[id] || (g ? 1 : 0);
      fila._estatus = g ? convocarEstatusCanonico(g['Estatus_Llamada']) || 'Pendiente' : 'Sin gestionar';
      fila._ultima = !!g;
      fila._soloGestion = false;
      usados[id] = true;
      base.push(fila);
    });
    Object.keys(ultimas).forEach((id) => {
      if (usados[id]) return;
      const g = ultimas[id];
      const fila = convocarReporteMezclar(g, null);
      fila._id = id;
      fila._intentos = intentos[id] || 1;
      fila._estatus = convocarEstatusCanonico(g['Estatus_Llamada']) || 'Pendiente';
      fila._ultima = true;
      fila._soloGestion = true;
      base.push(fila);
    });
  }
  return convocarFiltrarGestionesLista(base, meta, usuario, filtros, esAdmin);
}

function convocarReporteAgrupar(base: Record<string, any>[], dimension: { clave: string; titulo: string; campo: string }, camposInfo: string[]) {
  const grupos: Record<string, { nombre: string; m: any }> = {};
  (base || []).forEach((fila) => {
    const val = fila[dimension.campo];
    const nombre = val == null || String(val).trim() === '' ? '(sin dato)' : String(val).trim();
    const clave = convocarNormLimpia(nombre).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'sin_dato';
    if (!grupos[clave]) {
      grupos[clave] = {
        nombre,
        m: { registros: 0, llamadas: 0, contactosEfectivos: 0, exitosa: 0, pendiente: 0, fallida: 0, sinGestionar: 0, conInformacionCompleta: 0 },
      };
    }
    const m = grupos[clave].m;
    m.registros++;
    m.llamadas += fila._intentos == null ? 1 : convocarNumeroEntero(fila._intentos);
    const estatus = convocarEstatusCanonico(fila._estatus || fila['Estatus_Llamada']) || fila._estatus || '';
    if (fila._estatus === 'Sin gestionar' || !estatus) m.sinGestionar++;
    else if (convocarEstatusEsExitosa(estatus)) {
      m.exitosa++;
      m.contactosEfectivos++;
    } else if (convocarEstatusEsPendiente(estatus)) {
      m.pendiente++;
      m.contactosEfectivos++;
    } else if (convocarEstatusEsFallida(estatus)) m.fallida++;
    else m.sinGestionar++;

    if (convocarGestionTieneInfoCompleta({ ...fila, Estatus_Llamada: estatus }, camposInfo)) m.conInformacionCompleta++;
  });

  const columnas = [
    'Categoría', 'Registros', 'Llamadas', 'Contactos efectivos', 'Exitosa',
    'Pendiente', 'Fallida', 'Sin gestionar', 'Con información completa',
    'Balance Exitosa-Fallida', '% efectividad', '% éxito', '% fallida',
  ];
  const filas: any[][] = Object.keys(grupos)
    .map((clave) => {
      const g = grupos[clave];
      const m = g.m;
      const pct = (n: number) => (m.registros ? Math.round((n / m.registros) * 100) : 0);
      return [
        g.nombre, m.registros, m.llamadas, m.contactosEfectivos, m.exitosa,
        m.pendiente, m.fallida, m.sinGestionar, m.conInformacionCompleta,
        m.exitosa - m.fallida, pct(m.contactosEfectivos), pct(m.exitosa), pct(m.fallida),
      ];
    })
    .sort((a, b) => b[1] - a[1] || b[4] - a[4] || String(a[0]).localeCompare(String(b[0])));

  const total = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  filas.forEach((f) => {
    for (let i = 1; i <= 9; i++) total[i - 1] += convocarNumeroEntero(f[i]);
  });
  const pctTotal = (n: number) => (total[0] ? Math.round((n / total[0]) * 100) : 0);
  filas.push([
    'TOTAL', total[0], total[1], total[2], total[3], total[4], total[5],
    total[6], total[7], total[8], pctTotal(total[2]), pctTotal(total[3]), pctTotal(total[4]),
  ]);

  return { clave: dimension.clave, titulo: dimension.titulo, columnas, filas };
}

function convocarReporteValidar(resumen: any, secciones: any[]) {
  const r = resumen || {};
  const porEstado = (secciones || []).find((s) => s.clave === 'estado');
  const totalFila = porEstado && porEstado.filas ? porEstado.filas.find((f: any[]) => String(f[0]) === 'TOTAL') : null;
  const sumaEstatus = (r.confirmadas || 0) + (r.pendientes || 0) + (r.fallidas || 0) + (r.sinGestionar || 0);
  const baseCount = r.unidadesAnalizadas || (r.base === 'todas' ? (r.llamadasRealizadas || 0) + (r.sinGestionar || 0) : r.totalRegistros || 0);
  const checks = [
    {
      nombre: r.base === 'todas' ? 'Estatus contra universo (llamadas + sin gestionar)' : 'Estatus contra universo',
      esperado: baseCount,
      obtenido: sumaEstatus,
      ok: sumaEstatus === baseCount,
    },
    {
      nombre: 'Contactos efectivos',
      esperado: (r.confirmadas || 0) + (r.pendientes || 0),
      obtenido: r.contactosEfectivos || 0,
      ok: (r.contactosEfectivos || 0) === (r.confirmadas || 0) + (r.pendientes || 0),
    },
    {
      nombre: 'Balance Exitosa-Fallida',
      esperado: (r.confirmadas || 0) - (r.fallidas || 0),
      obtenido: r.balance || 0,
      ok: (r.balance || 0) === (r.confirmadas || 0) - (r.fallidas || 0),
    },
    {
      nombre: r.base === 'todas' ? 'Unidades por Estado (llamadas + sin gestionar)' : 'Registros por Estado',
      esperado: baseCount,
      obtenido: totalFila ? convocarNumeroEntero(totalFila[1]) : 0,
      ok: !!totalFila && convocarNumeroEntero(totalFila[1]) === baseCount,
    },
    {
      nombre: 'Llamadas por Estado',
      esperado: r.llamadasRealizadas || 0,
      obtenido: totalFila ? convocarNumeroEntero(totalFila[2]) : 0,
      ok: !!totalFila && convocarNumeroEntero(totalFila[2]) === (r.llamadasRealizadas || 0),
    },
  ];
  return {
    ok: checks.every((c) => c.ok),
    checks,
    errores: checks.filter((c) => !c.ok).map((c) => c.nombre),
  };
}

function convocarReporteCsvCelda(valor: any): string {
  let s = valor == null ? '' : String(valor);
  if (/^[=+@\t\r]/.test(s) || (/^-/.test(s) && !/^-\d/.test(s))) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}

function convocarReporteCsvFila(celdas: any[]): string {
  return (celdas || []).map(convocarReporteCsvCelda).join(',') + '\r\n';
}

function convocarReporteColumnasDatos(meta: any, direct: any): string[] {
  const columnas: string[] = [];
  const agregar = (h: string) => {
    const nombre = String(h == null ? '' : h).trim();
    if (nombre && !columnas.includes(nombre)) columnas.push(nombre);
  };
  CONV_BASE_HEADERS.forEach(agregar);
  ((meta && meta.headers) || []).forEach(agregar);
  ((direct && direct.headers) || []).forEach(agregar);
  ['Estatus_Canonico', 'Intentos_Calculados', 'Es_Ultima_Gestion', 'Origen_Fila'].forEach(agregar);
  return columnas;
}

// =============================================================================
// Despachador de acciones `convocar*`
// =============================================================================
export async function handleBrianaConvocatoriaAction(action: string, args: any[] = [], body: any = {}): Promise<any> {
  switch (action) {
    case 'convocarObtenerMeta': {
      const nombre = String(args[0] || body?.nombre || '').trim();
      return await fetchMeta(nombre);
    }

    case 'convocarConfigurarCampana': {
      const config = (args[0] || body || {}) as any;
      await requireAdmin(config.usuario || '');
      const nombre = String(config.nombre || '').trim();
      const modalidad = config.modalidad || 'Tradicional';
      if (!nombre) return { ok: false, error: 'Nombre de campaña requerido' };

      const key = convocarKey(nombre);
      if (modalidad !== 'Convocatoria') {
        await supabaseBriana.from('briana_convocatoria_meta').delete().eq('campana_key', key);
        return { ok: true, skip: true };
      }

      const campana = (await fetchCampana(nombre)) || {};
      const formNombre = config.formNombre || campana.formulario_id || '';
      if (!formNombre) {
        return { ok: false, error: 'El modo Convocatoria requiere un formulario de Briana asignado.' };
      }

      const { data: formRows } = await supabaseBriana
        .from('briana_formularios')
        .select('*')
        .ilike('nombre', formNombre.trim())
        .limit(1);
      if (!formRows || !formRows.length) {
        return { ok: false, error: 'No existe el formulario: ' + formNombre };
      }

      const parsed = convocarParseFormulario(formRows[0].campos);
      const campos = parsed.campos;
      if (!campos.length) {
        return { ok: false, error: 'El formulario asignado no tiene campos configurados.' };
      }

      const anterior = (await fetchMeta(nombre)) || ({} as any);
      const hoy = getCaracasParts().yyyyMMdd;
      const fecha = String(campana.fecha || config.fecha || hoy).slice(0, 10);
      const fechaConvocatoria = convocarFechaISO(config.fechaConvocatoria) || convocarFechaISO(anterior.fechaConvocatoria) || convocarFechaISO(config.fecha) || fecha;
      const convId = anterior.id || convocarIdCorto();
      const headers = convocarConstruirHeaders(campos);
      const estados = Array.isArray(config.estados) && config.estados.length ? config.estados : anterior.estados || [];
      const estadosEfectivos = convocarNormalizarEstadosEfectivos(config, campos, anterior);
      const reintentoPorOpcion = convocarNormalizarReintentoPorOpcion(config, campos, anterior);
      const camposInfoCompleta = convocarNormalizarCamposInfoCompleta(config, campos, parsed.secciones, anterior);
      const kpis = convocarNormalizarKPIs(config.kpis, campos, anterior.kpis, config.campoSuma || anterior.campoSuma, convocarNumero(config.meta || campana.meta));
      const kpiSuma = kpis.find((k: any) => k.tipo === 'suma');
      const campoSumaFinal = kpiSuma ? kpiSuma.campo : config.campoSuma || anterior.campoSuma || convocarCampoSumaPorDefecto(campos);
      const metaFinal = kpis.length && convocarNumero(kpis[0].meta) > 0 ? convocarNumero(kpis[0].meta) : convocarNumero(config.meta || campana.meta);
      const wsPersonal = convocarNumeroWhatsApp(config.wsPersonal || anterior.wsPersonal || '');

      const record = {
        campana_key: key,
        conv_id: convId,
        nombre,
        fecha,
        fecha_convocatoria: fechaConvocatoria,
        modalidad: 'Convocatoria',
        form_nombre: formNombre,
        dir_headers: anterior.dirHeaders || [],
        headers,
        campos,
        secciones: parsed.secciones,
        estados,
        estados_por_operador: config.estadosPorOperador || anterior.estadosPorOperador || {},
        estados_efectivos: estadosEfectivos,
        reintento_por_opcion: reintentoPorOpcion,
        campos_info_completa: camposInfoCompleta,
        kpis,
        campo_suma: campoSumaFinal,
        meta_num: metaFinal,
        ws_personal: wsPersonal,
        dialogo: config.dialogo || campana.dialogo || '',
        updated_at: new Date().toISOString(),
      };

      const { data: saved, error } = await supabaseBriana
        .from('briana_convocatoria_meta')
        .upsert(record, { onConflict: 'campana_key' })
        .select('*')
        .single();
      if (error) return { ok: false, error: error.message };
      return { ok: true, meta: rowToMeta(saved) };
    }

    case 'convocarSincronizarEsquema': {
      const nombre = String(args[0] || '').trim();
      const usuario = String(args[1] || '').trim();
      await requireAdmin(usuario);
      const meta = await fetchMeta(nombre);
      if (!meta) return { ok: false, error: 'Campaña no configurada en modo Convocatoria' };
      return await handleBrianaConvocatoriaAction('convocarConfigurarCampana', [
        {
          nombre: meta.nombre,
          modalidad: 'Convocatoria',
          formNombre: meta.formNombre,
          estados: meta.estados,
          estadosPorOperador: meta.estadosPorOperador,
          campoSuma: meta.campoSuma,
          kpis: meta.kpis,
          meta: meta.meta,
          dialogo: meta.dialogo,
          fechaConvocatoria: meta.fechaConvocatoria,
          wsPersonal: meta.wsPersonal,
          usuario,
        },
      ]);
    }

    case 'convocarObtenerContexto': {
      const nombre = String(args[0] || '').trim();
      const usuario = String(args[1] || '').trim();
      const meta = await fetchMeta(nombre);
      if (!meta) return { error: 'Esta campaña no está configurada en modo Convocatoria.' };
      const campana = (await fetchCampana(nombre)) || {};
      const permitidos = convocarEstadosDeOperador(meta, usuario);
      return {
        campana: {
          nombre,
          dialogo: campana.dialogo || meta.dialogo || 'Sin diálogo asignado.',
          meta: campana.meta || meta.meta || 0,
          estatus: campana.estatus || 'Activa',
        },
        campos: meta.campos || [],
        secciones: meta.secciones || [],
        headers: meta.headers || [],
        estadosCampana: meta.estados || [],
        estadosPermitidos: permitidos,
        estatus: CONV_ESTATUS,
        campoSuma: meta.campoSuma || '',
        fechaConvocatoria: convocarFechaISO(meta.fechaConvocatoria) || '',
        wsPersonal: convocarNumeroWhatsApp(meta.wsPersonal) || '',
        formulario: meta.formNombre,
        carpetaUrl: '',
        esAdmin: await isAdminOrAnalyst(usuario),
      };
    }

    case 'convocarObtenerEstadosDisponibles': {
      const nombre = String(args[0] || '').trim();
      const vistos: Record<string, string> = {};
      const agregar = (valor: any) => {
        const v = String(valor == null ? '' : valor).trim();
        if (!v || convocarNorm(v) === 'todos') return;
        const clave = convocarNorm(v);
        if (!vistos[clave]) vistos[clave] = v;
      };

      ESTADOS_VENEZUELA.forEach(agregar);

      const { data: metas } = await supabaseBriana.from('briana_convocatoria_meta').select('estados');
      (metas || []).forEach((m: any) => (m.estados || []).forEach(agregar));

      if (nombre) {
        const direct = await fetchDirectorio(nombre);
        const idx = convocarIndiceColumna(direct.headers, /estad|estatus/);
        if (idx !== -1) {
          const col = direct.headers[idx];
          direct.rows.forEach((r) => agregar(r[col]));
        }
        const gestiones = await fetchGestiones(nombre);
        gestiones.forEach((g) => agregar(g['Estado']));
      }

      return {
        estados: Object.keys(vistos)
          .map((k) => vistos[k])
          .sort((a, b) => convocarNorm(a).localeCompare(convocarNorm(b))),
      };
    }

    case 'convocarListarCampanas': {
      const { data: campanas } = await supabaseBriana
        .from('briana_campanas')
        .select('*')
        .eq('estatus', 'Activa')
        .order('id', { ascending: true });
      const { data: metas } = await supabaseBriana.from('briana_convocatoria_meta').select('*');
      const metaByKey: Record<string, any> = {};
      (metas || []).forEach((m: any) => {
        metaByKey[m.campana_key] = rowToMeta(m);
      });

      return (campanas || [])
        .map((c: any) => {
          const meta = metaByKey[convocarKey(c.nombre)];
          if (!meta) return null;
          return {
            nombre: c.nombre,
            formulario: meta.formNombre,
            meta: meta.meta || 0,
            carpetaUrl: '',
            registro: meta.id,
            estados: meta.estados || [],
          };
        })
        .filter(Boolean);
    }

    case 'convocarObtenerFormularios': {
      const { data: forms } = await supabaseBriana
        .from('briana_formularios')
        .select('*')
        .order('id', { ascending: true });
      return (forms || []).map((f: any, i: number) => {
        const parsed = convocarParseFormulario(f.campos);
        return { nombre: f.nombre, fila: i + 2, campos: parsed.campos, secciones: parsed.secciones };
      });
    }

    case 'convocarGuardarDirectorio': {
      const nombre = String(args[0] || '').trim();
      const matriz = args[1] || [];
      const usuario = String(args[2] || '').trim();
      await requireAdmin(usuario);

      if (!Array.isArray(matriz) || matriz.length < 2) {
        return { ok: false, error: 'El directorio debe tener encabezado y al menos un registro.' };
      }
      const meta = await fetchMeta(nombre);
      if (!meta) return { ok: false, error: 'Campaña no configurada' };

      const key = convocarKey(nombre);
      const headers: string[] = (matriz[0] || []).map((h: any) => String(h == null ? '' : h).trim());
      const idxId = headers.findIndex((h) => /^(id|id_registro|id_registro_directorio)$/i.test(h));
      const idxEstado = convocarIndiceColumna(headers, /estad|estatus/);
      const estados: string[] = [];

      const rowsToInsert = matriz.slice(1).map((fila: any[], idx: number) => {
        const obj: Record<string, any> = {};
        headers.forEach((h, i) => {
          obj[h] = fila[i] != null ? fila[i] : '';
        });
        if (idxEstado !== -1) {
          const est = String(fila[idxEstado] || '').trim();
          if (est && !estados.includes(est)) estados.push(est);
        }
        const idReg = idxId !== -1 ? String(fila[idxId] || '').trim() || String(idx + 1) : String(idx + 1);
        return {
          campana_key: key,
          campana_nombre: nombre,
          fila_idx: idx + 1,
          id_registro: idReg,
          datos: obj,
        };
      });

      await supabaseBriana.from('briana_convocatoria_directorio').delete().eq('campana_key', key);
      for (let i = 0; i < rowsToInsert.length; i += 500) {
        const { error: insErr } = await supabaseBriana
          .from('briana_convocatoria_directorio')
          .insert(rowsToInsert.slice(i, i + 500));
        if (insErr) return { ok: false, error: insErr.message };
      }

      const estadosFinal = estados.length ? estados : meta.estados || [];
      await supabaseBriana
        .from('briana_convocatoria_meta')
        .update({
          dir_headers: headers,
          estados: estadosFinal,
          updated_at: new Date().toISOString(),
        })
        .eq('campana_key', key);

      return { ok: true, registros: rowsToInsert.length, estados: estadosFinal };
    }

    case 'convocarCargarDirectorio': {
      const nombre = String(args[0] || '').trim();
      const usuario = String(args[1] || '').trim();
      const filtros = (args[2] || {}) as any;

      const meta = await fetchMeta(nombre);
      if (!meta) return { error: 'Campaña no configurada', rows: [] };
      const esAdmin = await isAdminOrAnalyst(usuario);

      const [direct, gestiones, reservas] = await Promise.all([
        fetchDirectorio(nombre, meta),
        fetchGestiones(nombre),
        fetchReservaMapa(nombre),
      ]);

      convocarEnriquecerGestionesEnMemoria(direct, gestiones);
      const porId = convocarIndiceUltimasGestiones(gestiones);
      const intentosPorId = convocarMapaIntentos(gestiones);

      const permitidos = convocarEstadosDeOperador(meta, usuario)
        .map(convocarNorm)
        .filter((e) => !!e && e !== 'todos');
      const idxEstado = convocarIndiceColumna(direct.headers, /estad|estatus/);
      const idxMuni = convocarIndiceColumna(direct.headers, /municip/);
      const idxEntidadFinal = convocarIndiceColumnaEntidad(direct.headers, direct.rows);
      const idxCodigoCom = convocarIndiceColumna(direct.headers, /codigo.*com|id.*comuna/);
      const idxParroquia = convocarIndiceColumna(direct.headers, /parroqu/);
      const idxResp = convocarIndiceColumna(direct.headers, /responsable|contacto/);
      const idxTel = convocarIndiceColumna(direct.headers, /tel|celular|movil|phone/);

      const txt = convocarNorm(filtros.texto);
      const filtroEstado = convocarNorm(filtros.estado);
      const filtroMuni = convocarNorm(filtros.municipio);
      const filtroEstatus = convocarNorm(filtros.estatus);
      const soloCompletas = !!(filtros.soloCompletas === true && esAdmin);
      const camposInfo = soloCompletas ? convocarCamposInfoCompletaMeta(meta) : [];

      const valorEstadoFila = (r: any) => (idxEstado !== -1 ? String(r[direct.headers[idxEstado]] || '') : '');
      const valorMuniFila = (r: any) => (idxMuni !== -1 ? String(r[direct.headers[idxMuni]] || '') : '');
      const estatusFila = (r: any) => (porId[convocarIdNorm(r._id)] || {})['Estatus_Llamada'] || 'Pendiente';

      const coincideTexto = (r: any) => {
        if (!txt) return true;
        const buscable = [
          idxResp !== -1 ? r[direct.headers[idxResp]] : '',
          idxEntidadFinal !== -1 ? r[direct.headers[idxEntidadFinal]] : '',
          idxCodigoCom !== -1 ? r[direct.headers[idxCodigoCom]] : '',
          idxParroquia !== -1 ? r[direct.headers[idxParroquia]] : '',
          idxTel !== -1 ? r[direct.headers[idxTel]] : '',
        ]
          .join(' ')
          .toLowerCase();
        return buscable.includes(txt);
      };

      const base = direct.rows.filter((r) => {
        const e = convocarNorm(valorEstadoFila(r));
        return !permitidos.length || !e || permitidos.includes(e);
      });

      const coincideFiltros = (r: any, op: any = {}) => {
        if (op.estado && convocarNorm(valorEstadoFila(r)) !== op.estado) return false;
        if (op.municipio && idxMuni !== -1 && convocarNorm(valorMuniFila(r)) !== op.municipio) return false;
        if (op.estatus && convocarNorm(convocarEstatusCanonico(estatusFila(r))) !== op.estatus) return false;
        if (op.texto && !coincideTexto(r)) return false;
        if (soloCompletas) {
          const gestion = porId[convocarIdNorm(r._id)] || {};
          if (!convocarGestionTieneInfoCompleta(gestion, camposInfo)) return false;
        }
        return true;
      };

      const rows = base
        .filter((r) => coincideFiltros(r, { estado: filtroEstado, municipio: filtroMuni, estatus: filtroEstatus, texto: txt }))
        .map((r) => {
          const idNorm = convocarIdNorm(r._id);
          const gestion = porId[idNorm] || {};
          const reserva = reservas[idNorm] || null;
          return {
            _id: r._id,
            _idx: r._idx,
            _estatus: estatusFila(r),
            _cierreDefinitivo: convocarCierreDefinitivoDesdeCampos(gestion, meta),
            _fechaConvocatoria: convocarFechaISO(gestion['Fecha_Convocatoria']) || convocarFechaISO(meta.fechaConvocatoria) || '',
            _reintentoFecha: gestion['Fecha_Reintento'] || '',
            _reintentoHora: gestion['Hora_Reintento'] || '',
            _gestionado: !!gestion['ID_Gestion'],
            _intentos: intentosPorId[idNorm] || 0,
            _operadorGestion: gestion['Operador'] || '',
            _reservadoPor: reserva && convocarNorm(reserva.usuario) !== convocarNorm(usuario) ? reserva.usuario || '' : '',
            _responsable: idxResp !== -1 ? r[direct.headers[idxResp]] : '',
            _telefono: idxTel !== -1 ? r[direct.headers[idxTel]] : '',
            _estado: valorEstadoFila(r),
            _municipio: valorMuniFila(r),
            _parroquia: idxParroquia !== -1 ? r[direct.headers[idxParroquia]] : '',
            _entidad: idxEntidadFinal !== -1 ? r[direct.headers[idxEntidadFinal]] : '',
            _codigoCom: idxCodigoCom !== -1 ? r[direct.headers[idxCodigoCom]] : '',
          };
        });

      const unicos = (filas: any[], idx: number) => {
        const valores: string[] = [];
        if (idx === -1) return valores;
        filas.forEach((r) => {
          const v = String(r[direct.headers[idx]] || '').trim();
          if (v && !valores.includes(v)) valores.push(v);
        });
        valores.sort();
        return valores;
      };

      const estados = unicos(
        base.filter((r) => coincideFiltros(r, { municipio: filtroMuni, estatus: filtroEstatus, texto: txt })),
        idxEstado
      );
      const municipios = unicos(
        base.filter((r) => coincideFiltros(r, { estado: filtroEstado, estatus: filtroEstatus, texto: txt })),
        idxMuni
      );

      const kpi = convocarCalcularKPIs(meta, direct, gestiones, usuario, filtros, esAdmin);

      return {
        rows,
        headers: direct.headers,
        estados,
        municipios,
        totalDirectorio: direct.rows.length,
        tieneColumnaEstado: idxEstado !== -1,
        carpetaUrl: '',
        kpi,
      };
    }

    case 'convocarReservarFila': {
      const nombre = String(args[0] || '').trim();
      const idRegistro = String(args[1] || '').trim();
      const usuario = String(args[2] || '').trim();
      const meta = await fetchMeta(nombre);
      if (!meta) return { ok: false, error: 'Campaña no configurada' };
      const id = convocarIdNorm(idRegistro);
      if (!id) return { ok: false, error: 'Registro inválido' };

      const key = convocarKey(nombre);
      const ahora = Date.now();
      const { data: activa } = await supabaseBriana
        .from('briana_convocatoria_reservas')
        .select('*')
        .eq('campana_key', key)
        .eq('id_registro', id)
        .maybeSingle();

      if (activa && Number(activa.expira_ms) > ahora && convocarNorm(activa.usuario) !== convocarNorm(usuario)) {
        return {
          ok: false,
          error: `Este registro ya está siendo gestionado por ${activa.usuario || 'otro operador'}.`,
          reservadoPor: activa.usuario || '',
        };
      }

      const gestiones = await fetchGestiones(nombre);
      const gestion = convocarIndiceUltimasGestiones(gestiones)[id] || null;
      const esAdmin = await isAdminOrAnalyst(usuario);

      if (gestion && gestion['ID_Gestion']) {
        const estatus = convocarEstatusCanonico(gestion['Estatus_Llamada']);
        if (estatus === 'Exitosa') {
          return {
            ok: false,
            error: 'Este registro ya fue gestionado como exitoso. No se debe volver a llamar.',
            yaGestionada: true,
          };
        }
        if (estatus === 'Pendiente' && convocarNorm(gestion['Operador'] || '') !== convocarNorm(usuario) && !esAdmin) {
          return {
            ok: false,
            error: `Este reintento está asignado a ${gestion['Operador'] || 'otro operador'}.`,
            reservadoPor: gestion['Operador'] || '',
          };
        }
      }

      const permitidos = convocarEstadosDeOperador(meta, usuario).map(convocarNorm);
      if (permitidos.length && gestion && gestion['Estado'] && !permitidos.includes(convocarNorm(gestion['Estado']))) {
        return { ok: false, error: 'No tienes acceso a este registro.' };
      }

      const expira = ahora + CONV_RESERVA_TTL;
      await supabaseBriana.from('briana_convocatoria_reservas').upsert(
        {
          campana_key: key,
          id_registro: id,
          usuario: usuario || '',
          estado: gestion ? gestion['Estado'] || '' : '',
          id_gestion: gestion ? gestion['ID_Gestion'] || '' : '',
          inicio_ms: ahora,
          expira_ms: expira,
        },
        { onConflict: 'campana_key,id_registro' }
      );
      return { ok: true, expira, usuario: usuario || '' };
    }

    case 'convocarRenovarReserva': {
      const nombre = String(args[0] || '').trim();
      const idRegistro = String(args[1] || '').trim();
      const usuario = String(args[2] || '').trim();
      const key = convocarKey(nombre);
      const id = convocarIdNorm(idRegistro);
      const { data: reserva } = await supabaseBriana
        .from('briana_convocatoria_reservas')
        .select('*')
        .eq('campana_key', key)
        .eq('id_registro', id)
        .maybeSingle();
      if (!reserva) return { ok: false, error: 'Tu reserva venció. Vuelve a abrir el registro.' };
      if (convocarNorm(reserva.usuario) !== convocarNorm(usuario)) {
        return { ok: false, error: 'La reserva pertenece a otro operador.' };
      }
      const expira = Date.now() + CONV_RESERVA_TTL;
      await supabaseBriana
        .from('briana_convocatoria_reservas')
        .update({ expira_ms: expira })
        .eq('campana_key', key)
        .eq('id_registro', id);
      return { ok: true, expira };
    }

    case 'convocarLiberarReserva': {
      const nombre = String(args[0] || '').trim();
      const idRegistro = String(args[1] || '').trim();
      const usuario = String(args[2] || '').trim();
      const key = convocarKey(nombre);
      const id = convocarIdNorm(idRegistro);
      const { data: reserva } = await supabaseBriana
        .from('briana_convocatoria_reservas')
        .select('*')
        .eq('campana_key', key)
        .eq('id_registro', id)
        .maybeSingle();
      if (!reserva) return { ok: true };
      if (!usuario || convocarNorm(reserva.usuario) === convocarNorm(usuario)) {
        await supabaseBriana
          .from('briana_convocatoria_reservas')
          .delete()
          .eq('campana_key', key)
          .eq('id_registro', id);
        return { ok: true };
      }
      return { ok: false };
    }

    case 'convocarGuardarGestion': {
      const nombre = String(args[0] || '').trim();
      const usuario = String(args[1] || '').trim();
      const payload = (args[2] || {}) as any;

      const meta = await fetchMeta(nombre);
      if (!meta) return { ok: false, error: 'Campaña no configurada' };

      const errorSuma = convocarValidarSumas(meta.campos || [], payload.campos || {});
      if (errorSuma) return { ok: false, error: errorSuma };

      const estatus = convocarEstatusLlamadaDesdeCampos(payload.campos || {}, meta.campos || [], meta);
      const cierreDefinitivo = convocarCierreDefinitivoDesdeCampos(payload.campos || {}, meta);
      const requiereAgenda = estatus === 'Pendiente' && !cierreDefinitivo;
      let reintentoFecha = requiereAgenda ? String(payload.reintentoFecha || '') : '';
      let reintentoHora = requiereAgenda ? String(payload.reintentoHora || '') : '';
      const autoAgendado = !!(payload.autoAgendar && requiereAgenda && (!reintentoFecha || !reintentoHora));
      if (autoAgendado) {
        const auto = convocarAutoAgendar();
        reintentoFecha = auto.fecha;
        reintentoHora = auto.hora;
      }
      const errorReintento = convocarValidarReintento(requiereAgenda, reintentoFecha, reintentoHora);
      if (errorReintento) return { ok: false, error: errorReintento };

      const key = convocarKey(nombre);
      const idRegistroRaw = String(payload.idRegistro || '');
      const idRegistroNorm = convocarIdNorm(idRegistroRaw);
      const direct = await fetchDirectorio(nombre, meta);
      const dirRow = direct.rows.find((r) => convocarIdNorm(r._id) === idRegistroNorm) || null;
      const idxCod = convocarIndiceColumna(direct.headers, /codigo.*com|id.*comuna/);
      const idxEnt = convocarIndiceColumnaEntidad(direct.headers, direct.rows);
      const codigoCom = (idxCod !== -1 && dirRow ? String(dirRow[direct.headers[idxCod]] || '').trim() : '') || String(payload.codigoCom || '');
      const entidadComuna = (idxEnt !== -1 && dirRow ? String(dirRow[direct.headers[idxEnt]] || '').trim() : '') || String(payload.entidad || '');

      const { data: prevRows } = await supabaseBriana
        .from('briana_convocatoria_gestiones')
        .select('intentos')
        .eq('campana_key', key)
        .eq('id_registro', idRegistroNorm || idRegistroRaw);
      let maxPrev = prevRows ? prevRows.length : 0;
      (prevRows || []).forEach((p: any) => {
        if ((p.intentos || 0) > maxPrev) maxPrev = p.intentos;
      });
      const intentos = maxPrev + 1;

      const { yyyyMMdd, full } = getCaracasParts();
      const fechaConvocatoria = convocarFechaISO(payload.fechaConvocatoria) || convocarFechaISO(meta.fechaConvocatoria) || yyyyMMdd;
      const idGestion = convocarIdGestion();

      const { data: inserted, error: insErr } = await supabaseBriana
        .from('briana_convocatoria_gestiones')
        .insert({
          campana_key: key,
          campana_nombre: nombre,
          id_gestion: idGestion,
          id_registro: idRegistroNorm || idRegistroRaw,
          codigo_com: codigoCom,
          estado: payload.estado || '',
          municipio: payload.municipio || '',
          parroquia: payload.parroquia || '',
          entidad_comuna: entidadComuna,
          responsable: payload.responsable || '',
          telefono: payload.telefono || '',
          estatus_llamada: estatus || 'Pendiente',
          intentos,
          fecha_reintento: requiereAgenda ? reintentoFecha : '',
          hora_reintento: requiereAgenda ? reintentoHora : '',
          operador: usuario || '',
          fecha_convocatoria: fechaConvocatoria,
          fecha_hora_gestion: full,
          campos: payload.campos || {},
        })
        .select('id')
        .single();

      if (insErr) return { ok: false, error: insErr.message };

      // Liberar reserva
      await supabaseBriana
        .from('briana_convocatoria_reservas')
        .delete()
        .eq('campana_key', key)
        .eq('id_registro', idRegistroNorm || idRegistroRaw);

      return {
        ok: true,
        idGestion,
        fila: inserted?.id || 1,
        intentos,
        autoAgendado,
        cierreDefinitivo,
        fechaConvocatoria,
        reintentoFecha,
        reintentoHora,
      };
    }

    case 'convocarObtenerGestionParaEditar': {
      const nombre = String(args[0] || '').trim();
      const usuario = String(args[1] || '').trim();
      const idGestion = String(args[2] || '').trim();
      await requireAdmin(usuario);
      const meta = await fetchMeta(nombre);
      if (!meta) return { ok: false, error: 'Campaña no configurada' };
      if (!idGestion) return { ok: false, error: 'Falta el ID de la gestión.' };

      const { data: row } = await supabaseBriana
        .from('briana_convocatoria_gestiones')
        .select('*')
        .eq('campana_key', convocarKey(nombre))
        .eq('id_gestion', idGestion)
        .maybeSingle();
      if (!row) return { ok: false, error: 'No se encontró la gestión.' };
      const gestion = gestionRowToObj(row);
      if (!convocarEstatusEsExitosa(gestion['Estatus_Llamada'])) {
        return { ok: false, error: 'Solo se pueden editar gestiones Exitosa.' };
      }
      return {
        ok: true,
        idGestion,
        gestion,
        campos: meta.campos || [],
        secciones: meta.secciones || [],
        fechaConvocatoria: convocarFechaISO(gestion['Fecha_Convocatoria']) || convocarFechaISO(meta.fechaConvocatoria) || '',
      };
    }

    case 'convocarActualizarGestionExitosa': {
      const nombre = String(args[0] || '').trim();
      const usuario = String(args[1] || '').trim();
      const payload = (args[2] || {}) as any;
      await requireAdmin(usuario);
      const meta = await fetchMeta(nombre);
      if (!meta) return { ok: false, error: 'Campaña no configurada' };
      const idGestion = String(payload.idGestion || '').trim();
      if (!idGestion) return { ok: false, error: 'Falta el ID de la gestión.' };

      const errorSuma = convocarValidarSumas(meta.campos || [], payload.campos || {});
      if (errorSuma) return { ok: false, error: errorSuma };

      const { data: existing } = await supabaseBriana
        .from('briana_convocatoria_gestiones')
        .select('*')
        .eq('campana_key', convocarKey(nombre))
        .eq('id_gestion', idGestion)
        .maybeSingle();
      if (!existing) return { ok: false, error: 'No se encontró la gestión.' };
      if (!convocarEstatusEsExitosa(existing.estatus_llamada)) {
        return { ok: false, error: 'Solo se pueden editar gestiones Exitosa.' };
      }

      const mergedCampos = { ...(existing.campos || {}), ...(payload.campos || {}) };
      const updateObj = {
        estado: Object.prototype.hasOwnProperty.call(payload, 'Estado') ? payload.Estado : existing.estado,
        municipio: Object.prototype.hasOwnProperty.call(payload, 'Municipio') ? payload.Municipio : existing.municipio,
        parroquia: Object.prototype.hasOwnProperty.call(payload, 'Parroquia') ? payload.Parroquia : existing.parroquia,
        entidad_comuna: Object.prototype.hasOwnProperty.call(payload, 'Entidad / Comuna')
          ? payload['Entidad / Comuna']
          : existing.entidad_comuna,
        responsable: Object.prototype.hasOwnProperty.call(payload, 'Responsable') ? payload.Responsable : existing.responsable,
        telefono: Object.prototype.hasOwnProperty.call(payload, 'Telefono') ? payload.Telefono : existing.telefono,
        fecha_convocatoria: Object.prototype.hasOwnProperty.call(payload, 'Fecha_Convocatoria')
          ? payload.Fecha_Convocatoria
          : existing.fecha_convocatoria,
        campos: mergedCampos,
        updated_at: new Date().toISOString(),
      };

      const { data: updated, error: upErr } = await supabaseBriana
        .from('briana_convocatoria_gestiones')
        .update(updateObj)
        .eq('id', existing.id)
        .select('*')
        .single();
      if (upErr) return { ok: false, error: upErr.message };

      const gestionObj = gestionRowToObj(updated);
      return {
        ok: true,
        idGestion,
        fila: existing.id,
        gestion: gestionObj,
        texto: convocarFicha(gestionObj, meta, false),
      };
    }

    case 'convocarObtenerAgenda': {
      const nombre = String(args[0] || '').trim();
      const usuario = String(args[1] || '').trim();
      const meta = await fetchMeta(nombre);
      if (!meta) return { ok: false, error: 'Campaña no configurada', items: [] };

      const ahora = new Date();
      const limite = new Date(ahora.getTime() + 60 * 60 * 1000);
      const permitidos = convocarEstadosDeOperador(meta, usuario).map(convocarNorm);
      const esAdmin = await isAdminOrAnalyst(usuario);
      const usuarioNorm = convocarNorm(usuario);
      const ultimas = convocarIndiceUltimasGestiones(await fetchGestiones(nombre));

      const items = Object.keys(ultimas)
        .map((k) => ultimas[k])
        .filter((g) => {
          if (!convocarEstatusEsPendiente(g['Estatus_Llamada'])) return false;
          if (convocarCierreDefinitivoDesdeCampos(g, meta)) return false;
          const f = String(g['Fecha_Reintento'] || '').trim();
          const h = String(g['Hora_Reintento'] || '').trim();
          if (!/^\d{4}-\d{2}-\d{2}$/.test(f) || !/^\d{1,2}:\d{2}$/.test(h)) return false;
          if (!esAdmin && convocarNorm(g['Operador']) !== usuarioNorm) return false;
          if (permitidos.length && !permitidos.includes(convocarNorm(g['Estado']))) return false;
          const hh = h.length === 5 ? h : '0' + h;
          const cita = new Date(`${f}T${hh}:00-04:00`);
          if (isNaN(cita.getTime())) return false;
          return cita <= limite;
        })
        .map((g) => {
          const f = String(g['Fecha_Reintento'] || '').trim();
          const h = String(g['Hora_Reintento'] || '').trim();
          const hh = h.length === 5 ? h : '0' + h;
          const cita = new Date(`${f}T${hh}:00-04:00`);
          return {
            id: g['ID_Gestion'] || '',
            idRegistro: g['ID_Registro_Directorio'] || '',
            responsable: g['Responsable'] || '',
            telefono: g['Telefono'] || '',
            estado: g['Estado'] || '',
            municipio: g['Municipio'] || '',
            comuna: g['Entidad / Comuna'] || '',
            codigoCom: g['CODIGO_COM'] || '',
            fecha: f,
            hora: hh,
            operador: g['Operador'] || '',
            vencida: cita < ahora,
            clave: `${g['ID_Gestion'] || g['ID_Registro_Directorio'] || ''}|${f}|${hh}`,
          };
        })
        .sort((a, b) => (a.fecha + a.hora).localeCompare(b.fecha + b.hora));

      return { ok: true, items, total: items.length, ahora: getCaracasParts(ahora).full.slice(0, 16) };
    }

    case 'convocarObtenerFichaGestion': {
      const nombre = String(args[0] || '').trim();
      const idRegistro = String(args[1] || '').trim();
      const usuario = String(args[2] || '').trim();
      const meta = await fetchMeta(nombre);
      if (!meta) return { ok: false, error: 'Campaña no configurada' };

      const id = convocarIdNorm(idRegistro);
      const direct = await fetchDirectorio(nombre, meta);
      const fila = direct.rows.find((r) => convocarIdNorm(r._id) === id) || null;
      const gestion = convocarIndiceUltimasGestiones(await fetchGestiones(nombre))[id] || null;
      if (!fila && !gestion) return { ok: false, error: 'No se encontró el registro.' };

      const estadoRegistro = (gestion && gestion['Estado']) || (fila ? fila['Estado'] || fila['ESTADO'] || '' : '');
      const permitidos = convocarEstadosDeOperador(meta, usuario).map(convocarNorm);
      if (permitidos.length && estadoRegistro && !permitidos.includes(convocarNorm(estadoRegistro))) {
        return { ok: false, error: 'No tienes acceso a este registro.' };
      }

      const esAdmin = await isAdminOrAnalyst(usuario);
      const estatus = convocarEstatusCanonico(gestion && gestion['Estatus_Llamada']) || 'Pendiente';
      if (gestion && gestion['ID_Gestion']) {
        const operador = gestion['Operador'] || '';
        if (estatus === 'Pendiente' && !esAdmin && operador && convocarNorm(operador) !== convocarNorm(usuario)) {
          return { ok: false, error: 'Este reintento pertenece a otro operador.' };
        }
      }

      const registro = convocarRegistroParaFicha(fila, direct.headers);
      Object.keys(gestion || {}).forEach((k) => {
        registro[k] = gestion![k];
      });
      if (!registro['Estado']) registro['Estado'] = estadoRegistro;
      if (!registro['Fecha_Hora_Gestion']) registro['Fecha_Hora_Gestion'] = getCaracasParts().yyyyMMdd;
      if (!convocarFechaISO(registro['Fecha_Convocatoria'])) {
        registro['Fecha_Convocatoria'] = convocarFechaISO(meta.fechaConvocatoria);
      }

      const texto = convocarFicha(registro, meta, true);
      const telefono = registro['Telefono'] || registro['Telefono_VE'] || '';
      const numero = convocarNumeroWhatsApp(telefono);
      const urls = convocarUrlsWhatsApp(texto, numero);
      return {
        ok: true,
        texto,
        telefono,
        numeroWhatsApp: numero,
        urlsWhatsApp: urls,
        urlWhatsApp: urls.web,
        responsable: registro['Responsable'] || '',
        estatus,
        esPlantilla: !(gestion && gestion['ID_Gestion']) || estatus === 'Pendiente',
      };
    }

    case 'convocarObtenerFichasParaPersonal': {
      const nombre = String(args[0] || '').trim();
      const usuario = String(args[1] || '').trim();
      const filtros = (args[2] || {}) as any;
      await requireAdmin(usuario);
      const meta = await fetchMeta(nombre);
      if (!meta) return { ok: false, error: 'Campaña no configurada' };
      const numeroPersonal = convocarNumeroWhatsApp(meta.wsPersonal || '');
      if (!numeroPersonal) {
        return { ok: false, error: 'Configura el WhatsApp personal en Editar campaña → Modo Convocatoria.' };
      }

      const ultimasAll = convocarIndiceUltimasGestiones(await fetchGestiones(nombre));
      let lista = convocarFiltrarGestionesLista(
        Object.keys(ultimasAll).map((k) => ultimasAll[k]),
        meta,
        usuario,
        filtros,
        true
      );
      const estatusFiltro = convocarNorm(filtros.estatus || '');
      if (['pendiente', 'exitosa', 'fallida'].includes(convocarNormLimpia(estatusFiltro))) {
        lista = lista.filter((g) => convocarNorm(convocarEstatusCanonico(g['Estatus_Llamada'])) === estatusFiltro);
      } else {
        lista = lista.filter((g) => convocarEstatusEsExitosa(g['Estatus_Llamada']));
      }
      lista = convocarOrdenFichasCronologico(lista);

      const direct = await fetchDirectorio(nombre, meta);
      const porId: Record<string, any> = {};
      direct.rows.forEach((r) => {
        const id = convocarIdNorm(r._id);
        if (id) porId[id] = r;
      });

      const items = lista
        .map((g) => {
          const id = convocarIdNorm(g['ID_Registro_Directorio']);
          const plantilla = porId[id] ? convocarRegistroParaFicha(porId[id], direct.headers) : null;
          const registro = convocarReporteMezclar(g, plantilla);
          if (!convocarFechaISO(registro['Fecha_Convocatoria'])) {
            registro['Fecha_Convocatoria'] = convocarFechaISO(meta.fechaConvocatoria);
          }
          return {
            idGestion: g['ID_Gestion'] || '',
            idRegistro: id || '',
            responsable: registro['Responsable'] || '',
            estado: registro['Estado'] || '',
            municipio: registro['Municipio'] || '',
            fechaHora: String(g['Fecha_Hora_Gestion'] || ''),
            estatus: convocarEstatusCanonico(g['Estatus_Llamada']) || 'Pendiente',
            texto: convocarFicha(registro, meta, true),
          };
        })
        .filter((item) => !!item.texto);

      return { ok: true, numeroPersonal, total: items.length, items };
    }

    case 'convocarConsolidado': {
      const nombre = String(args[0] || '').trim();
      const usuario = String(args[1] || '').trim();
      const filtros = (args[2] || {}) as any;
      await requireAdmin(usuario);
      const meta = await fetchMeta(nombre);
      if (!meta) return { error: 'Campaña no configurada' };

      const ultimasAll = convocarIndiceUltimasGestiones(await fetchGestiones(nombre));
      const filtradas = convocarFiltrarGestionesLista(
        Object.keys(ultimasAll).map((k) => ultimasAll[k]),
        meta,
        usuario,
        filtros,
        true
      ).filter((g) => convocarEstatusEsExitosa(g['Estatus_Llamada']));

      const fichas = convocarOrdenFichasCronologico(filtradas).map((g) => ({
        idGestion: g['ID_Gestion'] || '',
        idRegistro: convocarIdNorm(g['ID_Registro_Directorio']),
        responsable: g['Responsable'] || '',
        estado: g['Estado'] || '',
        municipio: g['Municipio'] || '',
        fechaHora: String(g['Fecha_Hora_Gestion'] || ''),
        estatus: convocarEstatusCanonico(g['Estatus_Llamada']) || 'Exitosa',
        texto: convocarFicha(g, meta, false),
      }));

      const texto = fichas.map((f) => f.texto).filter(Boolean).join('\n\n────────────────────\n\n');
      return { ok: true, cantidad: fichas.length, texto, fichas, carpetaUrl: '' };
    }

    case 'convocarAuditoria': {
      const nombre = String(args[0] || '').trim();
      const usuario = String(args[1] || '').trim();
      await requireAdmin(usuario);
      const meta = await fetchMeta(nombre);
      if (!meta) return { error: 'Campaña no configurada' };
      const gestiones = await fetchGestiones(nombre);
      const ultimas = convocarIndiceUltimasGestiones(gestiones);
      const camposInfo = convocarCamposInfoCompletaMeta(meta);

      const porEstado: Record<string, any> = {};
      const porOperador: Record<string, any> = {};
      const iniciar = (obj: Record<string, any>, k: string) => {
        if (!obj[k]) {
          obj[k] = {
            total: 0,
            llamadas: 0,
            contactosEfectivos: 0,
            confirmadas: 0,
            conInformacionCompleta: 0,
            fallidas: 0,
            pendientes: 0,
            reintentos: 0,
          };
        }
      };

      Object.keys(ultimas).forEach((id) => {
        const g = ultimas[id];
        const e = g['Estado'] || 'Sin estado';
        const estatus = g['Estatus_Llamada'];
        iniciar(porEstado, e);
        porEstado[e].total++;
        if (convocarEstatusEsContactoEfectivo(estatus)) porEstado[e].contactosEfectivos++;
        if (convocarEstatusEsExitosa(estatus)) porEstado[e].confirmadas++;
        if (convocarGestionTieneInfoCompleta(g, camposInfo)) porEstado[e].conInformacionCompleta++;
        if (convocarEstatusEsFallida(estatus)) porEstado[e].fallidas++;
        if (convocarEstatusEsPendiente(estatus)) {
          porEstado[e].pendientes++;
          porEstado[e].reintentos++;
        }
      });

      gestiones.forEach((g) => {
        const id = convocarIdNorm(g['ID_Registro_Directorio']);
        const vigente = ultimas[id] || g;
        const e = vigente['Estado'] || 'Sin estado';
        const o = g['Operador'] || 'Sin operador';
        const estatus = g['Estatus_Llamada'];
        iniciar(porEstado, e);
        iniciar(porOperador, o);
        porEstado[e].llamadas++;
        porOperador[o].llamadas++;
        porOperador[o].total++;
        if (convocarEstatusEsContactoEfectivo(estatus)) porOperador[o].contactosEfectivos++;
        if (convocarEstatusEsExitosa(estatus)) porOperador[o].confirmadas++;
        if (convocarGestionTieneInfoCompleta(g, camposInfo)) porOperador[o].conInformacionCompleta++;
        if (convocarEstatusEsFallida(estatus)) porOperador[o].fallidas++;
        if (convocarEstatusEsPendiente(estatus)) {
          porOperador[o].pendientes++;
          porOperador[o].reintentos++;
        }
      });

      const aArray = (obj: Record<string, any>, ordenPorLlamadas: boolean) =>
        Object.keys(obj)
          .map((k) => {
            const fila = obj[k];
            return {
              nombre: k,
              total: fila.total,
              llamadas: fila.llamadas,
              intentos: fila.llamadas,
              contactosEfectivos: fila.contactosEfectivos,
              confirmadas: fila.confirmadas,
              conInformacionCompleta: fila.conInformacionCompleta,
              fallidas: fila.fallidas,
              pendientes: fila.pendientes,
              reintentos: fila.reintentos,
              efectividad: fila.total ? Math.round((fila.contactosEfectivos / fila.total) * 100) : 0,
            };
          })
          .sort((a, b) =>
            ordenPorLlamadas
              ? b.llamadas - a.llamadas || b.contactosEfectivos - a.contactosEfectivos
              : b.total - a.total || b.contactosEfectivos - a.contactosEfectivos
          );

      return { ok: true, porEstado: aArray(porEstado, false), porOperador: aArray(porOperador, true), carpetaUrl: '' };
    }

    case 'convocarObtenerReporteEstadistico': {
      const nombre = String(args[0] || '').trim();
      const usuario = String(args[1] || '').trim();
      const filtros = (args[2] || {}) as any;
      const opciones = (args[3] || {}) as any;
      await requireAdmin(usuario);
      const meta = await fetchMeta(nombre);
      if (!meta) return { ok: false, error: 'Campaña no configurada' };

      const baseTipo = opciones.base === 'todas' ? 'todas' : 'vigente';
      const [direct, gestiones] = await Promise.all([fetchDirectorio(nombre, meta), fetchGestiones(nombre)]);
      convocarEnriquecerGestionesEnMemoria(direct, gestiones);

      const resumen = convocarCalcularKPIs(meta, direct, gestiones, usuario, filtros, true, { base: baseTipo });
      const camposInfo = convocarCamposInfoCompletaMeta(meta);
      const base = convocarReporteBaseDatos(meta, direct, gestiones, usuario, filtros, { base: baseTipo }, true);
      const secciones = convocarReporteDimensiones(meta).map((dim) => convocarReporteAgrupar(base, dim, camposInfo));
      const validacion = convocarReporteValidar(resumen, secciones);

      return {
        ok: true,
        campana: nombre,
        generado: getCaracasParts().full,
        base: baseTipo,
        totalFilas: base.length,
        resumen,
        secciones,
        validacion,
        columnasDatos: convocarReporteColumnasDatos(meta, direct),
      };
    }

    case 'convocarDescargarReporteCSV': {
      const nombre = String(args[0] || '').trim();
      const usuario = String(args[1] || '').trim();
      const filtros = (args[2] || {}) as any;
      const opciones = (args[3] || {}) as any;
      const tipo = String(args[4] || 'estadisticas');
      await requireAdmin(usuario);
      const meta = await fetchMeta(nombre);
      if (!meta) return { ok: false, error: 'Campaña no configurada' };

      const baseTipo = opciones.base === 'todas' ? 'todas' : 'vigente';
      const paquete = await handleBrianaConvocatoriaAction('convocarObtenerReporteEstadistico', [nombre, usuario, filtros, { base: baseTipo }]);
      if (!paquete.ok) return paquete;

      const [direct, gestiones] = await Promise.all([fetchDirectorio(nombre, meta), fetchGestiones(nombre)]);
      convocarEnriquecerGestionesEnMemoria(direct, gestiones);

      let contenido = '';
      let sufijo = 'ESTADISTICAS';
      if (tipo === 'datos') {
        const base = convocarReporteBaseDatos(meta, direct, gestiones, usuario, filtros, { base: baseTipo }, true);
        const columnas = convocarReporteColumnasDatos(meta, direct);
        contenido = '\uFEFF' + convocarReporteCsvFila(columnas);
        base.forEach((f) => {
          const out: Record<string, any> = {};
          columnas.forEach((c) => {
            out[c] = f[c];
          });
          out['Estatus_Canonico'] = f._estatus || '';
          out['Intentos_Calculados'] = convocarNumeroEntero(f._intentos);
          out['Es_Ultima_Gestion'] = f._ultima ? 'SI' : 'NO';
          out['Origen_Fila'] = f._soloGestion ? 'Solo gestiones' : f._ultima ? 'Directorio + gestiones' : 'Solo directorio';
          contenido += convocarReporteCsvFila(columnas.map((c) => out[c]));
        });
        sufijo = 'DATOS';
      } else {
        const r = paquete.resumen;
        let csv = '\uFEFF';
        csv += convocarReporteCsvFila(['BRIANA · REPORTE ESTADÍSTICO DE CONVOCATORIA']);
        csv += convocarReporteCsvFila(['Campaña', meta.nombre || '']);
        csv += convocarReporteCsvFila(['Generado', paquete.generado]);
        csv += convocarReporteCsvFila(['Base', baseTipo === 'todas' ? 'Todas las gestiones' : 'Último estado por registro']);
        csv += convocarReporteCsvFila([]);
        csv += convocarReporteCsvFila(['RESUMEN GENERAL']);
        csv += convocarReporteCsvFila(['Indicador', 'Valor']);
        [
          ['Unidades analizadas', r.unidadesAnalizadas],
          ['Registros en universo filtrado', r.totalRegistros],
          ['Registros gestionados', r.gestionados],
          ['Sin gestionar', r.sinGestionar],
          ['Llamadas registradas', r.llamadasRealizadas],
          ['Llamadas por registro', r.llamadasPorRegistro],
          ['Contactos efectivos', r.contactosEfectivos],
          ['Exitosa', r.confirmadas],
          ['Pendiente', r.pendientes],
          ['Fallida', r.fallidas],
          ['Con información completa', r.conInformacionCompleta],
          ['Balance Exitosa-Fallida', r.balance],
          ['% efectividad', r.tasaEfectividad],
          ['% éxito', r.tasaExito],
          ['% fallida', r.tasaFallida],
          ['Meta', r.meta],
          ['% avance', r.avance],
          ['Suma campo configurable', r.sumaCampo],
          ['Validación interna', paquete.validacion.ok ? 'OK' : 'REVISAR'],
        ].forEach((fila) => {
          csv += convocarReporteCsvFila(fila);
        });
        (r.kpis || []).forEach((k: any) => {
          csv += convocarReporteCsvFila([`KPI: ${k.label}`, k.valor]);
          csv += convocarReporteCsvFila([`Meta: ${k.label}`, k.meta]);
          csv += convocarReporteCsvFila([`Avance: ${k.label}`, `${k.avance}%`]);
        });
        csv += convocarReporteCsvFila([]);
        (paquete.secciones || []).forEach((sec: any) => {
          csv += convocarReporteCsvFila([sec.titulo]);
          csv += convocarReporteCsvFila(sec.columnas);
          (sec.filas || []).forEach((f: any[]) => {
            csv += convocarReporteCsvFila(f);
          });
          csv += convocarReporteCsvFila([]);
        });
        contenido = csv;
      }

      const sello = getCaracasParts().stamp;
      return {
        ok: true,
        tipo: tipo === 'datos' ? 'datos' : 'estadisticas',
        nombreArchivo: `${convocarSanitizar(nombre)}_${sufijo}_${baseTipo}_${sello}.csv`,
        contenido,
      };
    }

    case 'convocarDescargarReporteExcel': {
      const nombre = String(args[0] || '').trim();
      const usuario = String(args[1] || '').trim();
      const filtros = (args[2] || {}) as any;
      const opciones = (args[3] || {}) as any;
      await requireAdmin(usuario);
      const meta = await fetchMeta(nombre);
      if (!meta) return { ok: false, error: 'Campaña no configurada' };

      const baseTipo = opciones.base === 'todas' ? 'todas' : 'vigente';
      const paquete = await handleBrianaConvocatoriaAction('convocarObtenerReporteEstadistico', [nombre, usuario, filtros, { base: baseTipo }]);
      if (!paquete.ok) return paquete;

      const [direct, gestiones] = await Promise.all([fetchDirectorio(nombre, meta), fetchGestiones(nombre)]);
      convocarEnriquecerGestionesEnMemoria(direct, gestiones);
      const camposInfo = convocarCamposInfoCompletaMeta(meta);
      const base = convocarReporteBaseDatos(meta, direct, gestiones, usuario, filtros, { base: baseTipo }, true);

      const r = paquete.resumen || {};
      const matrizPortada = [
        ['BRIANA · PARTE ESTADÍSTICO DE CONVOCATORIA'],
        ['Campaña', paquete.campana || ''],
        ['Generado', paquete.generado || ''],
        ['Base', baseTipo === 'todas' ? 'Todas las gestiones + sin gestionar' : 'Último estado por registro'],
        ['Unidades analizadas', r.unidadesAnalizadas || 0],
        ['Validación interna', paquete.validacion?.ok ? 'OK' : 'REVISAR'],
        [],
        ['SECCIÓN', 'CONTENIDO'],
        ['RESUMEN', 'Indicadores generales, tasas, meta y KPIs configurables.'],
        ['ESTADISTICAS', 'Desglose por Estado, Municipio, Operador, estatus y fechas.'],
        ['DATOS_CRUDOS', 'Una fila por llamada, con estatus canónico y banderas de auditoría.'],
        ['CONTROL', 'Cuadres automáticos y definiciones del parte.'],
        ['PARTE_ESTADISTICO', 'Narrativa ejecutiva lista para copiar en el informe.'],
        ['PARAMETROS', 'Filtros, base, meta, campos y KPIs usados en la generación.'],
        ['GLOSARIO', 'Mapa de columnas y reglas de conteo.'],
      ];

      const matrizResumen: any[][] = [
        ['BRIANA · PARTE ESTADÍSTICO DE CONVOCATORIA'],
        ['Campaña', paquete.campana || ''],
        ['Generado', paquete.generado || ''],
        ['Base', baseTipo === 'todas' ? 'Todas las gestiones' : 'Último estado por registro'],
        ['Filas analizadas', paquete.totalFilas || 0],
        [],
        ['Indicador', 'Valor', 'Meta', 'Avance %'],
        ['Unidades analizadas', r.unidadesAnalizadas || 0],
        ['Registros en universo filtrado', r.totalRegistros || 0, r.meta || 0, r.avance || 0],
        ['Registros gestionados', r.gestionados || 0],
        ['Sin gestionar', r.sinGestionar || 0],
        ['Llamadas registradas', r.llamadasRealizadas || 0],
        ['Llamadas por registro', r.llamadasPorRegistro || 0],
        ['Contactos efectivos', r.contactosEfectivos || 0],
        ['Exitosa', r.confirmadas || 0],
        ['Pendiente', r.pendientes || 0],
        ['Fallida', r.fallidas || 0],
        ['Con información completa', r.conInformacionCompleta || 0],
        ['Balance Exitosa-Fallida', r.balance || 0],
        ['% efectividad', r.tasaEfectividad || 0],
        ['% éxito', r.tasaExito || 0],
        ['% fallida', r.tasaFallida || 0],
        ['Suma campo configurable', r.sumaCampo || 0],
        [],
        ['VALIDACIÓN INTERNA', paquete.validacion?.ok ? 'OK' : 'REVISAR'],
      ];
      (paquete.validacion?.checks || []).forEach((c: any) => matrizResumen.push([c.nombre, c.esperado, c.obtenido, c.ok ? 'OK' : 'REVISAR']));
      (Array.isArray(r.kpis) ? r.kpis : []).forEach((k: any) => matrizResumen.push([`KPI: ${k.label}`, k.valor, k.meta, k.avance]));

      const matrizStats: any[][] = [
        ['SECCIÓN', 'Categoría', 'Registros', 'Llamadas', 'Contactos efectivos', 'Exitosa', 'Pendiente', 'Fallida', 'Sin gestionar', 'Con información completa', 'Balance', '% efectividad', '% éxito', '% fallida'],
      ];
      (paquete.secciones || []).forEach((sec: any) => {
        (sec.filas || []).forEach((f: any[], i: number) => {
          matrizStats.push([i === 0 ? sec.titulo : '', ...f]);
        });
        matrizStats.push([]);
      });

      const columnas = (paquete.columnasDatos || []).slice();
      if (!columnas.includes('Tiene_Info_Completa')) columnas.push('Tiene_Info_Completa');
      const matrizDatos: any[][] = [columnas];
      base.forEach((f) => {
        const est = f._estatus || '';
        matrizDatos.push(
          columnas.map((c: string) => {
            if (c === 'Tiene_Info_Completa') return convocarGestionTieneInfoCompleta({ ...f, Estatus_Llamada: est }, camposInfo) ? 'SI' : 'NO';
            if (c === 'Estatus_Canonico') return est;
            if (c === 'Intentos_Calculados') return f._intentos == null ? 1 : convocarNumeroEntero(f._intentos);
            if (c === 'Es_Ultima_Gestion') return f._ultima ? 'SI' : 'NO';
            if (c === 'Origen_Fila') return f._soloGestion ? 'Solo gestiones' : f._ultima ? 'Directorio + gestiones' : 'Solo directorio';
            return f[c] != null ? f[c] : '';
          })
        );
      });

      const matrizControl: any[][] = [
        ['VALIDACIÓN', 'ESPERADO', 'OBTENIDO', 'RESULTADO'],
        ['Unidades = Exitosa + Pendiente + Fallida + Sin gestionar', r.unidadesAnalizadas, (r.confirmadas || 0) + (r.pendientes || 0) + (r.fallidas || 0) + (r.sinGestionar || 0), paquete.validacion?.ok ? 'OK' : 'REVISAR'],
        ['Base utilizada', baseTipo, baseTipo, 'OK'],
        ['Filtros aplicados', JSON.stringify(filtros), JSON.stringify(filtros), 'INFO'],
      ];
      (paquete.validacion?.checks || []).forEach((c: any) => matrizControl.push([c.nombre, c.esperado, c.obtenido, c.ok ? 'OK' : 'REVISAR']));

      const baseTxt = baseTipo === 'todas' ? 'todas las gestiones' : 'último estado por registro';
      const matrizParte = [
        ['PARTE ESTADÍSTICO · TEXTO EJECUTIVO'],
        [
          'Narrativa',
          `Campaña ${paquete.campana || ''}. Generado: ${paquete.generado || ''}. Base: ${baseTxt}. Se analizaron ${r.unidadesAnalizadas || 0} unidades, correspondientes a ${r.llamadasRealizadas || 0} llamadas y ${r.sinGestionar || 0} registros sin gestionar. Contactos efectivos: ${r.contactosEfectivos || 0} (${r.tasaEfectividad || 0}%). Exitosa: ${r.confirmadas || 0}; Pendiente: ${r.pendientes || 0}; Fallida: ${r.fallidas || 0}. Con información completa: ${r.conInformacionCompleta || 0}. Balance Exitosa-Fallida: ${r.balance || 0}. Avance sobre meta: ${r.avance || 0}%. Control interno: ${paquete.validacion?.ok ? 'OK.' : 'REVISAR.'}`,
        ],
      ];

      const matrizParametros = [
        ['PARÁMETRO', 'VALOR'],
        ['Campaña', nombre],
        ['Generado', paquete.generado],
        ['Base', baseTipo],
        ['Meta general', r.meta || 0],
        ['Campo de suma', r.campoSuma || ''],
        ['Campos de información completa', (camposInfo || []).join(' | ')],
        ['KPIs configurados', JSON.stringify(r.kpis || [])],
        ['Filtros', JSON.stringify(filtros)],
      ];

      const matrizGlosario = [
        ['COLUMNA', 'CAMPO', 'REGLA'],
        ['ID_Gestion', 'ID_Gestion', 'Una fila = una llamada.'],
        ['ID_Registro_Directorio', 'ID_Registro_Directorio', 'Enlace con el directorio.'],
        ['Estatus_Canonico', 'Estatus_Canonico', 'Pendiente / Exitosa / Fallida / Sin gestionar.'],
        ['Intentos_Calculados', 'Intentos_Calculados', 'Llamadas reales de la fila; nunca se suma el campo acumulativo Intentos con filtros.'],
        ['Es_Ultima_Gestion', 'Es_Ultima_Gestion', 'SI identifica el estado vigente del registro.'],
        ['Tiene_Info_Completa', 'Tiene_Info_Completa', 'SI solo si es Exitosa y los campos reales configurados están llenos.'],
      ];

      const sello = getCaracasParts().stamp;
      return {
        ok: true,
        nombreArchivo: `${convocarSanitizar(nombre)}_PARTE_ESTADISTICO_${baseTipo}_${sello}.xlsx`,
        validacion: paquete.validacion,
        sheets: [
          { name: 'PORTADA', rows: matrizPortada },
          { name: 'RESUMEN', rows: matrizResumen },
          { name: 'ESTADISTICAS', rows: matrizStats },
          { name: 'DATOS_CRUDOS', rows: matrizDatos },
          { name: 'CONTROL', rows: matrizControl },
          { name: 'PARTE_ESTADISTICO', rows: matrizParte },
          { name: 'PARAMETROS', rows: matrizParametros },
          { name: 'GLOSARIO', rows: matrizGlosario },
        ],
      };
    }

    default:
      return null;
  }
}
