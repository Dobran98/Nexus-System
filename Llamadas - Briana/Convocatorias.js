// =============================================================================
// BRIANA · MODO CONVOCATORIA / GESTIÓN POR DIRECTORIO
// Archivo: Convocatorias.gs  (backend aislado, aditivo)
// Reutiliza: obtenerCampanas(), obtenerFormularios(), obtenerListaUsuarios(),
//            obtenerFuentesDatos(), obtenerDataCampaña()
// NO modifica ninguna función existente de Briana.
// =============================================================================

const CONV_CARPETA_RAIZ = 'Briana - Convocatorias';
const CONV_PROP_RAIZ = 'CONV_CARPETA_RAIZ_ID';
const CONV_PROP_META = 'CONV_META_';
const CONV_PROP_VERSION = 'CONV_DATOS_VER_';
const CONV_PROP_CACHE_PTR = 'CONV_CACHE_PTR_';
const CONV_PROP_RESERVA = 'CONV_RES_';
const CONV_CACHE_RESERVA = 'CONV_RES_MAPA_';
const CONV_CACHE_TTL = 21600;      // 6 horas; se invalida antes en cada escritura.
const CONV_CACHE_CHUNK = 50000;    // margen seguro bajo el límite por clave de CacheService.
const CONV_RESERVA_TTL = 8 * 60 * 1000; // 8 min; el modal renueva cada 60 s.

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
  'Fecha_Hora_Gestion'
];

// El estatus se deriva del campo del formulario "ESTADO DE LA LLAMADA".
// Exitosa = contacto efectivo / confirmada (cierra el registro).
// Fallida = intento sin resultado, reintentable; suma al contador Intentos.
// Pendiente = requiere reintento agendado (fecha + hora), también reintentable.
const CONV_ESTATUS = ['Pendiente', 'Exitosa', 'Fallida'];

// Emojis construidos por code point: no dependen de la codificación del archivo
// ni de la interpretación que haga Apps Script del source.
const CONV_EMOJI = {
  bandera: String.fromCodePoint(0x1F1FB, 0x1F1EA),
  fecha: String.fromCodePoint(0x1F4C5),
  hora: String.fromCodePoint(0x1F550),
  comuna: String.fromCodePoint(0x1F3D8) + String.fromCodePoint(0xFE0F),
  personas: String.fromCodePoint(0x1F465),
  numero: String.fromCodePoint(0x1F522),
  correo: String.fromCodePoint(0x1F4E7),
  telefono: String.fromCodePoint(0x1F4DE),
  documento: String.fromCodePoint(0x1FAAA),
  direccion: String.fromCodePoint(0x1F4CD),
  pin: String.fromCodePoint(0x1F4CC),
  nota: String.fromCodePoint(0x270F) + String.fromCodePoint(0xFE0F)
};

// La ficha "completa" deja huecos visibles para que el contacto los llene después.
const CONV_FICHA_VACIO = '____________';
const CONV_FICHA_INSTRUCCION = 'Completa los campos marcados con ' + CONV_FICHA_VACIO + ' y devuelve esta ficha.';

// -----------------------------------------------------------------------------
// Utilidades
// -----------------------------------------------------------------------------
function convocarNorm(valor) {
  return (valor == null ? '' : valor.toString()).trim().toLowerCase();
}

/** Busca un encabezado por patrón tolerante (ACEPTA 'ESTADO', 'Estado / Comuna', 'ESTATUS', etc.). */
function convocarIndiceColumna(headers, patron) {
  const normalized = (headers || []).map(convocarNorm);
  for (let i = 0; i < normalized.length; i++) {
    if (patron.test(normalized[i])) return i;
  }
  return -1;
}

function convocarKey(nombre) {
  return convocarNorm(nombre).replace(/[^\wáéíóúñ]+/g, '_');
}

function convocarProps() {
  return PropertiesService.getScriptProperties();
}

/* ---------------------------------------------------------------------------
   Caché de datos de convocatoria.
   Una sola versión por campaña. Toda escritura incrementa la versión, por lo
   que una lectura nunca ve datos viejos. CacheService es opcional: si falla,
   el sistema sigue leyendo de Drive/Sheets como antes.
   --------------------------------------------------------------------------- */
function convocarCache() {
  try { return CacheService.getScriptCache(); } catch (e) { return null; }
}

function convocarVersionDe(nombre) {
  return convocarProps().getProperty(CONV_PROP_VERSION + convocarKey(nombre)) || '1';
}

function convocarBorrarCache(key, version) {
  const cache = convocarCache();
  if (!cache || !version) return;
  const claves = [];
  ['dir', 'ges'].forEach(function (tipo) {
    const prefijo = 'CONV_D_' + key + '_' + tipo + '_' + version + '_';
    const n = parseInt(cache.get(prefijo + 'N') || '0', 10) || 0;
    claves.push(prefijo + 'N');
    for (let i = 0; i < n; i++) claves.push(prefijo + i);
  });
  try { cache.removeAll(claves); } catch (e) { /* cache opcional */ }
}

/** Se llama DESPUÉS de cualquier escritura que cambie directorio, gestiones o esquema. */
function convocarInvalidarDatos(nombre) {
  if (!nombre) return;
  const key = convocarKey(nombre);
  const props = convocarProps();
  const anterior = props.getProperty(CONV_PROP_CACHE_PTR + key);
  if (anterior) convocarBorrarCache(key, anterior);
  const siguiente = String(Date.now());
  props.setProperty(CONV_PROP_VERSION + key, siguiente);
  try { props.setProperty(CONV_PROP_CACHE_PTR + key, siguiente); } catch (e) { /* noop */ }
}

function convocarCacheObtener(nombre, tipo, version) {
  const cache = convocarCache();
  if (!cache || !version) return null;
  const prefijo = 'CONV_D_' + convocarKey(nombre) + '_' + tipo + '_' + version + '_';
  const n = parseInt(cache.get(prefijo + 'N') || '0', 10) || 0;
  if (!n) return null;
  const partes = [];
  for (let i = 0; i < n; i++) {
    const partial = cache.get(prefijo + i);
    if (partial == null) return null;
    partes.push(partial);
  }
  try { return JSON.parse(partes.join('')); } catch (e) { return null; }
}

function convocarCacheGuardar(nombre, tipo, version, valor) {
  const cache = convocarCache();
  if (!cache || !version) return;
  try {
    const json = JSON.stringify(valor);
    const prefijo = 'CONV_D_' + convocarKey(nombre) + '_' + tipo + '_' + version + '_';
    const total = Math.max(1, Math.ceil(json.length / CONV_CACHE_CHUNK));
    const puts = {};
    puts[prefijo + 'N'] = String(total);
    for (let i = 0; i < total; i++) {
      puts[prefijo + i] = json.slice(i * CONV_CACHE_CHUNK, (i + 1) * CONV_CACHE_CHUNK);
    }
    cache.putAll(puts, CONV_CACHE_TTL);
    convocarProps().setProperty(CONV_PROP_CACHE_PTR + convocarKey(nombre), version);
  } catch (e) { /* caché opcional: no rompe la lectura real */ }
}

/* ---------------------------------------------------------------------------
   Reserva por fila (anti solapamiento entre operadores que comparten estado).
   Persistencia ligera en ScriptProperties + espejo en CacheService.
   El lock global solo se toma al reservar/renovar/liberar, nunca al filtrar.
   --------------------------------------------------------------------------- */
function convocarReservaKey(nombre, idRegistro) {
  return CONV_PROP_RESERVA + convocarKey(nombre) + '_' + convocarIdNorm(idRegistro);
}

function convocarInvalidarReservas(nombre) {
  const cache = convocarCache();
  if (!cache) return;
  try { cache.remove(CONV_CACHE_RESERVA + convocarKey(nombre)); } catch (e) { /* opcional */ }
}

/** Mapa de reservas activas de una campaña: una lectura de caché, o props en miss. */
function convocarReservaMapa(nombre, force) {
  const keyCampana = convocarKey(nombre);
  const cache = convocarCache();
  const cacheKey = CONV_CACHE_RESERVA + keyCampana;
  if (!force && cache) {
    try {
      const raw = cache.get(cacheKey);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* se recalcula */ }
  }

  const props = convocarProps();
  const prefijo = CONV_PROP_RESERVA + keyCampana + '_';
  const ahora = Date.now();
  const mapa = {};
  const claves = props.getKeys().filter(function (k) { return k.indexOf(prefijo) === 0; });
  if (claves.length) {
    // Properties.getProperties() NO admite argumentos en Apps Script:
    // se lee clave por clave. Son solo las reservas activas de la campaña.
    claves.forEach(function (k) {
      try {
        const r = JSON.parse(props.getProperty(k) || 'null');
        if (r && r.id && Number(r.expira) > ahora) mapa[convocarIdNorm(r.id)] = r;
      } catch (e) { /* reserva inválida se ignora */ }
    });
  }
  if (cache) {
    try { cache.put(cacheKey, JSON.stringify(mapa), 30); } catch (e) { /* opcional */ }
  }
  return mapa;
}

function convocarLiberarReservaInterna(nombre, idRegistro, usuario) {
  const id = convocarIdNorm(idRegistro);
  if (!id) return false;
  const clave = convocarReservaKey(nombre, id);
  const props = convocarProps();
  const raw = props.getProperty(clave);
  if (!raw) return false;
  try {
    const r = JSON.parse(raw);
    if (usuario && convocarNorm(r.usuario) !== convocarNorm(usuario) &&
        !convocarEsAdmin(usuario)) return false;
  } catch (e) { /* se libera de todos modos */ }
  props.deleteProperty(clave);
  convocarInvalidarReservas(nombre);
  return true;
}

/** Toma posesión de una fila. Bloquea duplicados y gestiones definitivas. */
function convocarReservarFila(nombre, idRegistro, usuario) {
  try {
    return convocarConLock(function () {
      const meta = convocarObtenerMeta(nombre);
      if (!meta) return { ok: false, error: 'Campaña no configurada' };
      const id = convocarIdNorm(idRegistro);
      if (!id) return { ok: false, error: 'Registro inválido' };

      const ahora = Date.now();
      const mapa = convocarReservaMapa(nombre, true);
      const activa = mapa[id];
      if (activa && Number(activa.expira) > ahora &&
          convocarNorm(activa.usuario) !== convocarNorm(usuario)) {
        return {
          ok: false,
          error: 'Este registro ya está siendo gestionado por ' + (activa.usuario || 'otro operador') + '.',
          reservadoPor: activa.usuario || ''
        };
      }

      const gestion = convocarIndiceUltimasGestiones(convocarLeerGestiones(nombre))[id] || null;
      if (gestion && gestion['ID_Gestion']) {
        const estatus = convocarEstatusCanonico(gestion['Estatus_Llamada']);
        // Solo Exitosa cierra el registro. Fallida y Pendiente se pueden reintentar.
        if (estatus === 'Exitosa') {
          return {
            ok: false,
            error: 'Este registro ya fue gestionado como exitoso. No se debe volver a llamar.',
            yaGestionada: true
          };
        }
        // El reintento agendado sí pertenece a un operador; una llamada fallida
        // puede ser retomada por cualquier operador con acceso al Estado.
        if (estatus === 'Pendiente' &&
            convocarNorm(gestion['Operador'] || '') !== convocarNorm(usuario) &&
            !convocarEsAdmin(usuario)) {
          return {
            ok: false,
            error: 'Este reintento está asignado a ' + (gestion['Operador'] || 'otro operador') + '.',
            reservadoPor: gestion['Operador'] || ''
          };
        }
      }

      const permitidos = convocarEstadosDeOperador(meta, usuario).map(convocarNorm);
      if (permitidos.length && gestion && permitidos.indexOf(convocarNorm(gestion['Estado'])) === -1) {
        return { ok: false, error: 'No tienes acceso a este registro.' };
      }

      const expira = ahora + CONV_RESERVA_TTL;
      const reserva = {
        id: id,
        usuario: usuario || '',
        estado: gestion ? (gestion['Estado'] || '') : '',
        inicio: ahora,
        expira: expira,
        idGestion: gestion ? (gestion['ID_Gestion'] || '') : ''
      };
      convocarProps().setProperty(convocarReservaKey(nombre, id), JSON.stringify(reserva));
      convocarInvalidarReservas(nombre);
      return { ok: true, expira: expira, usuario: reserva.usuario };
    });
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

function convocarRenovarReserva(nombre, idRegistro, usuario) {
  try {
    return convocarConLock(function () {
      const id = convocarIdNorm(idRegistro);
      const clave = convocarReservaKey(nombre, id);
      const props = convocarProps();
      const raw = props.getProperty(clave);
      if (!raw) return { ok: false, error: 'Tu reserva venció. Vuelve a abrir el registro.' };
      let reserva;
      try { reserva = JSON.parse(raw); } catch (e) { return { ok: false, error: 'Reserva inválida.' }; }
      if (convocarNorm(reserva.usuario) !== convocarNorm(usuario)) {
        return { ok: false, error: 'La reserva pertenece a otro operador.' };
      }
      reserva.expira = Date.now() + CONV_RESERVA_TTL;
      props.setProperty(clave, JSON.stringify(reserva));
      convocarInvalidarReservas(nombre);
      return { ok: true, expira: reserva.expira };
    });
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

function convocarLiberarReserva(nombre, idRegistro, usuario) {
  try {
    return convocarConLock(function () {
      return { ok: convocarLiberarReservaInterna(nombre, idRegistro, usuario) };
    });
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

function convocarSanitizar(nombre) {
  return (nombre || '').toString().replace(/[\\/:*?"<>|]/g, '-').trim();
}

function convocarIdCorto() {
  return 'CONV-' + Date.now().toString(36).toUpperCase() + '-' +
    Math.random().toString(36).slice(2, 6).toUpperCase();
}

function convocarIdGestion() {
  return 'G-' + Date.now().toString(36).toUpperCase() + '-' +
    Math.random().toString(36).slice(2, 7).toUpperCase();
}

/** Ejecuta fn bajo LockService de script (30 s) y garantiza liberación. */
function convocarConLock(fn) {
  const lock = LockService.getScriptLock();
  // tryLock() devuelve boolean; waitLock() devuelve void y lanza excepción.
  if (!lock.tryLock(30000)) {
    throw new Error('Otro operador está escribiendo la convocatoria. Reintenta en segundos.');
  }
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

/** Serie de CSV compatible con Utilities.parseCsv. */
function convocarCsv(matriz) {
  return (matriz || []).map(fila =>
    fila.map(celda => {
      const v = (celda == null) ? '' : celda.toString();
      return '"' + v.replace(/"/g, '""') + '"';
    }).join(',')
  ).join('\n');
}

/** Normaliza la estructura guardada por el constructor de formularios de Briana. */
function convocarParseFormulario(camposRaw, seccionesRaw) {
  let parsed = camposRaw;
  if (typeof parsed === 'string') {
    try { parsed = JSON.parse(parsed || '[]'); } catch (e) { parsed = []; }
  }
  let campos = [];
  let secciones = [];
  if (Array.isArray(parsed)) {
    campos = parsed;
  } else if (parsed && typeof parsed === 'object') {
    campos = Array.isArray(parsed.campos) ? parsed.campos : [];
    secciones = Array.isArray(parsed.secciones) ? parsed.secciones : [];
  }
  if (!secciones.length && Array.isArray(seccionesRaw)) secciones = seccionesRaw;
  if (typeof seccionesRaw === 'string' && seccionesRaw) {
    try { secciones = JSON.parse(seccionesRaw); } catch (e) { /* noop */ }
  }
  return { campos: campos, secciones: secciones };
}

// -----------------------------------------------------------------------------
// Campos/secciones internas de Briana que SÍ se capturan y se guardan,
// pero NO se imprimen en la ficha WhatsApp ni en el consolidado:
//   - ESTADO DE LA LLAMADA / ESTADO DE LA LLAMADA ESPECÍFICO
//   - Sección DATOS DEL NUEVO RESPONSABLE (puede no existir)
// -----------------------------------------------------------------------------
function convocarNormLimpia(valor) {
  return convocarNorm(valor)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function convocarSeccionInterna(nombre) {
  const n = convocarNormLimpia(nombre);
  return /datos del nuevo responsable|nuevo responsable|responsable nuevo/.test(n);
}

function convocarIdsSeccionesInternas(secciones) {
  const ids = {};
  (secciones || []).forEach(function (s) {
    if (s && convocarSeccionInterna(s.nombre || s.label || '')) ids[s.id] = true;
  });
  return ids;
}

function convocarEsCampoInterno(campo, secciones) {
  if (!campo) return true;
  const idsInternas = convocarIdsSeccionesInternas(secciones);
  if (campo.seccion && idsInternas[campo.seccion]) return true;

  const etiqueta = convocarNormLimpia(campo.label || campo.nombre || '');
  if (!etiqueta) return true;
  if (convocarEsEtiquetaEstadoLlamada(etiqueta)) return true;
  return false;
}

/** Campos que se omiten SOLO del texto de ficha/consolidado. */
function convocarCamposParaFicha(campos, secciones) {
  return (campos || []).filter(function (c) {
    return !convocarEsCampoInterno(c, secciones);
  });
}

// -----------------------------------------------------------------------------
// ESTATUS DERIVADO DEL FORMULARIO
// El formulario siempre trae "ESTADO DE LA LLAMADA". Ese es el único origen.
// -----------------------------------------------------------------------------
function convocarEsEtiquetaEstadoLlamada(etiqueta) {
  // Tolerante a "ESTADO DE LA LLAMADA", "ESTATUS DE LLAMADA",
  // "ESTADO DE LA LLAMADA ESPECÍFICO", etc.
  // \s* (no \s+) tolera "ESTADO DELA LLAMADA" y variantes sin espacio.
  return /\b(estado|estatus)\b[^a-z0-9]*\b(?:de\s*)?(?:la\s*)?llamada\b/
    .test(convocarNormLimpia(etiqueta));
}

/**
 * SOLO el campo principal "ESTADO DE LA LLAMADA" (con *, ? o sin espacio),
 * NUNCA "ESTADO DE LA LLAMADA ESPECÍFICO" ni variantes con sufijo.
 * El ancla $ after "llamada" excluye cualquier palabra posterior.
 */
function convocarEsCampoEstadoLlamadaPrincipal(etiqueta) {
  return /^(estado|estatus)(?:\s+de)?\s*(?:la\s+)?llamada\s*[?:*]*$/
    .test(convocarNormLimpia(etiqueta));
}

function convocarValorEstadoLlamada(campos) {
  const datos = campos || {};
  let principal = '';
  let amplio = '';
  Object.keys(datos).forEach(function (k) {
    const valor = String(datos[k] == null ? '' : datos[k]).trim();
    if (!valor) return;
    // El campo PRINCIPAL manda. El "...ESPECÍFICO" solo es respaldo,
    // y el primero que aparezca gana para no sobrescribirlo.
    if (convocarEsCampoEstadoLlamadaPrincipal(k)) principal = valor;
    else if (convocarEsEtiquetaEstadoLlamada(k) && !amplio) amplio = valor;
  });
  return principal || amplio;
}

/** Opciones en cualquiera de los formatos usados por el constructor de Briana. */
function convocarExtraerOpcionesCampo(campo) {
  let raw = campo && campo.opciones;
  if (!raw || (Array.isArray(raw) && !raw.length)) {
    raw = (campo && (campo.opcionesMultiples || campo.opciones_multiples ||
      campo.valores || campo.items || campo.choices || campo.opcionesCascada)) || [];
  }
  // Briana guarda las opciones de campos con saltos/IVR en campo.saltos[].opcion.
  if ((!raw || (Array.isArray(raw) && !raw.length)) && campo && Array.isArray(campo.saltos)) {
    raw = campo.saltos.map(function (s) { return s && s.opcion; });
  }
  if (typeof raw === 'string') {
    return raw.split(/[\n;,|]+/).map(function (v) { return v.trim(); }).filter(Boolean);
  }
  if (!Array.isArray(raw)) return [];
  return raw.map(function (o) {
    if (o == null) return '';
    if (typeof o === 'string') return o.trim();
    return String(o.valor || o.value || o.label || o.nombre || o.etiqueta ||
      o.texto || o.opcion || o.opcionMultiple || '').trim();
  }).filter(Boolean);
}

function convocarCampoEstadoLlamadaDefinido(definicion) {
  return (definicion || []).some(function (c) {
    return convocarEsEtiquetaEstadoLlamada(convocarEtiquetaCampo(c));
  });
}

/**
 * Contacto efectivo = la persona contestó y dio información positiva.
 * No se limita a "Exitosa": reconoce opciones como
 * "Convocado por otra organización", "Ya convocado", "Aceptó", etc.
 * Las opciones negativas explícitas nunca se cuentan como efectivas.
 */
function convocarEsContactoEfectivo(valor) {
  const v = convocarNormLimpia(valor);
  if (!v) return false;
  const negacion = /\b(no|sin|nunca|jamas|ni|rechazad|rechazo)\b[^.!?]{0,40}\b(convocad|confirm|contest|contact|particip|asist|acept|interes|efectiv)/;
  if (negacion.test(v) || /fallid|fallo|equivocad|buzon|sin cobertura/.test(v)) return false;
  return /convocad|otra organizacion|contacto efectivo|efectiv|confirmad|confirmo|contest|contact|positiv|interesad|interes|aceptad|acepto|asistir|participar|exitos/.test(v);
}

/** Lista explícita configurada por el administrador para la campaña. */
function convocarTieneConfigEfectivos(meta) {
  return !!(meta && Array.isArray(meta.estadosEfectivos));
}

function convocarEsEfectivoConfigurado(valor, meta) {
  const v = convocarNormLimpia(valor);
  if (!v) return false;
  const lista = (meta && meta.estadosEfectivos) || [];
  return lista.some(function (e) { return convocarNormLimpia(e) === v; });
}

/**
 * Para el PANEL de configuración: una opción del formulario cuenta como
 * contacto efectivo si es positiva O si es Pendiente (la persona contestó,
 * solo quedó información por completar). NO cambia el estatus derivado:
 * Pendiente sigue siendo Pendiente y conserva su agenda/reintento.
 */
function convocarOpcionEsContactoEfectivo(valor) {
  return convocarEsContactoEfectivo(valor) || convocarEstatusEsPendiente(valor);
}

/** Texto que representa una negativa / no participación clara. */
function convocarEsTextoNoParticipacion(valor) {
  const v = convocarNormLimpia(valor);
  return /no\s+pueden?\s+participar|no\s+puede\s+participar|no\s+particip|no\s+pueden?\s+asistir|no\s+asist|no\s+acept|no\s+interes|rechazad|rechazo/.test(v);
}

function convocarEsEfectivoPara(valor, meta) {
  return convocarTieneConfigEfectivos(meta)
    ? convocarEsEfectivoConfigurado(valor, meta)
    : convocarEsContactoEfectivo(valor);
}

/** Opciones del campo PRINCIPAL "ESTADO DE LA LLAMADA" del formulario asignado. */
function convocarOpcionesEstadoLlamada(campos) {
  const ops = [];
  const lista = campos || [];
  // 1) Prioridad absoluta: campo principal, sin importar el orden del formulario.
  const principales = lista.filter(function (c) {
    return convocarEsCampoEstadoLlamadaPrincipal(convocarEtiquetaCampo(c));
  });
  // 2) Solo si no hay principal, se usan variantes amplias (compatibilidad).
  const usar = principales.length ? principales : lista.filter(function (c) {
    return convocarEsEtiquetaEstadoLlamada(convocarEtiquetaCampo(c));
  });
  usar.forEach(function (c) {
    convocarExtraerOpcionesCampo(c).forEach(function (v) {
      if (v && ops.indexOf(v) === -1) ops.push(v);
    });
  });
  return ops;
}

/**
 * Normaliza la lista de contactos efectivos:
 * - si el admin envió una lista explícita, se respeta;
 * - si no, se conservan los marcados antes y se agregan automáticamente
 *   las opciones positivas nuevas del formulario.
 */
function convocarNormalizarEstadosEfectivos(config, campos, anterior) {
  const opciones = convocarOpcionesEstadoLlamada(campos);
  const enviados = config && Array.isArray(config.estadosEfectivos)
    ? config.estadosEfectivos
    : null;
  const previos = (anterior && Array.isArray(anterior.estadosEfectivos))
    ? anterior.estadosEfectivos
    : [];
  const mismo = function (a, b) { return convocarNormLimpia(a) === convocarNormLimpia(b); };
  return opciones.filter(function (op) {
    const estaba = previos.some(function (e) { return mismo(e, op); });
    if (enviados) {
      const marcado = enviados.some(function (e) { return mismo(e, op); });
      // Si el admin desmarcó una opción ya conocida, se respeta. Las opciones
      // nuevas y positivas se siguen incorporando sin intervención manual.
      return marcado || (!estaba && convocarOpcionEsContactoEfectivo(op));
    }
    return estaba || convocarOpcionEsContactoEfectivo(op);
  });
}

function convocarEstatusLlamadaDesdeCampos(campos, definicion, meta) {
  const v = convocarNormLimpia(convocarValorEstadoLlamada(campos));
  const definido = convocarCampoEstadoLlamadaDefinido(definicion);
  if (!v) return definido ? 'Pendiente' : '';
  if (/pendiente|por confirmar|sin confirmar|reintentar/.test(v)) return 'Pendiente';
  if (convocarEsEfectivoPara(v, meta)) return 'Exitosa';
  if (convocarEsTextoNoParticipacion(v) ||
      /fallid|fallo|no contesta|equivocad|no participa|no convocad|sin convocatoria|no acept|no interes|rechazad|rechazo|buzon|sin cobertura/.test(v)) {
    return 'Fallida';
  }
  return definido ? 'Pendiente' : '';
}

// -----------------------------------------------------------------------------
// Política de reintento por opción (eje ORTOGONAL al estatus derivado).
// Permite que "Pendiente" NO se reintente y que "Fallida" SÍ se reintente,
// según la decisión del administrador por opción del formulario.
// -----------------------------------------------------------------------------
const CONV_REINTENTO_SI = 'si';
const CONV_REINTENTO_NO = 'no';

/** Clave estable, sin acentos ni puntuación, para el mapa de decisiones. */
function convocarClaveOpcion(valor) {
  return convocarNormLimpia(valor).replace(/[^a-z0-9]/g, '');
}

/** Opciones que cierran el registro: ya no se vuelve a llamar. */
function convocarOpcionEsDefinitiva(valor) {
  const v = convocarNormLimpia(valor);
  if (!v) return false;
  return /ya\s+no\s+es\s+responsable|no\s+es\s+(el\s+)?responsable|renunc|no\s+asignad|numero\s+(no\s+asignad|suspendid|equivocad|inactiv|no\s+existe)|suspendid|equivocad|alcalde|definitiv|cierr(e|ado)|bloquead|bloqueo|rechazad|rechazo|abandon|se\s+niega|niega|negativ|desinteres|no\s+(?:estar\s+)?interesad|no\s+interes/.test(v);
}

/** Opciones temporales: aunque el estatus sea Fallida, se reintentan. */
function convocarOpcionEsReintentable(valor) {
  const v = convocarNormLimpia(valor);
  if (!v) return false;
  return /no\s+contesta|sin\s+cobertura|buzon|comunicacion\s+deficiente|no\s+(se\s+)?encuentra\s+disponible|sin\s+respuesta|no\s+posee\s+informacion|pendiente|por\s+confirmar|reintentar/.test(v);
}

/**
 * Decisión efectiva para una opción. La configuración explícita del admin gana;
 * si no hay decisión, se usa la detección automática por texto.
 */
function convocarOpcionRequiereCierre(valor, meta) {
  const clave = convocarClaveOpcion(valor);
  if (!clave) return false;
  const mapa = (meta && meta.reintentoPorOpcion && typeof meta.reintentoPorOpcion === 'object')
    ? meta.reintentoPorOpcion : {};
  const decidido = mapa[clave];
  if (decidido === CONV_REINTENTO_NO) return true;
  if (decidido === CONV_REINTENTO_SI) return false;
  return convocarOpcionEsDefinitiva(valor);
}

/** Opciones de TODOS los campos de estado/estatus de llamada (principal y específico). */
function convocarOpcionesReintento(campos) {
  const ops = [];
  (campos || []).forEach(function (c) {
    if (!convocarEsEtiquetaEstadoLlamada(convocarEtiquetaCampo(c))) return;
    convocarExtraerOpcionesCampo(c).forEach(function (v) {
      if (v && ops.indexOf(v) === -1) ops.push(v);
    });
  });
  return ops;
}

/** Valores marcados en todos los campos de estado de llamada de una gestión. */
function convocarValoresEstadoLlamada(campos) {
  const datos = campos || {};
  const valores = [];
  Object.keys(datos).forEach(function (k) {
    if (!convocarEsEtiquetaEstadoLlamada(k)) return;
    const valor = String(datos[k] == null ? '' : datos[k]).trim();
    if (valor && valores.indexOf(valor) === -1) valores.push(valor);
  });
  return valores;
}

function convocarCierreDefinitivoDesdeCampos(campos, meta) {
  return convocarValoresEstadoLlamada(campos).some(function (v) {
    return convocarOpcionRequiereCierre(v, meta);
  });
}

/** Misma regla aplicada a una fila ya guardada en "Gestiones". */
function convocarCierreDefinitivoDesdeGestion(gestion, meta) {
  return convocarCierreDefinitivoDesdeCampos(gestion || {}, meta);
}

/** Normaliza el mapa enviado por el editor de campaña. */
function convocarNormalizarReintentoPorOpcion(config, campos, anterior) {
  const opciones = convocarOpcionesReintento(campos);
  const enviado = (config && config.reintentoPorOpcion &&
    typeof config.reintentoPorOpcion === 'object') ? config.reintentoPorOpcion : null;
  const previo = (anterior && anterior.reintentoPorOpcion &&
    typeof anterior.reintentoPorOpcion === 'object') ? anterior.reintentoPorOpcion : {};
  const resultado = {};
  opciones.forEach(function (op) {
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

/** Fecha ISO segura; acepta Date de Sheets y texto YYYY-MM-DD. */
function convocarFechaISO(valor) {
  if (valor instanceof Date && !isNaN(valor.getTime())) {
    return Utilities.formatDate(valor, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  const s = String(valor == null ? '' : valor).trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}

function convocarAutoAgendar() {
  const zona = Session.getScriptTimeZone();
  const ahora = new Date();
  const cita = new Date(ahora.getTime() + (30 * 60 * 1000));
  const hoy = Utilities.formatDate(ahora, zona, 'yyyy-MM-dd');
  const fechaCita = Utilities.formatDate(cita, zona, 'yyyy-MM-dd');
  if (fechaCita !== hoy) return { fecha: hoy, hora: '23:59' };
  return { fecha: fechaCita, hora: Utilities.formatDate(cita, zona, 'HH:mm') };
}

function convocarValidarReintento(estatus, fecha, hora) {
  // Acepta el estatus ('Pendiente') o directamente el flag calculado por el
  // servidor (true = requiere agenda). Así un Pendiente declarado definitivo
  // por el administrador NO exige fecha/hora.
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

function convocarEstatusEsExitosa(estatus) {
  return convocarEsContactoEfectivo(estatus);
}

function convocarEstatusEsFallida(estatus) {
  return convocarEsTextoNoParticipacion(estatus) ||
    /fallid|fallo|no contesta|equivocad|no participa|no convocad|sin convocatoria|no acept|no interes|rechazad|rechazo|buzon|sin cobertura/.test(convocarNormLimpia(estatus));
}

function convocarEstatusEsPendiente(estatus) {
  return /pendiente|por confirmar|reintentar/.test(convocarNormLimpia(estatus));
}

/**
 * Contacto efectivo = la persona contestó y entregó información útil.
 * Incluye Exitosa (información completa) y Pendiente (información incompleta
 * pero con respuesta). No incluye Fallida.
 * Pendiente NO se convierte a Exitosa: conserva agenda y reintento.
 */
function convocarEstatusEsContactoEfectivo(estatus) {
  return convocarEstatusEsExitosa(estatus) || convocarEstatusEsPendiente(estatus);
}

/** Convierte valores heredados a los tres estatus vigentes. */
function convocarEstatusCanonico(estatus) {
  if (convocarEstatusEsExitosa(estatus)) return 'Exitosa';
  if (convocarEstatusEsFallida(estatus)) return 'Fallida';
  if (convocarEstatusEsPendiente(estatus)) return 'Pendiente';
  return convocarNormLimpia(estatus) ? 'Pendiente' : '';
}

/** ID tolerante a espacios, ceros a la izquierda y formatos numéricos. */
function convocarIdNorm(valor) {
  let s = convocarNorm(valor).trim();
  if (/^\d+\.0+$/.test(s)) s = s.replace(/\.0+$/, '');
  return s
    .replace(/[^0-9a-z]/g, '')
    .replace(/^0+(?=\d)/, '');
}

/** Encabezados base + una columna por pregunta útil del formulario asignado. */
function convocarConstruirHeaders(campos) {
  const usados = {};
  CONV_BASE_HEADERS.forEach(h => { usados[convocarNorm(h)] = true; });
  const dinamicos = [];

  const agregar = function (valor) {
    let nombre = (valor == null ? '' : valor.toString()).trim();
    if (!nombre) return;
    let clave = convocarNorm(nombre);
    if (usados[clave]) {
      let sufijo = 2;
      while (usados[clave + '_' + sufijo]) sufijo++;
      nombre = nombre + ' (' + sufijo + ')';
      clave = convocarNorm(nombre);
    }
    usados[clave] = true;
    dinamicos.push(nombre);
  };

  (campos || []).forEach(c => {
    if (!c || !c.label) return;
    if (c.tipo === 'guion') return; // los guiones no se capturan como dato
    agregar(c.label);
    if (c.tipo === 'suma_validada') {
      (c.items || []).forEach(agregar); // Total + cada ítem
    }
  });
  return CONV_BASE_HEADERS.concat(dinamicos);
}

function convocarCarpetaRaiz() {
  const props = convocarProps();
  const guardado = props.getProperty(CONV_PROP_RAIZ);
  if (guardado) {
    try { return DriveApp.getFolderById(guardado); } catch (e) { /* se recrea */ }
  }
  const iter = DriveApp.getFoldersByName(CONV_CARPETA_RAIZ);
  const carpeta = iter.hasNext() ? iter.next() : DriveApp.createFolder(CONV_CARPETA_RAIZ);
  props.setProperty(CONV_PROP_RAIZ, carpeta.getId());
  return carpeta;
}

function convocarObtenerMeta(nombre) {
  if (!nombre) return null;
  const raw = convocarProps().getProperty(CONV_PROP_META + convocarKey(nombre));
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
}

function convocarGuardarMeta(meta) {
  convocarProps().setProperty(
    CONV_PROP_META + convocarKey(meta.nombre),
    JSON.stringify(meta)
  );
  return meta;
}

function convocarCampanaPorNombre(nombre) {
  const campanas = obtenerCampanas();
  return campanas.find(c => convocarNorm(c.nombre) === convocarNorm(nombre)) || null;
}

/** Rol del usuario según la hoja nativa Usuarios de Briana (corto y cacheado). */
function convocarRolDe(usuario) {
  if (!usuario) return '';
  const cache = convocarCache();
  const clave = 'CONV_ROL_' + convocarKey(usuario);
  if (cache) {
    const previo = cache.get(clave);
    if (previo !== null) return previo === '-' ? '' : previo;
  }
  const hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Usuarios');
  if (!hoja) return '';
  const datos = hoja.getDataRange().getValues();
  const buscado = convocarNorm(usuario);
  let rol = '';
  for (let i = 1; i < datos.length; i++) {
    if (convocarNorm(datos[i][0]) === buscado) { rol = convocarNorm(datos[i][2]); break; }
  }
  if (cache) {
    try { cache.put(clave, rol || '-', 300); } catch (e) { /* noop */ }
  }
  return rol === '-' ? '' : rol;
}

function convocarEsAdmin(usuario) {
  const rol = convocarRolDe(usuario);
  return rol === 'admin' || rol === 'analista';
}

/** Barrera server-side para acciones administrativas de convocatoria. */
function convocarExigirAdmin(usuario) {
  if (!convocarEsAdmin(usuario)) {
    throw new Error('Acceso no autorizado: esta acción es solo para admin/analista.');
  }
  return true;
}

// -----------------------------------------------------------------------------
// Configuración de campaña (se llama al guardar campaña en Briana)
// -----------------------------------------------------------------------------
function convocarConfigurarCampana(config) {
  config = config || {};
  convocarExigirAdmin(config.usuario);
  const nombre = (config.nombre || '').toString().trim();
  const modalidad = config.modalidad || 'Tradicional';

  if (!nombre) return { ok: false, error: 'Nombre de campaña requerido' };

  // Si vuelve a modo tradicional, desactivamos la vista convocatoria sin tocar nada más.
  if (modalidad !== 'Convocatoria') {
    convocarProps().deleteProperty(CONV_PROP_META + convocarKey(nombre));
    return { ok: true, skip: true };
  }

  return convocarConLock(function () {
    const campana = convocarCampanaPorNombre(nombre) || {};
    const formNombre = config.formNombre || campana.formularioId || '';
    if (!formNombre) {
      return { ok: false, error: 'El modo Convocatoria requiere un formulario de Briana asignado.' };
    }

    const forms = obtenerFormularios();
    const form = forms.find(f => convocarNorm(f.nombre) === convocarNorm(formNombre));
    if (!form) return { ok: false, error: 'No existe el formulario: ' + formNombre };

    const parsed = convocarParseFormulario(form.campos);
    const campos = parsed.campos;
    if (!campos.length) {
      return { ok: false, error: 'El formulario asignado no tiene campos configurados.' };
    }

    const anterior = convocarObtenerMeta(nombre) || {};
    const fecha = (campana.fechaInicio || config.fecha || Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd')).toString().slice(0, 10);
    // Fecha general de la convocatoria: la fija el admin y el operador puede
    // ajustarla por gestión. No se confunde con la fecha de carpeta/inicio.
    const fechaConvocatoria = convocarFechaISO(config.fechaConvocatoria) ||
      convocarFechaISO(campana.fechaConvocatoria) ||
      convocarFechaISO(config.fecha) || fecha;
    const id = anterior.id || convocarIdCorto();
    const nombreCarpeta = id + ' - ' + convocarSanitizar(nombre) + ' - ' + fecha;
    const raiz = convocarCarpetaRaiz();

    let carpeta = null;
    const iter = raiz.getFoldersByName(nombreCarpeta);
    if (iter.hasNext()) carpeta = iter.next();
    else carpeta = raiz.createFolder(nombreCarpeta);

    let sheet = null;
    const archivos = carpeta.getFilesByName('Gestiones');
    if (archivos.hasNext()) {
      sheet = SpreadsheetApp.openById(archivos.next().getId());
    } else {
      sheet = SpreadsheetApp.create('Gestiones');
      sheet.getSheets()[0].setName('Gestiones');
      DriveApp.getFileById(sheet.getId()).moveTo(carpeta);
    }

    const hoja = sheet.getSheets()[0];
    const headers = convocarConstruirHeaders(campos);
    const actuales = hoja.getLastColumn() > 0
      ? hoja.getRange(1, 1, 1, hoja.getLastColumn()).getDisplayValues()[0]
      : [];

    if (!actuales.length || actuales.length !== headers.length ||
        actuales.some((h, i) => h !== headers[i])) {
      // Esquema inmutable: si cambia el formulario se preservan las columnas viejas
      // y se agregan las nuevas al final para no desalinear datos históricos.
      const combinados = (!actuales.length || (actuales.length === 1 && actuales[0] === ''))
        ? []
        : actuales.slice();
      headers.forEach(h => { if (combinados.indexOf(h) === -1) combinados.push(h); });
      hoja.getRange(1, 1, 1, combinados.length).setValues([combinados]);
      hoja.getRange(1, 1, 1, combinados.length)
        .setFontWeight('bold')
        .setBackground('#e2e8f0');
      hoja.setFrozenRows(1);
    }

    const estados = (config.estados && config.estados.length)
      ? config.estados
      : (anterior.estados || []);

    const estadosEfectivos = convocarNormalizarEstadosEfectivos(config, campos, anterior);
    const reintentoPorOpcion = convocarNormalizarReintentoPorOpcion(config, campos, anterior);
    const camposInfoCompleta = convocarNormalizarCamposInfoCompleta(
      config, campos, parsed.secciones, anterior
    );

    const kpis = convocarNormalizarKPIs(
      config.kpis,
      campos,
      parsed.secciones,
      anterior.kpis,
      config.campoSuma || anterior.campoSuma,
      convocarNumero(config.meta || campana.meta)
    );
    const kpiSuma = kpis.find(function (k) { return k.tipo === 'suma'; });
    const campoSumaFinal = kpiSuma
      ? kpiSuma.campo
      : (config.campoSuma || anterior.campoSuma || convocarCampoSumaPorDefecto(campos));
    const metaFinal = kpis.length && convocarNumero(kpis[0].meta) > 0
      ? convocarNumero(kpis[0].meta)
      : convocarNumero(config.meta || campana.meta);
    // Número personal al que se abren las fichas para reenvío manual.
    const wsPersonal = convocarNumeroWhatsApp(config.wsPersonal || anterior.wsPersonal || '');

    const meta = {
      id: id,
      nombre: nombre,
      fecha: fecha,
      fechaConvocatoria: fechaConvocatoria,
      modalidad: 'Convocatoria',
      formNombre: formNombre,
      carpetaId: carpeta.getId(),
      carpetaUrl: carpeta.getUrl(),
      sheetId: sheet.getId(),
      headers: headers,
      campos: campos,
      secciones: parsed.secciones,
      estados: estados,
      estadosPorOperador: config.estadosPorOperador || anterior.estadosPorOperador || {},
      estadosEfectivos: estadosEfectivos,
      reintentoPorOpcion: reintentoPorOpcion,
      camposInfoCompleta: camposInfoCompleta,
      kpis: kpis,
      campoSuma: campoSumaFinal,
      meta: metaFinal,
      wsPersonal: wsPersonal,
      dialogo: config.dialogo || campana.dialogo || '',
      creada: anterior.creada || new Date().toISOString()
    };

    convocarGuardarMeta(meta);
    convocarSincronizarCamposDirectorio(nombre);
    convocarInvalidarDatos(nombre);
    return { ok: true, meta: meta };
  });
}

function convocarCampoSumaPorDefecto(campos) {
  const candidato = (campos || []).find(c =>
    c.tipo === 'numerico' || c.tipo === 'porcentaje' || c.tipo === 'suma_validada' ||
    c.sumable === true ||
    /cantidad|personas|movilizar|beneficiarios|total/i.test(c.label || '')
  );
  return candidato ? candidato.label : '';
}

/** Campos del formulario elegibles como KPI (todos los campos capturables). */
function convocarCamposKPI(campos, secciones) {
  return (campos || []).filter(function (c) {
    return c && c.label && c.tipo !== 'guion';
  });
}

/** Normaliza la configuración de KPIs y la hereda de campañas ya configuradas. */
function convocarNormalizarKPIs(configKpis, campos, secciones, anteriores, campoLegacy, metaLegacy) {
  const elegibles = convocarCamposKPI(campos, secciones);
  const tipos = {};
  elegibles.forEach(function (c) {
    tipos[convocarNormLimpia(c.label)] = c.tipo || '';
  });

  let fuente = [];
  if (Array.isArray(configKpis) && configKpis.length) fuente = configKpis;
  else if (Array.isArray(anteriores) && anteriores.length) fuente = anteriores;
  else if (campoLegacy) fuente = [{ campo: campoLegacy, tipo: 'suma', meta: metaLegacy }];

  const vistos = {};
  const salida = [];
  fuente.forEach(function (k) {
    if (!k) return;
    const campo = (k.campo || k.label || '').toString().trim();
    if (!campo) return;
    const clave = convocarNormLimpia(campo);
    if (!tipos.hasOwnProperty(clave) || vistos[clave]) return;

    let tipo = k.tipo;
    if (tipo !== 'suma' && tipo !== 'conteo') {
      tipo = /numerico|porcentaje|suma_validada/.test(tipos[clave]) ? 'suma' : 'conteo';
    }
    salida.push({
      campo: campo,
      tipo: tipo,
      meta: Math.max(0, convocarNumero(k.meta))
    });
    vistos[clave] = true;
  });
  return salida;
}

/** Permite al admin recalcular el esquema si editó el formulario. */
function convocarSincronizarEsquema(nombre, usuario) {
  convocarExigirAdmin(usuario);
  const meta = convocarObtenerMeta(nombre);
  if (!meta) return { ok: false, error: 'Campaña no configurada en modo Convocatoria' };
  return convocarConfigurarCampana({
    nombre: meta.nombre,
    modalidad: 'Convocatoria',
    formNombre: meta.formNombre,
    estados: meta.estados,
    estadosPorOperador: meta.estadosPorOperador,
    campoSuma: meta.campoSuma,
    kpis: meta.kpis,
    meta: meta.meta,
    dialogo: meta.dialogo,
    usuario: usuario
  });
}

// -----------------------------------------------------------------------------
// Contexto del operador
// -----------------------------------------------------------------------------
function convocarObtenerContexto(nombre, usuario) {
  try {
    const meta = convocarObtenerMeta(nombre);
    if (!meta) return { error: 'Esta campaña no está configurada en modo Convocatoria.' };

    const campana = convocarCampanaPorNombre(nombre) || {};
    const permitidos = convocarEstadosDeOperador(meta, usuario);

    return {
      campana: {
        nombre: nombre,
        dialogo: campana.dialogo || meta.dialogo || 'Sin diálogo asignado.',
        meta: campana.meta || meta.meta || 0,
        estatus: campana.estatus || 'Activa'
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
      carpetaUrl: meta.carpetaUrl || '',
      esAdmin: convocarEsAdmin(usuario)
    };
  } catch (e) {
    return { error: e.message };
  }
}

function convocarEstadosDeOperador(meta, usuario) {
  const todos = (meta.estados || []).slice();
  const asignados = (meta.estadosPorOperador || {})[usuario];
  if (!asignados || !asignados.length) return todos;
  if (asignados.indexOf('TODOS') !== -1) return todos;
  const set = asignados.map(convocarNorm);
  const resultado = todos.filter(e => set.indexOf(convocarNorm(e)) !== -1);
  return resultado.length ? resultado : todos;
}

/** Estados disponibles para distribuir operadores en el creador de campañas. */
function convocarObtenerEstadosDisponibles(nombre) {
  const vistos = {};
  const agregar = function (valor) {
    const v = (valor == null ? '' : valor.toString()).trim();
    if (!v || convocarNorm(v) === 'todos') return;
    const clave = convocarNorm(v);
    if (!vistos[clave]) vistos[clave] = v;
  };

  // 1) Fuentes territoriales nativas (pestaña "Estados" y similares).
  try {
    const fuentes = obtenerFuentesDatos() || {};
    Object.keys(fuentes).forEach(function (pestana) {
      if (!/estad|estatus/i.test(pestana)) return;
      (fuentes[pestana] || []).forEach(function (fila) {
        agregar(fila && fila[0]);
      });
    });
  } catch (e) { /* se completan con las demás fuentes */ }

  // 2) Campañas ya configuradas en modo Convocatoria.
  try {
    const props = convocarProps();
    props.getKeys().forEach(function (k) {
      if (k.indexOf(CONV_PROP_META) !== 0) return;
      try {
        const meta = JSON.parse(props.getProperty(k) || '{}');
        (meta.estados || []).forEach(agregar);
      } catch (e) { /* meta inválida se ignora */ }
    });
  } catch (e) { /* se completan con las demás fuentes */ }

  // 3) Directorio y gestiones de la campaña que se está editando.
  if (nombre) {
    try {
      const direct = convocarLeerDirectorio(nombre);
      const idx = convocarIndiceColumna(direct.headers, /estad|estatus/);
      if (idx !== -1) {
        const col = direct.headers[idx];
        (direct.rows || []).forEach(function (r) { agregar(r[col]); });
      }
    } catch (e) { /* campaña aún sin directorio */ }
    try {
      convocarLeerGestiones(nombre).forEach(function (g) { agregar(g['Estado']); });
    } catch (e) { /* campaña aún sin gestiones */ }
    try {
      const nativo = obtenerDataCampaña(nombre, 0);
      if (Array.isArray(nativo) && nativo.length > 1) {
        const hdr = nativo[0].map(convocarNorm);
        const i = hdr.findIndex(function (h) { return /estad|estatus/.test(h); });
        if (i !== -1) nativo.slice(1).forEach(function (fila) { agregar(fila[i]); });
      }
    } catch (e) { /* base nativa opcional */ }
  }

  return {
    estados: Object.keys(vistos)
      .map(function (k) { return vistos[k]; })
      .sort(function (a, b) { return convocarNorm(a).localeCompare(convocarNorm(b)); })
  };
}

/** Campañas activas configuradas en modo Convocatoria (para el selector). */
function convocarListarCampanas() {
  return obtenerCampanas()
    .filter(c => c.estatus === 'Activa')
    .map(c => {
      const meta = convocarObtenerMeta(c.nombre);
      if (!meta) return null;
      return {
        nombre: c.nombre,
        formulario: meta.formNombre,
        meta: meta.meta || 0,
        carpetaUrl: meta.carpetaUrl,
        registro: meta.id,
        estados: meta.estados || []
      };
    })
    .filter(Boolean);
}

function convocarObtenerFormularios() {
  return obtenerFormularios().map(f => {
    const parsed = convocarParseFormulario(f.campos);
    return { nombre: f.nombre, fila: f.fila, campos: parsed.campos, secciones: parsed.secciones };
  });
}

function convocarObtenerUsuariosLibres(fila) {
  // Delega en la validación nativa de Briana (usuarios no asignados a campañas activas).
  return obtenerListaUsuarios(fila || null);
}

function convocarObtenerFuentes() {
  return obtenerFuentesDatos();
}

// -----------------------------------------------------------------------------
// Directorio
// -----------------------------------------------------------------------------
function convocarGuardarDirectorio(nombre, matriz, usuario) {
  convocarExigirAdmin(usuario);
  if (!Array.isArray(matriz) || matriz.length < 2) {
    return { ok: false, error: 'El directorio debe tener encabezado y al menos un registro.' };
  }
  return convocarConLock(function () {
    const meta = convocarObtenerMeta(nombre);
    if (!meta) return { ok: false, error: 'Campaña no configurada' };
    const carpeta = DriveApp.getFolderById(meta.carpetaId);
    const nombreArchivo = 'DIRECTORIO_' + meta.id + '.csv';
    const viejos = carpeta.getFilesByName(nombreArchivo);
    while (viejos.hasNext()) viejos.next().setTrashed(true);
    carpeta.createFile(nombreArchivo, convocarCsv(matriz), MimeType.CSV);

    // Descubre estados automáticamente desde la columna "Estado" del directorio.
    const idxEstado = convocarIndiceColumna(matriz[0], /estad|estatus/);
    const estados = [];
    if (idxEstado !== -1) {
      for (let i = 1; i < matriz.length; i++) {
        const v = (matriz[i][idxEstado] || '').toString().trim();
        if (v && estados.indexOf(v) === -1) estados.push(v);
      }
    }
    meta.estados = estados.length ? estados : (meta.estados || []);
    convocarGuardarMeta(meta);
    convocarInvalidarDatos(nombre);

    return { ok: true, registros: matriz.length - 1, estados: meta.estados };
  });
}

function convocarLeerGestiones(nombre) {
  const meta = convocarObtenerMeta(nombre);
  if (!meta) return [];
  const version = convocarVersionDe(nombre);
  const cacheado = convocarCacheObtener(nombre, 'ges', version);
  if (cacheado) return cacheado;

  const hoja = SpreadsheetApp.openById(meta.sheetId).getSheets()[0];
  if (hoja.getLastRow() < 2) return [];
  const headers = hoja.getRange(1, 1, 1, hoja.getLastColumn()).getDisplayValues()[0];
  const datos = hoja.getRange(2, 1, hoja.getLastRow() - 1, headers.length).getDisplayValues();
  const resultado = datos.map(fila => {
    const obj = {};
    headers.forEach((h, i) => { obj[h] = fila[i] || ''; });
    return obj;
  });
  convocarCacheGuardar(nombre, 'ges', version, resultado);
  return resultado;
}

function convocarLeerDirectorio(nombre) {
  const meta = convocarObtenerMeta(nombre);
  if (!meta) return { headers: [], rows: [] };
  const version = convocarVersionDe(nombre);
  const cacheado = convocarCacheObtener(nombre, 'dir', version);
  if (cacheado) return cacheado;

  const carpeta = DriveApp.getFolderById(meta.carpetaId);
  const archivos = carpeta.getFilesByName('DIRECTORIO_' + meta.id + '.csv');
  let matriz = null;
  if (archivos.hasNext()) {
    matriz = Utilities.parseCsv(archivos.next().getBlob().getDataAsString());
  } else {
    // Retrocompatibilidad: usa la base nativa de la campaña si existe.
    matriz = obtenerDataCampaña(nombre, 0);
  }
  if (!matriz || matriz.length < 2) return { headers: [], rows: [] };

  const headers = matriz[0].map(h => h.toString().trim());
  const rows = matriz.slice(1).map((fila, idx) => {
    const obj = {};
    headers.forEach((h, i) => { obj[h] = fila[i] || ''; });
    obj._idx = idx + 1;
    const idxId = headers.findIndex(h => /^(id|id_registro|id_registro_directorio)$/i.test(h));
    obj._id = idxId !== -1 ? (fila[idxId] || '').toString().trim() : String(idx + 1);
    return obj;
  });
  const resultado = { headers: headers, rows: rows };
  convocarCacheGuardar(nombre, 'dir', version, resultado);
  return resultado;
}

/** Devuelve el CODIGO_COM del directorio para el ID de registro indicado. */
function convocarValorCodigoCom(nombre, idRegistro, directPrevio) {
  const id = convocarIdNorm(idRegistro);
  if (!id) return '';
  const direct = directPrevio || convocarLeerDirectorio(nombre);
  const idx = convocarIndiceColumna(direct.headers, /codigo.*com|id.*comuna/);
  if (idx === -1) return '';
  const columna = direct.headers[idx];
  const fila = (direct.rows || []).find(function (r) {
    return convocarIdNorm(r._id) === id;
  });
  return fila ? (fila[columna] || '').toString().trim() : '';
}

/** Devuelve el NOMBRE de la entidad/comuna del directorio para el ID indicado. */
function convocarValorEntidadDirectorio(nombre, idRegistro, directPrevio) {
  const id = convocarIdNorm(idRegistro);
  if (!id) return '';
  const direct = directPrevio || convocarLeerDirectorio(nombre);
  const idx = convocarIndiceColumnaEntidad(direct.headers, direct.rows);
  if (idx === -1) return '';
  const columna = direct.headers[idx];
  const fila = (direct.rows || []).find(function (r) {
    return convocarIdNorm(r._id) === id;
  });
  return fila ? (fila[columna] || '').toString().trim() : '';
}

/** Detecta valores que parecen códigos (COM_010111004, 010111004, etc.). */
function convocarValorPareceCodigoCom(valor) {
  const v = convocarNorm(valor);
  if (!v) return false;
  return /^(com|comuna|cod)[_-]?\d/.test(v) ||
    /^\d{5,}$/.test(v) ||
    /^[a-z]{2,5}[_-]\d{4,}$/.test(v);
}

/** Elige la columna con el NOMBRE de la entidad/comuna, nunca la del código. */
function convocarIndiceColumnaEntidad(headers, rows) {
  const candidatos = [];
  (headers || []).forEach(function (h, i) {
    const n = convocarNorm(h);
    if (!/entidad|comuna|comunal/.test(n)) return;
    if (/parroqu/.test(n)) return;
    if (/codigo|code|\bid\b|(^|_)id([_]|$)/.test(n) &&
        !/nombre|descripcion|desc|detalle|razon|denominacion/.test(n)) return;
    candidatos.push(i);
  });
  if (!candidatos.length) return convocarIndiceColumna(headers || [], /entidad|comuna/);

  const muestra = (rows || []).slice(0, 25);
  const scored = candidatos.map(function (i) {
    const n = convocarNorm(headers[i]);
    let score = 0;
    if (/nombre|descripcion|desc|detalle|razon|denominacion/.test(n)) score += 20;
    if (/entidad/.test(n)) score += 5;
    if (/comuna|comunal/.test(n)) score += 3;
    const valores = muestra.map(function (r) { return r[headers[i]] || ''; })
      .filter(function (v) { return !!v; });
    if (valores.length) {
      const codigos = valores.filter(convocarValorPareceCodigoCom).length;
      if (codigos / valores.length > 0.5) score -= 40;
      else if (!codigos) score += 5;
    }
    return { i: i, score: score };
  });
  scored.sort(function (a, b) { return b.score - a.score || a.i - b.i; });
  return scored[0].i;
}

/** Sincroniza CODIGO_COM y el NOMBRE de la entidad usando datos ya cargados. */
function convocarSincronizarCamposDirectorio(nombre, directPrevio, gestionesPrevias, soloMemoria) {
  try {
    const meta = convocarObtenerMeta(nombre);
    if (!meta) return 0;
    const direct = directPrevio || convocarLeerDirectorio(nombre);
    const gestiones = gestionesPrevias || convocarLeerGestiones(nombre);
    if (!gestiones.length) return 0;

    let hoja = null;
    let headers = [];
    if (soloMemoria) {
      // La ruta de lectura del operador nunca abre ni escribe la hoja.
      headers = (meta.headers || []).slice();
    } else {
      hoja = SpreadsheetApp.openById(meta.sheetId).getSheets()[0];
      headers = convocarAsegurarHeaders(
        hoja,
        meta,
        hoja.getRange(1, 1, 1, hoja.getLastColumn()).getDisplayValues()[0]
      );
    }
    const idxCod = headers.indexOf('CODIGO_COM');
    const idxEnt = headers.indexOf('Entidad / Comuna');
    if (idxCod === -1 && idxEnt === -1) return 0;

    const idxDirCod = convocarIndiceColumna(direct.headers, /codigo.*com|id.*comuna/);
    const idxDirEnt = convocarIndiceColumnaEntidad(direct.headers, direct.rows);
    const colCod = idxDirCod !== -1 ? direct.headers[idxDirCod] : '';
    const colEnt = idxDirEnt !== -1 ? direct.headers[idxDirEnt] : '';
    if (!colCod && !colEnt) return 0;

    const mapa = {};
    (direct.rows || []).forEach(function (r) {
      mapa[convocarIdNorm(r._id)] = {
        codigo: colCod ? (r[colCod] || '').toString().trim() : '',
        entidad: colEnt ? (r[colEnt] || '').toString().trim() : ''
      };
    });

    const valoresCod = [];
    const valoresEnt = [];
    let cambiosCod = 0;
    let cambiosEnt = 0;

    gestiones.forEach(function (g) {
      const datos = mapa[convocarIdNorm(g['ID_Registro_Directorio'])] || {};

      if (idxCod !== -1 && colCod) {
        const actual = g['CODIGO_COM'] || '';
        const nuevo = actual || datos.codigo || '';
        if (nuevo) g['CODIGO_COM'] = nuevo;
        if (nuevo && nuevo !== actual) cambiosCod++;
        valoresCod.push([nuevo]);
      }

      if (idxEnt !== -1 && colEnt) {
        const actual = g['Entidad / Comuna'] || '';
        if (actual && !convocarValorPareceCodigoCom(actual)) {
          valoresEnt.push([actual]);
        } else {
          const nuevo = datos.entidad || '';
          if (nuevo) g['Entidad / Comuna'] = nuevo;
          if (nuevo && nuevo !== actual) cambiosEnt++;
          valoresEnt.push([nuevo || actual]);
        }
      }
    });

    if (!soloMemoria && hoja) {
      if (cambiosCod) hoja.getRange(2, idxCod + 1, valoresCod.length, 1).setValues(valoresCod);
      if (cambiosEnt) hoja.getRange(2, idxEnt + 1, valoresEnt.length, 1).setValues(valoresEnt);
      if (cambiosCod || cambiosEnt) SpreadsheetApp.flush();
    }
    return cambiosCod + cambiosEnt;
  } catch (e) {
    return 0;
  }
}

/** Sincroniza meta.estados con los valores reales del directorio (sin depender de la carga manual). */
function convocarSincronizarEstadosDesdeDirectorio(meta, direct, soloMemoria) {
  const idxEstado = convocarIndiceColumna(direct.headers, /estad|estatus/);
  const estados = [];
  if (idxEstado !== -1) {
    const nombreColumna = direct.headers[idxEstado];
    (direct.rows || []).forEach(function (r) {
      const v = (r[nombreColumna] || '').toString().trim();
      if (v && estados.indexOf(v) === -1) estados.push(v);
    });
  }
  estados.sort();

  const actuales = (meta.estados || []).slice();
  const cambio = actuales.length !== estados.length ||
    actuales.some(function (e, i) { return e !== estados[i]; });

  if (cambio) {
    meta.estados = estados;
    if (!soloMemoria) convocarGuardarMeta(meta);
  }
  return estados;
}

function convocarCargarDirectorio(nombre, usuario, filtros) {
  filtros = filtros || {};
  try {
    // Lectura sin LockService: los operadores no se bloquean entre sí.
    const meta = convocarObtenerMeta(nombre);
    if (!meta) return { error: 'Campaña no configurada', rows: [] };
    const direct = convocarLeerDirectorio(nombre);
    const gestiones = convocarLeerGestiones(nombre);
    const reservas = convocarReservaMapa(nombre);

    // Enriquecimiento en memoria: la consola NO escribe la hoja al filtrar.
    convocarSincronizarCamposDirectorio(nombre, direct, gestiones, true);
    const porId = convocarIndiceUltimasGestiones(gestiones);
    const intentosPorId = convocarMapaIntentos(gestiones);

    // Los estados ya vienen calculados al cargar el directorio. Solo se derivan
    // cuando una campaña antigua aún no los tiene guardados.
    if (!meta.estados || !meta.estados.length) {
      convocarSincronizarEstadosDesdeDirectorio(meta, direct, true);
    }

    const permitidos = convocarEstadosDeOperador(meta, usuario)
      .map(convocarNorm)
      .filter(function (e) { return !!e && e !== 'todos'; });
    const idxEstado = convocarIndiceColumna(direct.headers, /estad|estatus/);
    const idxMuni = convocarIndiceColumna(direct.headers, /municip/);
    // El nombre de la entidad/comuna se elige por encabezado Y por contenido:
    // nunca se usa una columna cuyos valores sean códigos (COM_010111004).
    const idxEntidadFinal = convocarIndiceColumnaEntidad(direct.headers, direct.rows);
    const idxCodigoCom = convocarIndiceColumna(direct.headers, /codigo.*com|id.*comuna/);
    const idxParroquia = convocarIndiceColumna(direct.headers, /parroqu/);
    const idxResp = convocarIndiceColumna(direct.headers, /responsable|contacto/);
    const idxTel = convocarIndiceColumna(direct.headers, /tel|celular|movil|phone/);

    const txt = convocarNorm(filtros.texto);
    const filtroEstado = convocarNorm(filtros.estado);
    const filtroMuni = convocarNorm(filtros.municipio);
    const filtroEstatus = convocarNorm(filtros.estatus);
    const soloCompletas = convocarFiltroCompletasActivo(filtros, usuario);
    const camposInfo = soloCompletas ? convocarCamposInfoCompletaMeta(meta) : [];

    const valorEstadoFila = r => idxEstado !== -1 ? (r[direct.headers[idxEstado]] || '') : '';
    const valorMuniFila = r => idxMuni !== -1 ? (r[direct.headers[idxMuni]] || '') : '';
    const estatusFila = r => (porId[convocarIdNorm(r._id)] || {})['Estatus_Llamada'] || 'Pendiente';
    const intentosFila = r => intentosPorId[convocarIdNorm(r._id)] || 0;

    const coincideTexto = r => {
      if (!txt) return true;
      const buscable = [
        idxResp !== -1 ? r[direct.headers[idxResp]] : '',
        idxEntidadFinal !== -1 ? r[direct.headers[idxEntidadFinal]] : '',
        idxCodigoCom !== -1 ? r[direct.headers[idxCodigoCom]] : '',
        idxParroquia !== -1 ? r[direct.headers[idxParroquia]] : '',
        idxTel !== -1 ? r[direct.headers[idxTel]] : ''
      ].join(' ').toLowerCase();
      return buscable.indexOf(txt) !== -1;
    };

    // Si no hay columna Estado o la celda está vacía, NO descartamos el registro.
    const permitidoPorOperador = r => {
      const e = convocarNorm(valorEstadoFila(r));
      return !permitidos.length || !e || permitidos.indexOf(e) !== -1;
    };

    const coincideFiltros = (r, opciones) => {
      const o = opciones || {};
      if (o.estado && convocarNorm(valorEstadoFila(r)) !== o.estado) return false;
      if (o.municipio && idxMuni !== -1 && convocarNorm(valorMuniFila(r)) !== o.municipio) return false;
      if (o.estatus && convocarNorm(convocarEstatusCanonico(estatusFila(r))) !== o.estatus) return false;
      if (o.texto && !coincideTexto(r)) return false;
      if (soloCompletas) {
        const gestion = porId[convocarIdNorm(r._id)] || {};
        if (!convocarGestionTieneInfoCompleta(gestion, camposInfo)) return false;
      }
      return true;
    };

    const base = direct.rows.filter(permitidoPorOperador);
    const todosFiltros = {
      estado: filtroEstado,
      municipio: filtroMuni,
      estatus: filtroEstatus,
      texto: txt
    };

    // Sólo se envían al cliente los campos que la consola realmente pinta.
    // El CSV completo se queda en servidor: menos bytes y respuesta más rápida.
    const rows = base.filter(r => coincideFiltros(r, todosFiltros)).map(r => {
      const gestion = porId[convocarIdNorm(r._id)] || {};
      const reserva = reservas[convocarIdNorm(r._id)] || null;
      return {
        _id: r._id,
        _idx: r._idx,
        _estatus: estatusFila(r),
        _cierreDefinitivo: convocarCierreDefinitivoDesdeGestion(gestion, meta),
        _fechaConvocatoria: convocarFechaISO(gestion['Fecha_Convocatoria']) ||
          convocarFechaISO(meta.fechaConvocatoria) || '',
        _reintentoFecha: gestion['Fecha_Reintento'] || '',
        _reintentoHora: gestion['Hora_Reintento'] || '',
        _gestionado: !!gestion['ID_Gestion'],
        _intentos: intentosFila(r),
        _operadorGestion: gestion['Operador'] || '',
        _reservadoPor: reserva && convocarNorm(reserva.usuario) !== convocarNorm(usuario)
          ? (reserva.usuario || '') : '',
        _responsable: idxResp !== -1 ? r[direct.headers[idxResp]] : '',
        _telefono: idxTel !== -1 ? r[direct.headers[idxTel]] : '',
        _estado: valorEstadoFila(r),
        _municipio: valorMuniFila(r),
        _parroquia: idxParroquia !== -1 ? r[direct.headers[idxParroquia]] : '',
        _entidad: idxEntidadFinal !== -1 ? r[direct.headers[idxEntidadFinal]] : '',
        _codigoCom: idxCodigoCom !== -1 ? r[direct.headers[idxCodigoCom]] : ''
      };
    });

    // Cascada: cada filtro se calcula respetando los demás, pero no a sí mismo.
    const unicos = (filas, idx) => {
      const valores = [];
      if (idx === -1) return valores;
      filas.forEach(r => {
        const v = (r[direct.headers[idx]] || '').toString().trim();
        if (v && valores.indexOf(v) === -1) valores.push(v);
      });
      valores.sort();
      return valores;
    };

    const estados = unicos(
      base.filter(r => coincideFiltros(r, { municipio: filtroMuni, estatus: filtroEstatus, texto: txt })),
      idxEstado
    );
    const municipios = unicos(
      base.filter(r => coincideFiltros(r, { estado: filtroEstado, estatus: filtroEstatus, texto: txt })),
      idxMuni
    );

    // El KPI se calcula aquí con los mismos datos ya leídos: evita un segundo RPC
    // y una segunda lectura del directorio en cada cambio de filtro.
    const kpi = convocarCalcularKPIs(meta, direct, gestiones, usuario, filtros);

    return {
      rows: rows,
      headers: direct.headers,
      estados: estados,
      municipios: municipios,
      totalDirectorio: direct.rows.length,
      tieneColumnaEstado: idxEstado !== -1,
      carpetaUrl: meta.carpetaUrl,
      kpi: kpi
    };
  } catch (e) {
    return { error: e.message, rows: [] };
  }
}

// -----------------------------------------------------------------------------
// Escritura de gestiones (LockService)
// -----------------------------------------------------------------------------
function convocarNumeroEntero(valor) {
  const limpio = (valor == null ? '' : valor.toString()).replace(/[^0-9]/g, '');
  return limpio ? parseInt(limpio, 10) : 0;
}

function convocarValidarSumas(campos, valores) {
  const datos = valores || {};
  for (let i = 0; i < (campos || []).length; i++) {
    const c = campos[i];
    if (!c || c.tipo !== 'suma_validada') continue;

    const etiqueta = c.label || 'el total';
    const items = Array.isArray(c.items) ? c.items : [];
    const totalRaw = datos[etiqueta];
    if (String(totalRaw == null ? '' : totalRaw).trim() === '') {
      return 'Escribe el total en "' + etiqueta + '".';
    }
    if (!items.length) {
      return 'El bloque "' + etiqueta + '" no tiene ítems configurados.';
    }

    let suma = 0;
    for (let j = 0; j < items.length; j++) {
      const v = datos[items[j]];
      if (String(v == null ? '' : v).trim() === '') {
        return 'Completa todos los ítems de "' + etiqueta + '".';
      }
      suma += convocarNumeroEntero(v);
    }

    const total = convocarNumeroEntero(totalRaw);
    if (suma !== total) {
      return 'La suma de los ítems (' + suma + ') debe ser igual al total (' + total + ') en "' + etiqueta + '".';
    }
  }
  return '';
}

/** Garantiza que columnas nuevas (como Fecha_Reintento) existan antes de escribir. */
function convocarAsegurarHeaders(hoja, meta, headersActuales) {
  const actuales = (headersActuales || []).slice();
  const deseados = convocarConstruirHeaders(meta.campos || []);
  const faltantes = deseados.filter(function (h) { return actuales.indexOf(h) === -1; });
  if (!faltantes.length) return actuales;
  hoja.getRange(1, actuales.length + 1, 1, faltantes.length).setValues([faltantes]);
  return actuales.concat(faltantes);
}

function convocarGuardarGestion(nombre, usuario, payload) {
  payload = payload || {};
  return convocarConLock(function () {
    const meta = convocarObtenerMeta(nombre);
    if (!meta) return { ok: false, error: 'Campaña no configurada' };

    const errorSuma = convocarValidarSumas(meta.campos || [], payload.campos || {});
    if (errorSuma) return { ok: false, error: errorSuma };

    const estatus = convocarEstatusLlamadaDesdeCampos(payload.campos || {}, meta.campos || [], meta);
    // El cierre definitivo se decide por opción (incluye el campo ESPECÍFICO),
    // NO por el estatus. Un "Pendiente" definitivo no genera agenda.
    const cierreDefinitivo = convocarCierreDefinitivoDesdeCampos(payload.campos || {}, meta);
    const requiereAgenda = estatus === 'Pendiente' && !cierreDefinitivo;
    let reintentoFecha = requiereAgenda ? (payload.reintentoFecha || '') : '';
    let reintentoHora = requiereAgenda ? (payload.reintentoHora || '') : '';
    const autoAgendado = !!(payload.autoAgendar && requiereAgenda &&
      (!reintentoFecha || !reintentoHora));
    if (autoAgendado) {
      const auto = convocarAutoAgendar();
      reintentoFecha = auto.fecha;
      reintentoHora = auto.hora;
    }
    const errorReintento = convocarValidarReintento(requiereAgenda, reintentoFecha, reintentoHora);
    if (errorReintento) return { ok: false, error: errorReintento };

    const hoja = SpreadsheetApp.openById(meta.sheetId).getSheets()[0];
    const headers = convocarAsegurarHeaders(
      hoja,
      meta,
      hoja.getRange(1, 1, 1, hoja.getLastColumn()).getDisplayValues()[0]
    );
    const valores = {};
    const idRegistro = (payload.idRegistro || '').toString();
    // Una sola lectura del directorio para CODIGO_COM y nombre de entidad.
    const direct = convocarLeerDirectorio(nombre);

    CONV_BASE_HEADERS.forEach(h => { valores[h] = ''; });
    // Cada llamada genera su propia gestión: nunca se reutiliza el ID anterior.
    valores['ID_Gestion'] = convocarIdGestion();
    valores['ID_Registro_Directorio'] = idRegistro;
    valores['CODIGO_COM'] = convocarValorCodigoCom(nombre, idRegistro, direct) || (payload.codigoCom || '').toString();
    valores['Estado'] = payload.estado || '';
    valores['Municipio'] = payload.municipio || '';
    valores['Parroquia'] = payload.parroquia || '';
    valores['Entidad / Comuna'] = convocarValorEntidadDirectorio(nombre, idRegistro, direct) || payload.entidad || '';
    valores['Responsable'] = payload.responsable || '';
    valores['Telefono'] = payload.telefono || '';
    valores['Estatus_Llamada'] = estatus;
    valores['Fecha_Reintento'] = requiereAgenda ? reintentoFecha : '';
    valores['Hora_Reintento'] = requiereAgenda ? reintentoHora : '';
    valores['Operador'] = usuario || '';
    // La ficha usa la fecha de la convocatoria, NO la fecha en que se gestionó.
    const fechaConvocatoria = convocarFechaISO(payload.fechaConvocatoria) ||
      convocarFechaISO(meta.fechaConvocatoria) ||
      Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
    valores['Fecha_Convocatoria'] = fechaConvocatoria;
    valores['Fecha_Hora_Gestion'] = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');

    Object.keys(payload.campos || {}).forEach(k => {
      if (headers.indexOf(k) !== -1) valores[k] = payload.campos[k];
    });

    // Cuenta los intentos previos del registro. Si la hoja es antigua y una
    // fila ya traía Intentos, se respeta ese valor como mínimo.
    let intentosPrevios = 0;
    if (hoja.getLastRow() > 1) {
      const idxId = headers.indexOf('ID_Registro_Directorio') + 1;
      const ids = hoja.getRange(2, idxId, hoja.getLastRow() - 1, 1).getDisplayValues();
      const idxIntentos = headers.indexOf('Intentos') + 1;
      const intentosGuardados = idxIntentos > 0
        ? hoja.getRange(2, idxIntentos, hoja.getLastRow() - 1, 1).getDisplayValues()
        : [];
      for (let i = 0; i < ids.length; i++) {
        if (ids[i][0] !== idRegistro) continue;
        intentosPrevios++;
        const guardado = convocarNumeroEntero(intentosGuardados[i] && intentosGuardados[i][0]);
        if (guardado > intentosPrevios) intentosPrevios = guardado;
      }
    }
    valores['Intentos'] = intentosPrevios + 1;

    // Una fila nueva por llamada. Nunca se sobrescribe la de otro operador.
    const filaValores = headers.map(h => valores[h] != null ? valores[h] : '');
    hoja.appendRow(filaValores);
    const filaDestino = hoja.getLastRow();
    SpreadsheetApp.flush();
    convocarLiberarReservaInterna(nombre, idRegistro, usuario);
    convocarInvalidarDatos(nombre);

    // La hoja global de Briana se alimenta sólo si la campaña usa reporte nativo,
    // para no duplicar fuentes de verdad en modo Convocatoria.
    return {
      ok: true,
      idGestion: valores['ID_Gestion'],
      fila: filaDestino,
      intentos: valores['Intentos'],
      autoAgendado: autoAgendado,
      cierreDefinitivo: cierreDefinitivo,
      fechaConvocatoria: fechaConvocatoria,
      reintentoFecha: reintentoFecha,
      reintentoHora: reintentoHora
    };
  });
}

/** Columnas que la edición administrativa nunca puede modificar. */
function convocarColumnasBloqueadasEdicion() {
  return [
    'ID_Gestion', 'ID_Registro_Directorio', 'CODIGO_COM', 'Estatus_Llamada',
    'Fecha_Hora_Gestion', 'Operador', 'Intentos', 'Fecha_Reintento', 'Hora_Reintento'
  ];
}

/**
 * Carga una gestión Exitosa para edición. Protegida en servidor para que
 * ningún operador pueda consultar el detalle completo de otra ficha.
 */
function convocarObtenerGestionParaEditar(nombre, usuario, idGestion) {
  try {
    convocarExigirAdmin(usuario);
    const meta = convocarObtenerMeta(nombre);
    if (!meta) return { ok: false, error: 'Campaña no configurada' };
    const id = String(idGestion || '');
    if (!id) return { ok: false, error: 'Falta el ID de la gestión.' };
    const gestiones = convocarLeerGestiones(nombre);
    const gestion = gestiones.find(function (g) {
      return String(g['ID_Gestion'] || '') === id;
    });
    if (!gestion) return { ok: false, error: 'No se encontró la gestión.' };
    if (!convocarEstatusEsExitosa(gestion['Estatus_Llamada'])) {
      return { ok: false, error: 'Solo se pueden editar gestiones Exitosa.' };
    }
    return {
      ok: true,
      idGestion: id,
      gestion: gestion,
      campos: meta.campos || [],
      secciones: meta.secciones || [],
      fechaConvocatoria: convocarFechaISO(gestion['Fecha_Convocatoria']) || convocarFechaISO(meta.fechaConvocatoria) || ''
    };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

/**
 * Actualiza una gestión Exitosa en su MISMA fila: nunca crea un intento nuevo,
 * nunca cambia el estatus y nunca altera el ID_Gestion.
 */
function convocarActualizarGestionExitosa(nombre, usuario, payload) {
  payload = payload || {};
  return convocarConLock(function () {
    convocarExigirAdmin(usuario);
    const meta = convocarObtenerMeta(nombre);
    if (!meta) return { ok: false, error: 'Campaña no configurada' };
    const id = String(payload.idGestion || '');
    if (!id) return { ok: false, error: 'Falta el ID de la gestión.' };

    const errorSuma = convocarValidarSumas(meta.campos || [], payload.campos || {});
    if (errorSuma) return { ok: false, error: errorSuma };

    const hoja = SpreadsheetApp.openById(meta.sheetId).getSheets()[0];
    const headers = convocarAsegurarHeaders(
      hoja,
      meta,
      hoja.getRange(1, 1, 1, hoja.getLastColumn()).getDisplayValues()[0]
    );
    const idxId = headers.indexOf('ID_Gestion');
    if (idxId < 0) return { ok: false, error: 'La hoja no tiene columna ID_Gestion.' };

    const valores = hoja.getRange(1, 1, Math.max(hoja.getLastRow(), 1), headers.length).getDisplayValues();
    let filaDestino = -1;
    for (let i = 1; i < valores.length; i++) {
      if (String(valores[i][idxId] || '') === id) { filaDestino = i + 1; break; }
    }
    if (filaDestino < 0) return { ok: false, error: 'No se encontró la gestión.' };

    const original = {};
    headers.forEach(function (h, i) { original[h] = valores[filaDestino - 1][i] || ''; });
    if (!convocarEstatusEsExitosa(original['Estatus_Llamada'])) {
      return { ok: false, error: 'Solo se pueden editar gestiones Exitosa.' };
    }

    const bloqueadas = convocarColumnasBloqueadasEdicion();
    const actualizado = {};
    headers.forEach(function (h, i) { actualizado[h] = valores[filaDestino - 1][i] || ''; });

    // Datos de identidad también son corregibles por el admin.
    ['Estado', 'Municipio', 'Parroquia', 'Entidad / Comuna', 'Responsable', 'Telefono', 'Fecha_Convocatoria']
      .forEach(function (h) {
        if (headers.indexOf(h) === -1 || bloqueadas.indexOf(h) !== -1) return;
        if (Object.prototype.hasOwnProperty.call(payload, h)) actualizado[h] = payload[h];
      });

    Object.keys(payload.campos || {}).forEach(function (k) {
      if (headers.indexOf(k) === -1 || bloqueadas.indexOf(k) !== -1) return;
      actualizado[k] = payload.campos[k];
    });

    // La edición no puede reclasificar la gestión: permanece Exitosa.
    actualizado['Estatus_Llamada'] = original['Estatus_Llamada'];

    hoja.getRange(filaDestino, 1, 1, headers.length)
      .setValues([headers.map(function (h) { return actualizado[h] != null ? actualizado[h] : ''; })]);
    SpreadsheetApp.flush();
    convocarInvalidarDatos(nombre);

    return {
      ok: true,
      idGestion: id,
      fila: filaDestino,
      gestion: actualizado,
      texto: convocarFicha(actualizado, meta)
    };
  });
}

function convocarObtenerGestiones(nombre) {
  try {
    return convocarLeerGestiones(nombre);
  } catch (e) {
    return [];
  }
}

// -----------------------------------------------------------------------------
// KPIs, consolidado y auditoría
// -----------------------------------------------------------------------------
/**
 * Cada llamada es una fila independiente. Estas dos funciones reconstruyen:
 *  - el estado VIGENTE de cada registro (último intento);
 *  - cuántos intentos lleva cada registro.
 * Así un operador no pierde su rendimiento cuando otro retoma la misma fila.
 */
function convocarIndiceUltimasGestiones(gestiones) {
  const ultimas = {};
  (gestiones || []).forEach(function (g, i) {
    const id = convocarIdNorm(g['ID_Registro_Directorio']);
    // Si una fila no trae ID de registro (datos legados o pruebas), se conserva
    // como registro propio en vez de colapsarla con las demás.
    const clave = id || ('__G__' + (g['ID_Gestion'] || ('__F__' + i)));
    const actual = ultimas[clave];
    if (!actual) { ultimas[clave] = g; return; }
    const fechaNueva = String(g['Fecha_Hora_Gestion'] || '');
    const fechaActual = String(actual['Fecha_Hora_Gestion'] || '');
    // En empate gana la fila posterior del sheet (orden de lectura).
    if (fechaNueva >= fechaActual) ultimas[clave] = g;
  });
  return ultimas;
}

function convocarMapaIntentos(gestiones) {
  const mapa = {};
  (gestiones || []).forEach(function (g, i) {
    const id = convocarIdNorm(g['ID_Registro_Directorio']);
    const clave = id || ('__G__' + (g['ID_Gestion'] || ('__F__' + i)));
    mapa[clave] = (mapa[clave] || 0) + 1;
    const guardado = convocarNumeroEntero(g['Intentos']);
    if (guardado > mapa[clave]) mapa[clave] = guardado;
  });
  return mapa;
}

/**
 * Conteo REAL de llamadas por registro. Cada fila de Gestiones es una llamada,
 * por lo que el número guardado en `Intentos` NO puede sumarse cuando hay
 * filtros: esa columna es acumulativa y sobrecuenta subconjuntos.
 */
function convocarMapaLlamadasPorRegistro(gestiones) {
  const mapa = {};
  (gestiones || []).forEach(function (g, i) {
    const id = convocarIdNorm(g['ID_Registro_Directorio']);
    const clave = id || ('__G__' + (g['ID_Gestion'] || ('__F__' + i)));
    mapa[clave] = (mapa[clave] || 0) + 1;
  });
  return mapa;
}

/** Universo filtrado desde el directorio, con el estatus vigente de cada fila. */
function convocarUniversoFiltrado(direct, gestiones, meta, usuario, filtros) {
  const ultimas = convocarIndiceUltimasGestiones(gestiones || []);
  const filas = ((direct && direct.rows) || []).map(function (r, i) {
    const id = convocarIdNorm(r._id) || ('__DIR__' + i);
    const plantilla = convocarRegistroParaFicha(r, (direct && direct.headers) || []);
    const g = ultimas[id] || null;
    const fila = convocarReporteMezclar(g || {}, plantilla || {});
    fila._id = id;
    fila._gestionado = !!g;
    fila._estatus = g
      ? (convocarEstatusCanonico(g['Estatus_Llamada']) || 'Pendiente')
      : 'Sin gestionar';
    fila['Estatus_Llamada'] = g ? (g['Estatus_Llamada'] || '') : '';
    return fila;
  });
  return convocarFiltrarGestionesLista(filas, meta, usuario, filtros || {});
}

/** Último intento de cada registro, ya filtrado por permisos y filtros. */
function convocarFiltrarUltimasGestiones(gestiones, meta, usuario, filtros) {
  const ultimas = convocarIndiceUltimasGestiones(gestiones);
  const lista = Object.keys(ultimas).map(function (id) { return ultimas[id]; });
  return convocarFiltrarGestionesLista(lista, meta, usuario, filtros);
}

/** El filtro de fichas completas existe SOLO para admin/analista. */
function convocarFiltroCompletasActivo(filtros, usuario) {
  return !!(filtros && filtros.soloCompletas === true && convocarEsAdmin(usuario));
}

/** Campos que validan "ficha completa" para la campaña indicada. */
function convocarCamposInfoCompletaMeta(meta) {
  const campos = (meta && meta.campos) || [];
  return convocarLabelsInfoCompleta(
    convocarCamposInfoCompleta(campos, (meta && meta.secciones) || [], (meta && meta.camposInfoCompleta)),
    campos
  );
}

/** Filtro puro sobre una lista de gestiones ya cargada (reutilizable). */
function convocarFiltrarGestionesLista(gestiones, meta, usuario, filtros) {
  filtros = filtros || {};
  const permitidos = convocarEstadosDeOperador(meta, usuario).map(convocarNorm);
  const fEstado = convocarNorm(filtros.estado);
  const fMuni = convocarNorm(filtros.municipio);
  const fEstatus = convocarNorm(filtros.estatus);
  const txt = convocarNorm(filtros.texto);
  const soloCompletas = convocarFiltroCompletasActivo(filtros, usuario);
  const camposInfo = soloCompletas ? convocarCamposInfoCompletaMeta(meta) : [];

  return (gestiones || []).filter(g => {
    if (permitidos.length && permitidos.indexOf(convocarNorm(g['Estado'])) === -1) return false;
    if (fEstado && convocarNorm(g['Estado']) !== fEstado) return false;
    if (fMuni && convocarNorm(g['Municipio']) !== fMuni) return false;
    if (fEstatus && convocarNorm(convocarEstatusCanonico(g['Estatus_Llamada'])) !== fEstatus) return false;
    if (txt) {
      const buscable = [g['Responsable'], g['Telefono'], g['Entidad / Comuna'], g['CODIGO_COM'], g['Parroquia']].join(' ').toLowerCase();
      if (buscable.indexOf(txt) === -1) return false;
    }
    if (soloCompletas && !convocarGestionTieneInfoCompleta(g, camposInfo)) return false;
    return true;
  });
}

function convocarFiltrarGestiones(nombre, usuario, filtros) {
  const meta = convocarObtenerMeta(nombre);
  if (!meta) return [];
  return convocarFiltrarGestionesLista(convocarLeerGestiones(nombre), meta, usuario, filtros);
}

/** KPI calculado sobre datos ya cargados, sin volver a leer directorio ni hoja. */
// -----------------------------------------------------------------------------
// "Con información completa" = estatus Exitosa (derivado de ESTADO DE LA LLAMADA)
// + campos reales de la sección EXITOSA efectivamente llenos.
// -----------------------------------------------------------------------------
function convocarEsSeccionExitosa(nombre) {
  return /exitosa|exitoso|exito|confirmada|confirmado/.test(convocarNormLimpia(nombre));
}

function convocarIdsSeccionesExitosas(secciones) {
  const ids = {};
  (secciones || []).forEach(function (s) {
    if (s && convocarEsSeccionExitosa(s.nombre || s.label || '')) ids[s.id] = true;
  });
  return ids;
}

/**
 * Labels de campos que validan la información completa.
 * - Si el admin envió una lista (aunque sea vacía), esa manda.
 * - Si no, se toman los campos de la sección EXITOSA.
 * - Si no hay sección EXITOSA, se usan los campos obligatorios.
 */
function convocarCamposInfoCompleta(campos, secciones, configurados) {
  const lista = (campos || []).filter(function (c) {
    return c && c.label && c.tipo !== 'guion' && !convocarEsCampoInterno(c, secciones);
  });
  const porLabel = {};
  lista.forEach(function (c) { porLabel[String(c.label)] = c; });

  if (Array.isArray(configurados)) {
    return configurados.filter(function (l) { return porLabel[String(l)]; })
      .map(function (l) { return String(l); });
  }
  const ids = convocarIdsSeccionesExitosas(secciones);
  const deSeccion = lista.filter(function (c) { return c.seccion && ids[c.seccion]; })
    .map(function (c) { return String(c.label); });
  if (deSeccion.length) return deSeccion;
  return lista.filter(function (c) {
    return c.obligatorio === true || c.obligatorio === 'true';
  }).map(function (c) { return String(c.label); });
}

function convocarNormalizarCamposInfoCompleta(config, campos, secciones, anterior) {
  const porLabel = {};
  (campos || []).forEach(function (c) {
    if (c && c.label && c.tipo !== 'guion') porLabel[String(c.label)] = true;
  });
  if (config && Array.isArray(config.camposInfoCompleta)) {
    return config.camposInfoCompleta
      .filter(function (l) { return porLabel[String(l)]; })
      .map(function (l) { return String(l); });
  }
  if (anterior && Array.isArray(anterior.camposInfoCompleta)) {
    return anterior.camposInfoCompleta
      .filter(function (l) { return porLabel[String(l)]; })
      .map(function (l) { return String(l); });
  }
  return convocarCamposInfoCompleta(campos, secciones, null);
}

/** Incluye los ítems de los campos "Numérico con Total" seleccionados. */
function convocarLabelsInfoCompleta(elegidos, campos) {
  const porLabel = {};
  (campos || []).forEach(function (c) {
    if (c && c.label) porLabel[String(c.label)] = c;
  });
  const out = [];
  (elegidos || []).forEach(function (l) {
    const label = String(l);
    if (out.indexOf(label) === -1) out.push(label);
    const c = porLabel[label];
    if (c && c.tipo === 'suma_validada') {
      (c.items || []).forEach(function (item) {
        const nombre = String(item);
        if (out.indexOf(nombre) === -1) out.push(nombre);
      });
    }
  });
  return out;
}

function convocarValorCampoGestion(gestion, label) {
  const g = gestion || {};
  const v = g[label] != null ? g[label] : g[String(label) + ' (2)'];
  return v == null ? '' : String(v).trim();
}

/** Exige estatus Exitosa y todos los campos configurados con valor real. */
function convocarGestionTieneInfoCompleta(gestion, camposRequeridos) {
  if (!convocarEstatusEsExitosa((gestion || {})['Estatus_Llamada'])) return false;
  const requeridos = camposRequeridos || [];
  if (!requeridos.length) return true; // compatibilidad: sólo estatus
  return requeridos.every(function (label) {
    return convocarValorCampoGestion(gestion, label) !== '';
  });
}

function convocarCalcularKPIs(meta, direct, gestiones, usuario, filtros, opciones) {
  filtros = filtros || {};
  opciones = opciones || {};
  const baseTodas = opciones.base === 'todas';

  // filtradas = TODAS las llamadas visibles (producción por operador).
  // ultimasFiltradas = estado vigente de cada registro (avance de campaña).
  const filtradas = convocarFiltrarGestionesLista(gestiones, meta, usuario, filtros);
  const ultimasFiltradas = convocarFiltrarUltimasGestiones(gestiones, meta, usuario, filtros);

  // La base elegida manda en TODOS los indicadores. Antes el resumen siempre
  // usaba "vigente" aunque el modal dijera "todas", y eso cuadraba mal.
  const baseEstado = baseTodas ? filtradas : ultimasFiltradas;

  // Conteo real de llamadas: una fila = una llamada. No se suma la columna
  // acumulativa `Intentos` porque sobrecuenta al aplicar filtros.
  const llamadasPorRegistro = convocarMapaLlamadasPorRegistro(filtradas);
  const llamadasTotales = filtradas.length;
  const universo = convocarUniversoFiltrado(direct, gestiones, meta, usuario, filtros);
  const idsGestionados = {};
  Object.keys(llamadasPorRegistro).forEach(function (id) { idsGestionados[id] = true; });
  const sinGestionar = universo.filter(function (f) { return !idsGestionados[f._id]; }).length;
  const totalRegistros = universo.length;

  const camposInfo = convocarLabelsInfoCompleta(
    convocarCamposInfoCompleta(meta.campos || [], meta.secciones || [], meta.camposInfoCompleta),
    meta.campos || []
  );
  const es = function (fn) {
    return baseEstado.filter(function (g) { return fn(g['Estatus_Llamada']); }).length;
  };
  const confirmadas = es(convocarEstatusEsExitosa);
  const pendientes = es(convocarEstatusEsPendiente);
  const fallidas = es(convocarEstatusEsFallida);
  const contactosEfectivos = es(convocarEstatusEsContactoEfectivo);
  const conInformacionCompleta = baseEstado.filter(function (g) {
    return convocarGestionTieneInfoCompleta(g, camposInfo);
  }).length;

  // Rendimiento por operador: CADA llamada se acredita a quien la ejecutó.
  const propias = filtradas.filter(function (g) {
    return convocarNorm(g['Operador'] || '') === convocarNorm(usuario);
  });
  const statsOperador = {
    usuario: usuario || '',
    registros: propias.length,
    llamadas: propias.length,
    intentos: propias.length,
    exitosas: propias.filter(g => convocarEstatusEsExitosa(g['Estatus_Llamada'])).length,
    conInformacionCompleta: propias.filter(function (g) {
      return convocarGestionTieneInfoCompleta(g, camposInfo);
    }).length,
    fallidas: propias.filter(g => convocarEstatusEsFallida(g['Estatus_Llamada'])).length,
    pendientes: propias.filter(g => convocarEstatusEsPendiente(g['Estatus_Llamada'])).length,
    contactosEfectivos: propias.filter(function (g) {
      return convocarEstatusEsContactoEfectivo(g['Estatus_Llamada']);
    }).length
  };
  statsOperador.efectividad = statsOperador.registros
    ? Math.round((statsOperador.contactosEfectivos / statsOperador.registros) * 100)
    : 0;

  const campo = meta.campoSuma || '';
  const suma = campo ? filtradas.reduce((acc, g) => acc + convocarNumero(g[campo]), 0) : 0;
  const metaMeta = convocarNumero(meta.meta);

  const kpis = (Array.isArray(meta.kpis) ? meta.kpis : []).map(function (k) {
    if (!k || !k.campo) return null;
    const campoKpi = k.campo;
    const metaKpi = convocarNumero(k.meta);
    const tipo = k.tipo === 'conteo' ? 'conteo' : 'suma';
    let valor;
    if (tipo === 'conteo') {
      valor = filtradas.filter(function (g) {
        return String(g[campoKpi] == null ? '' : g[campoKpi]).trim() !== '';
      }).length;
    } else {
      valor = filtradas.reduce(function (acc, g) {
        return acc + convocarNumero(g[campoKpi]);
      }, 0);
    }
    valor = Math.round(valor * 100) / 100;
    return {
      campo: campoKpi,
      label: campoKpi,
      tipo: tipo,
      valor: valor,
      meta: metaKpi,
      avance: metaKpi > 0 ? Math.min(100, Math.round((valor / metaKpi) * 100)) : 0
    };
  }).filter(Boolean);

  const pct = function (n, den) { return den > 0 ? Math.round((n / den) * 100) : 0; };
  // Unidad de análisis: en "todas" son llamadas + registros sin gestionar;
  // en "vigente" es un registro por fila del directorio filtrado.
  const unidadesAnalizadas = baseTodas ? (llamadasTotales + sinGestionar) : totalRegistros;

  return {
    base: baseTodas ? 'todas' : 'vigente',
    unidadesAnalizadas: unidadesAnalizadas,
    totalRegistros: totalRegistros,
    gestionados: Object.keys(llamadasPorRegistro).length,
    llamadasRealizadas: llamadasTotales,
    intentos: llamadasTotales,
    confirmadas: confirmadas,
    conInformacionCompleta: conInformacionCompleta,
    camposInfoCompleta: camposInfo,
    contactosEfectivos: contactosEfectivos,
    fallidas: fallidas,
    reintentos: pendientes,
    pendientes: pendientes,
    sinGestionar: sinGestionar,
    tasaEfectividad: pct(contactosEfectivos, unidadesAnalizadas),
    tasaExito: pct(confirmadas, unidadesAnalizadas),
    tasaFallida: pct(fallidas, unidadesAnalizadas),
    llamadasPorRegistro: totalRegistros ? Math.round((llamadasTotales / totalRegistros) * 100) / 100 : 0,
    balance: confirmadas - fallidas,
    statsOperador: statsOperador,
    meta: metaMeta,
    avance: metaMeta > 0 ? Math.min(100, Math.round((confirmadas / metaMeta) * 100)) : 0,
    campoSuma: campo,
    sumaCampo: Math.round(suma * 100) / 100,
    kpis: kpis
  };
}

function convocarNumero(valor) {
  if (valor == null || valor === '') return 0;
  const n = parseFloat(valor.toString().replace(/[^\d.,-]/g, '').replace(',', '.'));
  return isNaN(n) ? 0 : n;
}

function convocarObtenerKPIs(nombre, usuario, filtros) {
  try {
    const meta = convocarObtenerMeta(nombre);
    if (!meta) return { error: 'Campaña no configurada' };
    const direct = convocarLeerDirectorio(nombre);
    const gestiones = convocarLeerGestiones(nombre);
    return convocarCalcularKPIs(meta, direct, gestiones, usuario, filtros);
  } catch (e) {
    return { error: e.message };
  }
}

// -----------------------------------------------------------------------------
// Agenda de reintentos (llamadas pendientes con fecha y hora)
// El operador responsable recibe el aviso; el admin/analista ve todas.
// -----------------------------------------------------------------------------
function convocarObtenerAgenda(nombre, usuario) {
  try {
    const meta = convocarObtenerMeta(nombre);
      if (!meta) return { ok: false, error: 'Campaña no configurada', items: [] };

      const zona = Session.getScriptTimeZone();
      const ahora = new Date();
      const limite = new Date(ahora.getTime() + (60 * 60 * 1000));
      const permitidos = convocarEstadosDeOperador(meta, usuario).map(convocarNorm);
      const esAdmin = convocarEsAdmin(usuario);
      const usuarioNorm = convocarNorm(usuario);

      const ultimas = convocarIndiceUltimasGestiones(convocarLeerGestiones(nombre));
      const listaUltimas = Object.keys(ultimas).map(function (k) { return ultimas[k]; });
      const items = listaUltimas.filter(function (g) {
        if (!convocarEstatusEsPendiente(g['Estatus_Llamada'])) return false;
        // Un Pendiente declarado como cierre definitivo NO entra en la agenda.
        if (convocarCierreDefinitivoDesdeGestion(g, meta)) return false;
        const f = String(g['Fecha_Reintento'] || '').trim();
        const h = String(g['Hora_Reintento'] || '').trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(f) || !/^\d{1,2}:\d{2}$/.test(h)) return false;

        if (!esAdmin && convocarNorm(g['Operador']) !== usuarioNorm) return false;
        if (permitidos.length && permitidos.indexOf(convocarNorm(g['Estado'])) === -1) return false;

        const hh = h.length === 5 ? h : '0' + h;
        const cita = new Date(f + 'T' + hh + ':00');
        if (isNaN(cita.getTime())) return false;
        return cita <= limite;
      }).map(function (g) {
        const f = String(g['Fecha_Reintento'] || '').trim();
        const h = String(g['Hora_Reintento'] || '').trim();
        const hh = h.length === 5 ? h : '0' + h;
        const cita = new Date(f + 'T' + hh + ':00');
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
          clave: (g['ID_Gestion'] || g['ID_Registro_Directorio'] || '') + '|' + f + '|' + hh
        };
      }).sort(function (a, b) {
        return (a.fecha + a.hora).localeCompare(b.fecha + b.hora);
      });

      return {
        ok: true,
        items: items,
        total: items.length,
        ahora: Utilities.formatDate(ahora, zona, 'yyyy-MM-dd HH:mm')
      };
  } catch (e) {
    return { ok: false, error: e.message, items: [] };
  }
}

// -----------------------------------------------------------------------------
// Formateo de ficha según la naturaleza de cada elemento del formulario
// -----------------------------------------------------------------------------
function convocarTipoCampo(campo) {
  return convocarNormLimpia(campo && campo.tipo);
}

function convocarEtiquetaCampo(campo) {
  return String((campo && (campo.label || campo.nombre)) || '').trim();
}

function convocarEsPregunta(campo) {
  const tipo = convocarTipoCampo(campo);
  const etiqueta = convocarEtiquetaCampo(campo);
  return ['radio', 'checkbox', 'cascada', 'select_busqueda'].indexOf(tipo) !== -1 ||
    /\?\s*$/.test(etiqueta);
}

function convocarEmojiCampo(campo) {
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

function convocarLineasValor(valor) {
  const lineas = String(valor == null ? '' : valor)
    .split(/\r?\n/)
    .map(linea => linea.replace(/[\t ]+$/, ''));
  while (lineas.length && !lineas[0].trim()) lineas.shift();
  while (lineas.length && !lineas[lineas.length - 1].trim()) lineas.pop();
  return lineas;
}

function convocarTieneSubtotales(lineas) {
  return lineas.slice(1).some(linea =>
    /^\s*(?:[-*•]\s*)?[^:\n]+:\s*\d+(?:[.,]\d+)?\s*$/.test(linea));
}

function convocarValorFicha(valor) {
  const lineas = convocarLineasValor(valor);
  if (!lineas.length) return '';
  if (!convocarTieneSubtotales(lineas)) return lineas.join('\n');
  return [lineas[0]]
    .concat(lineas.slice(1)
      .filter(linea => !!linea.trim())
      .map(linea => '* ' + linea.replace(/^\s*(?:[-*•]\s*)/, '')))
    .join('\n');
}

function convocarPrimeraLineaFicha(valorListo) {
  const salto = valorListo.indexOf('\n');
  return salto === -1 ? valorListo : valorListo.slice(0, salto);
}

function convocarRestoFicha(valorListo) {
  const salto = valorListo.indexOf('\n');
  return salto === -1 ? '' : valorListo.slice(salto + 1);
}

function convocarLineaFicha(campo, valor, incluirVacio) {
  const etiqueta = convocarEtiquetaCampo(campo);
  if (!etiqueta) return '';
  const valorListo = convocarValorFicha(valor) || (incluirVacio ? CONV_FICHA_VACIO : '');
  if (!valorListo) return '';

  const emoji = convocarEmojiCampo(campo);
  const esPregunta = convocarEsPregunta(campo);
  const rotulo = esPregunta ? etiqueta : (/:\s*$/.test(etiqueta) ? etiqueta : etiqueta + ':');
  const primera = convocarPrimeraLineaFicha(valorListo);
  const resto = convocarRestoFicha(valorListo);

  if (esPregunta) {
    const respuesta = valorListo.replace(/^\*\s*/gm, '').replace(/\n/g, '\n- ');
    return emoji + ' ' + rotulo + '\n- ' + respuesta + '\n';
  }

  const inline = emoji === CONV_EMOJI.numero || /^\d+(?:[.,]\d+)?\s*$/.test(primera);

  if (inline) {
    return emoji + ' ' + rotulo + ' ' + primera + '\n' +
      (resto ? resto + '\n' : '');
  }
  return emoji + ' ' + rotulo + '\n' + valorListo + '\n';
}

/** Normaliza las columnas del directorio a los nombres que usa la ficha. */
function convocarRegistroParaFicha(fila, headers) {
  const registro = {};
  (headers || []).forEach(function (h) { registro[h] = (fila || {})[h]; });
  const alias = {
    'Estado': ['Estado', 'ESTADO', 'estado', 'Estado / Comuna'],
    'Municipio': ['Municipio', 'MUNICIPIO', 'municipio'],
    'Parroquia': ['Parroquia', 'PARROQUIA', 'parroquia'],
    'Entidad / Comuna': ['Entidad / Comuna', 'ENTIDAD / COMUNA', 'Entidad', 'Comuna', 'COMUNA'],
    'Responsable': ['Responsable', 'RESPONSABLE', 'responsable', 'Contacto'],
    'Telefono': ['Telefono', 'Teléfono', 'TELEFONO', 'telefono', 'Telefono_VE', 'Telefono Contacto']
  };
  Object.keys(alias).forEach(function (destino) {
    for (let i = 0; i < alias[destino].length; i++) {
      const origen = alias[destino][i];
      const valor = (fila || {})[origen];
      if (valor !== undefined && valor !== null && String(valor).trim() !== '') {
        registro[destino] = valor;
        break;
      }
    }
  });
  return registro;
}

/**
 * Ficha con el mismo formato que el panel de WhatsApp del cliente.
 * completa=true deja visible CADA campo del formulario, aunque esté vacío,
 * para que el contacto pueda llenarla y devolverla cuando tenga tiempo.
 */
function convocarFicha(gestion, meta, completa) {
  // La ficha identifica el DÍA DE LA CONVOCATORIA, no el día de la gestión.
  // Las gestiones antiguas sin la columna nueva conservan su fecha histórica.
  const fecha = convocarFechaISO(gestion['Fecha_Convocatoria']) ||
    (gestion['Fecha_Hora_Gestion'] || '').toString().slice(0, 10);
  const em = CONV_EMOJI;
  const estatus = convocarEstatusCanonico(gestion['Estatus_Llamada']) || 'Pendiente';
  let texto = em.bandera + ' Convocatoria: ' + meta.nombre + '\n' +
    'Fecha: ' + fecha + '\n\n' +
    em.pin + ' Estado: ' + (gestion['Estado'] || '') + '\n' +
    em.pin + ' Municipio: ' + (gestion['Municipio'] || '') + '\n' +
    em.pin + ' Parroquia: ' + (gestion['Parroquia'] || '') + '\n' +
    em.pin + ' Entidad / Comuna: ' + (gestion['Entidad / Comuna'] || '') + '\n' +
    em.pin + ' Responsable: ' + (gestion['Responsable'] || '') + ' | Tel: ' + (gestion['Telefono'] || '') + '\n\n' +
    '--- DATOS REPORTADOS ---\n';

  if (completa && !convocarEstatusEsExitosa(estatus)) {
    texto += em.nota + ' ' + CONV_FICHA_INSTRUCCION + '\n';
  }

  convocarCamposParaFicha(meta.campos, meta.secciones).forEach(c => {
    if (!c || !c.label || c.tipo === 'guion') return;
    const v = gestion[c.label] || gestion[c.label + ' (2)'] || '';
    texto += convocarLineaFicha(c, v, completa);

    if (c.tipo === 'suma_validada') {
      (c.items || []).forEach(item => {
        const valorItem = gestion[item] || gestion[item + ' (2)'] ||
          (completa ? CONV_FICHA_VACIO : '');
        if (valorItem) texto += '* ' + item + ': ' + valorItem + '\n';
      });
    }
  });

  return texto.replace(/\n{3,}/g, '\n\n').trim();
}

/** Normaliza un teléfono venezolano a formato internacional (sin 0 y con 58). */
function convocarNumeroWhatsApp(telefono) {
  let d = String(telefono == null ? '' : telefono).replace(/\D/g, '');
  if (!d) return '';
  if (d.length === 11 && d.charAt(0) === '0') d = '58' + d.slice(1);
  else if (d.length === 10) d = '58' + d;
  else if (d.length === 12 && d.indexOf('58') === 0) { /* ya válido */ }
  else if (d.length > 12) d = '58' + d.slice(-10);
  return d;
}

/**
 * Construye las URL de WhatsApp una sola vez, en el servidor.
 * web => estable en WhatsApp Web/Desktop (no degrada emojis).
 * api => contemporáneo de la app; se usa como respaldo.
 * movil => esquema nativo cuando el usuario está en un celular.
 */
function convocarUrlsWhatsApp(texto, numero) {
  if (!numero) return { web: '', api: '', movil: '' };
  const q = encodeURIComponent(String(texto == null ? '' : texto));
  return {
    web: 'https://web.whatsapp.com/send?phone=' + numero + '&text=' + q,
    api: 'https://api.whatsapp.com/send?phone=' + numero + '&text=' + q,
    movil: 'whatsapp://send?phone=' + numero + '&text=' + q
  };
}

/**
 * Ficha individual completa. Disponible para exitosas, pendientes e incluso
 * registros del directorio sin gestión guardada: el operador la envía antes
 * para que el contacto la llene y se adelante el trabajo.
 */
function convocarObtenerFichaGestion(nombre, idRegistro, usuario) {
  try {
    const meta = convocarObtenerMeta(nombre);
    if (!meta) return { ok: false, error: 'Campaña no configurada' };

    const id = convocarIdNorm(idRegistro);
    const direct = convocarLeerDirectorio(nombre);
    const fila = direct.rows.find(function (r) { return convocarIdNorm(r._id) === id; }) || null;
    const gestion = convocarIndiceUltimasGestiones(convocarLeerGestiones(nombre))[id] || null;
    if (!fila && !gestion) {
      return { ok: false, error: 'No se encontró el registro.' };
    }

    const estadoRegistro = (gestion && gestion['Estado']) ||
      (fila ? (fila['Estado'] || fila['ESTADO'] || '') : '');
    const permitidos = convocarEstadosDeOperador(meta, usuario).map(convocarNorm);
    if (permitidos.length && permitidos.indexOf(convocarNorm(estadoRegistro)) === -1) {
      return { ok: false, error: 'No tienes acceso a este registro.' };
    }

    const esAdmin = convocarEsAdmin(usuario);
    const estatus = convocarEstatusCanonico(gestion && gestion['Estatus_Llamada']) || 'Pendiente';
    if (gestion && gestion['ID_Gestion']) {
      // La ficha completa también aplica a fallidas: ahora son reintentables y
      // el contacto puede completarla para adelantar el siguiente intento.
      const operador = gestion['Operador'] || '';
      if (estatus === 'Pendiente' && !esAdmin && operador &&
          convocarNorm(operador) !== convocarNorm(usuario)) {
        return { ok: false, error: 'Este reintento pertenece a otro operador.' };
      }
    }

    const registro = convocarRegistroParaFicha(fila, direct.headers);
    Object.keys(gestion || {}).forEach(function (k) { registro[k] = gestion[k]; });
    if (!registro['Estado']) registro['Estado'] = estadoRegistro;
    if (!registro['Fecha_Hora_Gestion']) {
      registro['Fecha_Hora_Gestion'] = Utilities.formatDate(
        new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'
      );
    }
    if (!convocarFechaISO(registro['Fecha_Convocatoria'])) {
      registro['Fecha_Convocatoria'] = convocarFechaISO(meta.fechaConvocatoria);
    }

    const texto = convocarFicha(registro, meta, true);
    const telefono = registro['Telefono'] || registro['Telefono_VE'] || '';
    const numero = convocarNumeroWhatsApp(telefono);
    const urls = convocarUrlsWhatsApp(texto, numero);
    return {
      ok: true,
      texto: texto,
      telefono: telefono,
      numeroWhatsApp: numero,
      urlsWhatsApp: urls,
      // Compatibilidad: la ruta principal es web.whatsapp.com en escritorio.
      urlWhatsApp: urls.web,
      responsable: registro['Responsable'] || '',
      estatus: estatus,
      esPlantilla: !(gestion && gestion['ID_Gestion']) || estatus === 'Pendiente'
    };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

/**
 * Fichas listas para abrir en el WhatsApp personal del coordinador.
 * El envío final lo confirma el usuario en WhatsApp Web/Desktop; así se pueden
 * reenviar una por una sin depender de APIs ni plantillas aprobadas.
 */
function convocarObtenerFichasParaPersonal(nombre, usuario, filtros) {
  try {
    convocarExigirAdmin(usuario);
    const meta = convocarObtenerMeta(nombre);
    if (!meta) return { ok: false, error: 'Campaña no configurada' };
    const numeroPersonal = convocarNumeroWhatsApp(meta.wsPersonal || '');
    if (!numeroPersonal) {
      return { ok: false, error: 'Configura el WhatsApp personal en Editar campaña → Modo Convocatoria.' };
    }

    filtros = filtros || {};
    let lista = convocarFiltrarUltimasGestiones(convocarLeerGestiones(nombre), meta, usuario, filtros);
    const estatusFiltro = convocarNorm(filtros.estatus || '');
    if (['pendiente', 'exitosa', 'fallida'].indexOf(convocarNormLimpia(estatusFiltro)) !== -1) {
      lista = lista.filter(function (g) {
        return convocarNorm(convocarEstatusCanonico(g['Estatus_Llamada'])) === estatusFiltro;
      });
    } else {
      lista = lista.filter(function (g) { return convocarEstatusEsExitosa(g['Estatus_Llamada']); });
    }

    // El lote respeta el mismo orden cronológico ascendente del consolidado.
    lista = convocarOrdenFichasCronologico(lista);

    const direct = convocarLeerDirectorio(nombre);
    const porId = {};
    (direct.rows || []).forEach(function (r) {
      const id = convocarIdNorm(r._id);
      if (id) porId[id] = r;
    });

    const items = lista.map(function (g) {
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
        texto: convocarFicha(registro, meta, true)
      };
    }).filter(function (item) { return !!item.texto; });

    return {
      ok: true,
      numeroPersonal: numeroPersonal,
      total: items.length,
      items: items
    };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

/** Orden cronológico ascendente: la más antigua primero, la más reciente al final. */
function convocarOrdenFichasCronologico(items) {
  return (items || []).slice().sort(function (a, b) {
    const fa = String((a && (a['Fecha_Hora_Gestion'] || a.fechaHora || a.fecha || '')) || '');
    const fb = String((b && (b['Fecha_Hora_Gestion'] || b.fechaHora || b.fecha || '')) || '');
    if (fa !== fb) return fa.localeCompare(fb);
    const ia = String((a && (a['ID_Gestion'] || a.idGestion || '')) || '');
    const ib = String((b && (b['ID_Gestion'] || b.idGestion || '')) || '');
    return ia.localeCompare(ib);
  });
}

function convocarConsolidado(nombre, usuario, filtros) {
  try {
    convocarExigirAdmin(usuario);
    const meta = convocarObtenerMeta(nombre);
    if (!meta) return { error: 'Campaña no configurada' };
    const fichas = convocarConstruirFichasConsolidado(
      convocarLeerGestiones(nombre), meta, usuario, filtros
    );
    return {
      ok: true,
      cantidad: fichas.length,
      texto: convocarTextoConsolidado(fichas),
      fichas: fichas,
      carpetaUrl: meta.carpetaUrl,
      nombreCarpeta: meta.carpetaId
    };
  } catch (e) {
    return { error: e.message };
  }
}

/**
 * Construye las fichas exitosas en orden cronológico ascendente y con la
 * forma estable que consumen el consolidado, el lote de WS y la edición.
 */
function convocarConstruirFichasConsolidado(gestiones, meta, usuario, filtros) {
  const filtradas = convocarFiltrarUltimasGestiones(gestiones || [], meta, usuario, filtros)
    .filter(g => convocarEstatusEsExitosa(g['Estatus_Llamada']));
  return convocarOrdenFichasCronologico(filtradas).map(function (g) {
    return {
      idGestion: g['ID_Gestion'] || '',
      idRegistro: convocarIdNorm(g['ID_Registro_Directorio']),
      responsable: g['Responsable'] || '',
      estado: g['Estado'] || '',
      municipio: g['Municipio'] || '',
      fechaHora: String(g['Fecha_Hora_Gestion'] || ''),
      estatus: convocarEstatusCanonico(g['Estatus_Llamada']) || 'Exitosa',
      texto: convocarFicha(g, meta)
    };
  });
}

function convocarTextoConsolidado(fichas) {
  return (fichas || []).map(function (f) {
    return f && f.texto ? f.texto : '';
  }).filter(Boolean).join('\n\n────────────────────\n\n');
}

function convocarAuditoria(nombre, usuario) {
  try {
    convocarExigirAdmin(usuario);
    const meta = convocarObtenerMeta(nombre);
      if (!meta) return { error: 'Campaña no configurada' };
      const gestiones = convocarLeerGestiones(nombre);
      const ultimas = convocarIndiceUltimasGestiones(gestiones);
      const camposInfo = convocarLabelsInfoCompleta(
        convocarCamposInfoCompleta(meta.campos || [], meta.secciones || [], meta.camposInfoCompleta),
        meta.campos || []
      );
      const porEstado = {};
      const porOperador = {};
      const iniciar = function (obj, k) {
        if (!obj[k]) obj[k] = {
          total: 0, llamadas: 0, contactosEfectivos: 0,
          confirmadas: 0, conInformacionCompleta: 0,
          fallidas: 0, pendientes: 0, reintentos: 0
        };
      };

      // Avance por estado: una sola cuenta por registro, con su estado vigente.
      Object.keys(ultimas).forEach(function (id) {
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

      // Productividad: CADA llamada cuenta para el operador que la realizó.
      gestiones.forEach(function (g) {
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

      const aArray = function (obj, ordenPorLlamadas) {
        return Object.keys(obj).map(function (k) {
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
            efectividad: fila.total
              ? Math.round((fila.contactosEfectivos / fila.total) * 100)
              : 0
          };
        }).sort(function (a, b) {
          return ordenPorLlamadas
            ? (b.llamadas - a.llamadas) || (b.contactosEfectivos - a.contactosEfectivos)
            : (b.total - a.total) || (b.contactosEfectivos - a.contactosEfectivos);
        });
      };
      return {
        ok: true,
        porEstado: aArray(porEstado, false),
        porOperador: aArray(porOperador, true),
        carpetaUrl: meta.carpetaUrl
      };
  } catch (e) {
    return { error: e.message };
  }
}

// -----------------------------------------------------------------------------
// Reportes estadísticos descargables (aditivo; no modifica el flujo nativo)
// -----------------------------------------------------------------------------
/** Etiqueta real del formulario para un campo de estado de llamada. */
function convocarReporteCampoEstadoLlamada(meta, especifico) {
  const campos = (meta && meta.campos) || [];
  if (especifico) {
    const hijos = campos.filter(function (c) {
      const etiqueta = convocarEtiquetaCampo(c);
      return convocarEsEtiquetaEstadoLlamada(etiqueta) &&
        /especif|detall|segundo/.test(convocarNormLimpia(etiqueta));
    });
    return hijos.length ? convocarEtiquetaCampo(hijos[0]) : '';
  }
  const principales = campos.filter(function (c) {
    return convocarEsCampoEstadoLlamadaPrincipal(convocarEtiquetaCampo(c));
  });
  if (principales.length) return convocarEtiquetaCampo(principales[0]);
  const amplios = campos.filter(function (c) {
    return convocarEsEtiquetaEstadoLlamada(convocarEtiquetaCampo(c));
  });
  return amplios.length ? convocarEtiquetaCampo(amplios[0]) : 'Estatus_Llamada';
}

/** Dimensiones disponibles: fijas + una por cada pregunta útil del formulario. */
function convocarReporteDimensiones(meta) {
  const salida = [];
  const vistos = {};
  const agregar = function (clave, titulo, campo, permitirRepetido) {
    if (!campo || (!permitirRepetido && vistos[campo])) return;
    vistos[campo] = true;
    salida.push({ clave: clave, titulo: titulo, campo: campo });
  };

  agregar('estado', 'Por Estado', 'Estado');
  agregar('municipio', 'Por Municipio', 'Municipio');
  agregar('parroquia', 'Por Parroquia', 'Parroquia');
  agregar('entidad', 'Por Entidad / Comuna', 'Entidad / Comuna');
  agregar('codigoCom', 'Por CODIGO_COM', 'CODIGO_COM');
  agregar('operador', 'Por Operador', 'Operador');
  agregar('estatus', 'Por estatus derivado', '_estatus');
  agregar('balance', 'Balance Exitosa / Fallida', '_estatus', true);
  agregar('estadoLlamada', 'Por ESTADO DE LA LLAMADA',
    convocarReporteCampoEstadoLlamada(meta, false));
  agregar('estadoLlamadaEspecifico', 'Por ESTADO DE LA LLAMADA ESPECÍFICO',
    convocarReporteCampoEstadoLlamada(meta, true));
  agregar('fechaConvocatoria', 'Por fecha de la convocatoria', 'Fecha_Convocatoria');
  agregar('fechaGestion', 'Por fecha de gestión', 'Fecha_Hora_Gestion');

  (meta && meta.campos || []).forEach(function (campo, i) {
    const etiqueta = convocarEtiquetaCampo(campo);
    if (!etiqueta || campo.tipo === 'guion') return;
    if (convocarEsCampoInterno(campo, (meta && meta.secciones) || [])) return;
    agregar('campo_' + i, 'Por ' + etiqueta, etiqueta);
  });
  return salida;
}

function convocarReporteClave(valor) {
  return convocarNormLimpia(valor).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'sin_dato';
}

function convocarReporteValor(fila, campo) {
  if (!campo) return '';
  const v = (fila || {})[campo];
  return v == null || String(v).trim() === '' ? '(sin dato)' : String(v).trim();
}

function convocarReporteMezclar(principal, respaldo) {
  const salida = {};
  Object.keys(respaldo || {}).forEach(function (k) { salida[k] = respaldo[k]; });
  Object.keys(principal || {}).forEach(function (k) {
    if (principal[k] !== undefined && principal[k] !== null && String(principal[k]).trim() !== '') {
      salida[k] = principal[k];
    }
  });
  return salida;
}

/** Construye la base de análisis: última gestión por registro o todas las llamadas. */
function convocarReporteBaseDatos(nombre, usuario, filtros, opciones, meta, direct, gestiones) {
  const ultimas = convocarIndiceUltimasGestiones(gestiones);
  // Conteo real de llamadas por registro: la columna `Intentos` es acumulativa
  // y no puede usarse cuando se filtra por operador, estado o fecha.
  const intentos = convocarMapaLlamadasPorRegistro(gestiones);
  const porId = {};
  (direct.rows || []).forEach(function (r, i) {
    const id = convocarIdNorm(r._id) || ('__DIR__' + i);
    porId[id] = r;
  });

  let base = [];
  if (opciones.base === 'todas') {
    const vistos = {};
    base = (gestiones || []).map(function (g, i) {
      const id = convocarIdNorm(g['ID_Registro_Directorio']) ||
        ('__G__' + (g['ID_Gestion'] || ('__F__' + i)));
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
    // Los registros sin llamadas también son parte del universo analizado.
    // Se agregan con 0 llamadas para que el cuadre no dependa de filtros.
    Object.keys(porId).forEach(function (id) {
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
    const usados = {};
    (direct.rows || []).forEach(function (r, i) {
      const id = convocarIdNorm(r._id) || ('__DIR__' + i);
      const normalizado = convocarRegistroParaFicha(r, direct.headers);
      const g = ultimas[id];
      const fila = convocarReporteMezclar(g || {}, normalizado);
      fila._id = id;
      fila._intentos = intentos[id] || (g ? 1 : 0);
      fila._estatus = g ? (convocarEstatusCanonico(g['Estatus_Llamada']) || 'Pendiente') : 'Sin gestionar';
      fila._ultima = !!g;
      fila._soloGestion = false;
      usados[id] = true;
      base.push(fila);
    });
    Object.keys(ultimas).forEach(function (id) {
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
  return convocarFiltrarGestionesLista(base, meta, usuario, filtros);
}

function convocarReporteMetricas() {
  return {
    registros: 0, llamadas: 0, contactosEfectivos: 0, exitosa: 0,
    pendiente: 0, fallida: 0, sinGestionar: 0, conInformacionCompleta: 0
  };
}

/** Agrupa una base por una dimensión y calcula el balance Exitosa/Fallida. */
function convocarReporteAgrupar(base, dimension, camposInfo) {
  const grupos = {};
  (base || []).forEach(function (fila) {
    const nombre = convocarReporteValor(fila, dimension.campo);
    const clave = convocarReporteClave(nombre);
    if (!grupos[clave]) grupos[clave] = { nombre: nombre, metricas: convocarReporteMetricas() };
    const m = grupos[clave].metricas;
    m.registros++;
    m.llamadas += fila._intentos == null ? 1 : convocarNumeroEntero(fila._intentos);

    const estatus = convocarEstatusCanonico(fila._estatus || fila['Estatus_Llamada']) ||
      (fila._estatus || '');
    if (fila._estatus === 'Sin gestionar' || !estatus) {
      m.sinGestionar++;
    } else if (convocarEstatusEsExitosa(estatus)) {
      m.exitosa++;
      m.contactosEfectivos++;
    } else if (convocarEstatusEsPendiente(estatus)) {
      m.pendiente++;
      m.contactosEfectivos++;
    } else if (convocarEstatusEsFallida(estatus)) {
      m.fallida++;
    } else {
      m.sinGestionar++;
    }

    const paraInfo = Object.assign({}, fila, { 'Estatus_Llamada': estatus });
    if (convocarGestionTieneInfoCompleta(paraInfo, camposInfo)) m.conInformacionCompleta++;
  });

  const columnas = [
    'Categoría', 'Registros', 'Llamadas', 'Contactos efectivos', 'Exitosa',
    'Pendiente', 'Fallida', 'Sin gestionar', 'Con información completa',
    'Balance Exitosa-Fallida', '% efectividad', '% éxito', '% fallida'
  ];
  const filas = Object.keys(grupos).map(function (clave) {
    const g = grupos[clave];
    const m = g.metricas;
    const pct = function (n) { return m.registros ? Math.round((n / m.registros) * 100) : 0; };
    return [
      g.nombre, m.registros, m.llamadas, m.contactosEfectivos, m.exitosa,
      m.pendiente, m.fallida, m.sinGestionar, m.conInformacionCompleta,
      m.exitosa - m.fallida, pct(m.contactosEfectivos), pct(m.exitosa), pct(m.fallida)
    ];
  }).sort(function (a, b) {
    return (b[1] - a[1]) || (b[4] - a[4]) || String(a[0]).localeCompare(String(b[0]));
  });

  // Fila TOTAL: garantiza que cualquier sección pueda cuadrar contra el resumen.
  const total = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  filas.forEach(function (f) {
    // Columnas 1..9: registros, llamadas, contactos, exitosa, pendiente,
    // fallida, sin gestionar, con información completa y balance.
    for (let i = 1; i <= 9; i++) total[i - 1] += convocarNumeroEntero(f[i]);
  });
  const pctTotal = function (n) { return total[0] ? Math.round((n / total[0]) * 100) : 0; };
  filas.push([
    'TOTAL', total[0], total[1], total[2], total[3], total[4], total[5],
    total[6], total[7], total[8], pctTotal(total[2]), pctTotal(total[3]), pctTotal(total[4])
  ]);

  return { clave: dimension.clave, titulo: dimension.titulo, columnas: columnas, filas: filas };
}

/** CSV seguro para Excel: BOM, CRLF, comillas dobles y prevención de fórmulas. */
function convocarReporteCsvCelda(valor) {
  let s = valor == null ? '' : String(valor);
  if (/^[=+@\t\r]/.test(s) || (/^-/.test(s) && !/^-\d/.test(s))) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}

function convocarReporteCsvFila(celdas) {
  return (celdas || []).map(convocarReporteCsvCelda).join(',') + '\r\n';
}

function convocarReporteCsv(resumen, secciones, meta, filtros, opciones) {
  const zona = Session.getScriptTimeZone();
  const ahora = Utilities.formatDate(new Date(), zona, 'yyyy-MM-dd HH:mm:ss');
  let csv = '\uFEFF';
  csv += convocarReporteCsvFila(['BRIANA · REPORTE ESTADÍSTICO DE CONVOCATORIA']);
  csv += convocarReporteCsvFila(['Campaña', meta.nombre || '']);
  csv += convocarReporteCsvFila(['Generado', ahora]);
  csv += convocarReporteCsvFila(['Base', opciones.base === 'todas' ? 'Todas las gestiones' : 'Último estado por registro']);
  csv += convocarReporteCsvFila(['Filtros', [
    'Estado=' + ((filtros || {}).estado || '(todos)'),
    'Municipio=' + ((filtros || {}).municipio || '(todos)'),
    'Estatus=' + ((filtros || {}).estatus || '(todos)'),
    'Texto=' + ((filtros || {}).texto || '(ninguno)')
  ].join(' | ')]);
  csv += convocarReporteCsvFila([]);
  csv += convocarReporteCsvFila(['RESUMEN GENERAL']);
  csv += convocarReporteCsvFila(['Indicador', 'Valor']);
  const validacionCsv = convocarReporteValidar(resumen, secciones);
  [
    ['Unidades analizadas', resumen.unidadesAnalizadas],
    ['Registros en universo filtrado', resumen.totalRegistros],
    ['Registros gestionados', resumen.gestionados],
    ['Sin gestionar', resumen.sinGestionar],
    ['Llamadas registradas', resumen.llamadasRealizadas],
    ['Llamadas por registro', resumen.llamadasPorRegistro],
    ['Contactos efectivos', resumen.contactosEfectivos],
    ['Exitosa', resumen.confirmadas],
    ['Pendiente', resumen.pendientes],
    ['Fallida', resumen.fallidas],
    ['Con información completa', resumen.conInformacionCompleta],
    ['Balance Exitosa-Fallida', resumen.balance],
    ['% efectividad', resumen.tasaEfectividad],
    ['% éxito', resumen.tasaExito],
    ['% fallida', resumen.tasaFallida],
    ['Meta', resumen.meta],
    ['% avance', resumen.avance],
    ['Suma campo configurable', resumen.sumaCampo],
    ['Validación interna', validacionCsv.ok ? 'OK' : ('REVISAR: ' + validacionCsv.errores.join(', '))]
  ].forEach(function (fila) { csv += convocarReporteCsvFila(fila); });
  (Array.isArray(resumen.kpis) ? resumen.kpis : []).forEach(function (k) {
    csv += convocarReporteCsvFila(['KPI: ' + k.label, k.valor]);
    csv += convocarReporteCsvFila(['Meta: ' + k.label, k.meta]);
    csv += convocarReporteCsvFila(['Avance: ' + k.label, k.avance + '%']);
  });
  csv += convocarReporteCsvFila([]);
  (secciones || []).forEach(function (seccion) {
    csv += convocarReporteCsvFila([seccion.titulo]);
    csv += convocarReporteCsvFila(seccion.columnas);
    (seccion.filas || []).forEach(function (fila) { csv += convocarReporteCsvFila(fila); });
    csv += convocarReporteCsvFila([]);
  });
  return csv;
}

function convocarReporteColumnasDatos(meta, direct) {
  const columnas = [];
  const agregar = function (h) {
    const nombre = String(h == null ? '' : h).trim();
    if (nombre && columnas.indexOf(nombre) === -1) columnas.push(nombre);
  };
  CONV_BASE_HEADERS.forEach(agregar);
  ((meta && meta.headers) || []).forEach(agregar);
  ((direct && direct.headers) || []).forEach(agregar);
  ['Estatus_Canonico', 'Intentos_Calculados', 'Es_Ultima_Gestion', 'Origen_Fila'].forEach(agregar);
  return columnas;
}

function convocarReporteDatosCsv(base, columnas) {
  let csv = '\uFEFF';
  csv += convocarReporteCsvFila(columnas);
  (base || []).forEach(function (filaOriginal) {
    const fila = {};
    columnas.forEach(function (c) { fila[c] = filaOriginal[c]; });
    fila['Estatus_Canonico'] = filaOriginal._estatus || '';
    fila['Intentos_Calculados'] = convocarNumeroEntero(filaOriginal._intentos);
    fila['Es_Ultima_Gestion'] = filaOriginal._ultima ? 'SI' : 'NO';
    fila['Origen_Fila'] = filaOriginal._soloGestion
      ? 'Solo gestiones'
      : (filaOriginal._ultima ? 'Directorio + gestiones' : 'Solo directorio');
    csv += convocarReporteCsvFila(columnas.map(function (c) { return fila[c]; }));
  });
  return csv;
}

/** Verificaciones internas: el parte no se entrega si alguna no cuadra. */
function convocarReporteValidar(resumen, secciones) {
  const r = resumen || {};
  const porEstado = (secciones || []).find(function (s) { return s.clave === 'estado'; });
  const totalFila = porEstado && porEstado.filas
    ? porEstado.filas.find(function (f) { return String(f[0]) === 'TOTAL'; })
    : null;
  const sumaEstatus = (r.confirmadas || 0) + (r.pendientes || 0) +
    (r.fallidas || 0) + (r.sinGestionar || 0);
  // En base "todas" el universo = llamadas + registros sin gestionar.
  // En "vigente" el universo = un registro por fila filtrada del directorio.
  const baseCount = r.unidadesAnalizadas || (r.base === 'todas'
    ? (r.llamadasRealizadas || 0) + (r.sinGestionar || 0)
    : (r.totalRegistros || 0));
  const checks = [
    {
      nombre: r.base === 'todas' ? 'Estatus contra universo (llamadas + sin gestionar)' : 'Estatus contra universo',
      esperado: baseCount,
      obtenido: sumaEstatus,
      ok: sumaEstatus === baseCount
    },
    {
      nombre: 'Contactos efectivos',
      esperado: (r.confirmadas || 0) + (r.pendientes || 0),
      obtenido: r.contactosEfectivos || 0,
      ok: (r.contactosEfectivos || 0) === (r.confirmadas || 0) + (r.pendientes || 0)
    },
    {
      nombre: 'Balance Exitosa-Fallida',
      esperado: (r.confirmadas || 0) - (r.fallidas || 0),
      obtenido: r.balance || 0,
      ok: (r.balance || 0) === (r.confirmadas || 0) - (r.fallidas || 0)
    },
    {
      nombre: r.base === 'todas' ? 'Unidades por Estado (llamadas + sin gestionar)' : 'Registros por Estado',
      esperado: baseCount,
      obtenido: totalFila ? convocarNumeroEntero(totalFila[1]) : 0,
      ok: !!totalFila && convocarNumeroEntero(totalFila[1]) === baseCount
    },
    {
      nombre: 'Llamadas por Estado',
      esperado: r.llamadasRealizadas || 0,
      obtenido: totalFila ? convocarNumeroEntero(totalFila[2]) : 0,
      ok: !!totalFila && convocarNumeroEntero(totalFila[2]) === (r.llamadasRealizadas || 0)
    }
  ];
  return {
    ok: checks.every(function (c) { return c.ok; }),
    checks: checks,
    errores: checks.filter(function (c) { return !c.ok; }).map(function (c) { return c.nombre; })
  };
}

/** Arma el paquete completo que consume el modal de reportes. */
function convocarObtenerReporteEstadistico(nombre, usuario, filtros, opciones) {
  try {
    convocarExigirAdmin(usuario);
    const meta = convocarObtenerMeta(nombre);
    if (!meta) return { ok: false, error: 'Campaña no configurada' };
    filtros = filtros || {};
    opciones = opciones || {};
    const baseTipo = opciones.base === 'todas' ? 'todas' : 'vigente';
    const direct = convocarLeerDirectorio(nombre);
    const gestiones = convocarLeerGestiones(nombre);
    const resumen = convocarCalcularKPIs(
      meta, direct, gestiones, usuario, filtros, { base: baseTipo }
    );
    const camposInfo = convocarLabelsInfoCompleta(
      convocarCamposInfoCompleta(meta.campos || [], meta.secciones || [], meta.camposInfoCompleta),
      meta.campos || []
    );
    const base = convocarReporteBaseDatos(
      nombre, usuario, filtros, { base: baseTipo }, meta, direct, gestiones
    );
    const secciones = convocarReporteDimensiones(meta).map(function (dim) {
      return convocarReporteAgrupar(base, dim, camposInfo);
    });
    const validacion = convocarReporteValidar(resumen, secciones);
    return {
      ok: true,
      campana: nombre,
      generado: Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss'),
      base: baseTipo,
      totalFilas: base.length,
      resumen: resumen,
      secciones: secciones,
      validacion: validacion,
      columnasDatos: convocarReporteColumnasDatos(meta, direct)
    };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

/** Genera el CSV solicitado. tipo = 'estadisticas' | 'datos'. */
function convocarDescargarReporteCSV(nombre, usuario, filtros, opciones, tipo) {
  try {
    convocarExigirAdmin(usuario);
    const meta = convocarObtenerMeta(nombre);
    if (!meta) return { ok: false, error: 'Campaña no configurada' };
    filtros = filtros || {};
    opciones = opciones || {};
    const baseTipo = opciones.base === 'todas' ? 'todas' : 'vigente';
    const direct = convocarLeerDirectorio(nombre);
    const gestiones = convocarLeerGestiones(nombre);
    const paquete = convocarObtenerReporteEstadistico(nombre, usuario, filtros, { base: baseTipo });
    if (!paquete.ok) return paquete;

    let contenido;
    let sufijo;
    if (tipo === 'datos') {
      const base = convocarReporteBaseDatos(
        nombre, usuario, filtros, { base: baseTipo }, meta, direct, gestiones
      );
      contenido = convocarReporteDatosCsv(base, convocarReporteColumnasDatos(meta, direct));
      sufijo = 'DATOS';
    } else {
      contenido = convocarReporteCsv(paquete.resumen, paquete.secciones, meta, filtros, { base: baseTipo });
      sufijo = 'ESTADISTICAS';
    }
    const sello = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd_HHmm');
    return {
      ok: true,
      tipo: tipo === 'datos' ? 'datos' : 'estadisticas',
      nombreArchivo: convocarSanitizar(nombre) + '_' + sufijo + '_' + baseTipo + '_' + sello + '.csv',
      contenido: contenido
    };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

/** Escritura por bloques para no exceder límites de setValues. */
function convocarExcelEscribir(hoja, matriz, ancho) {
  const datos = (matriz || []).map(function (fila) {
    const f = (fila || []).slice();
    while (f.length < ancho) f.push('');
    return f.slice(0, ancho);
  });
  if (!datos.length) return;
  const bloque = 400;
  for (let i = 0; i < datos.length; i += bloque) {
    const parte = datos.slice(i, i + bloque);
    hoja.getRange(i + 1, 1, parte.length, ancho).setValues(parte);
  }
  try {
    hoja.setFrozenRows(1);
    hoja.getRange(1, 1, 1, ancho).setFontWeight('bold')
      .setBackground('#1F4E78').setFontColor('#FFFFFF');
    hoja.autoResizeColumns(1, ancho);
  } catch (e) { /* formato es decorativo; no bloquea la exportación */ }
}

function convocarExcelMatrizResumen(paquete) {
  const r = paquete.resumen || {};
  const filas = [
    ['BRIANA · PARTE ESTADÍSTICO DE CONVOCATORIA'],
    ['Campaña', paquete.campana || ''],
    ['Generado', paquete.generado || ''],
    ['Base', paquete.base === 'todas' ? 'Todas las gestiones' : 'Último estado por registro'],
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
    ['VALIDACIÓN INTERNA', (paquete.validacion && paquete.validacion.ok) ? 'OK' : 'REVISAR']
  ];
  ((paquete.validacion && paquete.validacion.checks) || []).forEach(function (c) {
    filas.push([c.nombre, c.esperado, c.obtenido, c.ok ? 'OK' : 'REVISAR']);
  });
  (Array.isArray(r.kpis) ? r.kpis : []).forEach(function (k) {
    filas.push(['KPI: ' + k.label, k.valor, k.meta, k.avance]);
  });
  return filas;
}

function convocarExcelMatrizPortada(paquete) {
  return [
    ['BRIANA · PARTE ESTADÍSTICO DE CONVOCATORIA'],
    ['Campaña', paquete.campana || ''],
    ['Generado', paquete.generado || ''],
    ['Base', paquete.base === 'todas' ? 'Todas las gestiones + sin gestionar' : 'Último estado por registro'],
    ['Unidades analizadas', (paquete.resumen || {}).unidadesAnalizadas || 0],
    ['Validación interna', (paquete.validacion && paquete.validacion.ok) ? 'OK' : 'REVISAR'],
    [],
    ['SECCIÓN', 'CONTENIDO'],
    ['RESUMEN', 'Indicadores generales, tasas, meta y KPIs configurables.'],
    ['ESTADISTICAS', 'Desglose por Estado, Municipio, Operador, estatus y fechas.'],
    ['DATOS_CRUDOS', 'Una fila por llamada, con estatus canónico y banderas de auditoría.'],
    ['CONTROL', 'Cuadres automáticos y definiciones del parte.'],
    ['PARTE_ESTADISTICO', 'Narrativa ejecutiva lista para copiar en el informe.'],
    ['PARAMETROS', 'Filtros, base, meta, campos y KPIs usados en la generación.'],
    ['GLOSARIO', 'Mapa de columnas y reglas de conteo.']
  ];
}

function convocarExcelMatrizParte(paquete) {
  const r = paquete.resumen || {};
  const baseTxt = paquete.base === 'todas' ? 'todas las gestiones' : 'último estado por registro';
  const texto = 'Campaña ' + (paquete.campana || '') + '. Generado: ' + (paquete.generado || '') +
    '. Base: ' + baseTxt + '. Se analizaron ' + (r.unidadesAnalizadas || 0) +
    ' unidades, correspondientes a ' + (r.llamadasRealizadas || 0) + ' llamadas y ' +
    (r.sinGestionar || 0) + ' registros sin gestionar. Contactos efectivos: ' +
    (r.contactosEfectivos || 0) + ' (' + (r.tasaEfectividad || 0) + '%). Exitosa: ' +
    (r.confirmadas || 0) + '; Pendiente: ' + (r.pendientes || 0) + '; Fallida: ' +
    (r.fallidas || 0) + '. Con información completa: ' + (r.conInformacionCompleta || 0) +
    '. Balance Exitosa-Fallida: ' + (r.balance || 0) + '. Avance sobre meta: ' +
    (r.avance || 0) + '%. Control interno: ' +
    ((paquete.validacion && paquete.validacion.ok) ? 'OK.' : 'REVISAR.');
  return [
    ['PARTE ESTADÍSTICO · TEXTO EJECUTIVO'],
    ['Narrativa', texto],
    [],
    ['Nota', 'Las cifras salen del mismo paquete validado que RESUMEN y CONTROL. No hay datos de muestra.']
  ];
}

function convocarExcelMatrizGlosario() {
  return [
    ['COLUMNA', 'CAMPO', 'REGLA'],
    ['ID_Gestion', 'ID_Gestion', 'Una fila = una llamada.'],
    ['ID_Registro_Directorio', 'ID_Registro_Directorio', 'Enlace con el directorio.'],
    ['Estatus_Canonico', 'Estatus_Canonico', 'Pendiente / Exitosa / Fallida / Sin gestionar.'],
    ['Intentos_Calculados', 'Intentos_Calculados', 'Llamadas reales de la fila; nunca se suma el campo acumulativo Intentos con filtros.'],
    ['Es_Ultima_Gestion', 'Es_Ultima_Gestion', 'SI identifica el estado vigente del registro.'],
    ['Origen_Fila', 'Origen_Fila', 'Directorio + gestiones / solo gestiones / solo directorio.'],
    ['Tiene_Info_Completa', 'Tiene_Info_Completa', 'SI solo si es Exitosa y los campos reales configurados están llenos.'],
    ['Contacto efectivo', 'Exitosa + Pendiente', 'El Pendiente conserva agenda y NO se convierte en Exitosa.'],
    ['Base todas', 'Unidades analizadas', 'Llamadas + registros sin gestionar.'],
    ['Base vigente', 'Unidades analizadas', 'Un registro por fila filtrada del directorio.']
  ];
}

/** Exporta el libro temporal a bytes XLSX con varias rutas de respaldo. */
function convocarExcelBytesLibro(libro) {
  const id = libro.getId();
  const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  let ultimo = 'sin respuesta';
  try {
    const respuesta = UrlFetchApp.fetch(
      'https://docs.google.com/spreadsheets/d/' + id + '/export?format=xlsx',
      { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true }
    );
    if (respuesta.getResponseCode() === 200) return respuesta.getBlob().getBytes();
    ultimo = 'HTTP ' + respuesta.getResponseCode();
  } catch (e) {
    ultimo = e.message;
  }
  try {
    if (typeof Drive !== 'undefined' && Drive.Files && Drive.Files.export) {
      return Drive.Files.export(id, mime).getBytes();
    }
  } catch (e) {
    ultimo = e.message;
  }
  try {
    const blob = DriveApp.getFileById(id).getBlob();
    try { return blob.getAs(mime).getBytes(); } catch (e) { return blob.getBytes(); }
  } catch (e) {
    ultimo = e.message;
  }
  throw new Error('No se pudo exportar el XLSX (' + ultimo + ').');
}

/** Genera un XLSX real desde el modal de reportes. Solo admin/analista. */
function convocarDescargarReporteExcel(nombre, usuario, filtros, opciones) {
  try {
    convocarExigirAdmin(usuario);
    const meta = convocarObtenerMeta(nombre);
    if (!meta) return { ok: false, error: 'Campaña no configurada' };
    filtros = filtros || {};
    opciones = opciones || {};
    const baseTipo = opciones.base === 'todas' ? 'todas' : 'vigente';
    const paquete = convocarObtenerReporteEstadistico(nombre, usuario, filtros, { base: baseTipo });
    if (!paquete.ok) return paquete;

    const direct = convocarLeerDirectorio(nombre);
    const gestiones = convocarLeerGestiones(nombre);
    const base = convocarReporteBaseDatos(
      nombre, usuario, filtros, { base: baseTipo }, meta, direct, gestiones
    );
    const camposInfo = convocarLabelsInfoCompleta(
      convocarCamposInfoCompleta(meta.campos || [], meta.secciones || [], meta.camposInfoCompleta),
      meta.campos || []
    );

    const sello = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd_HHmm');
    const libro = SpreadsheetApp.create('Briana_' + convocarSanitizar(nombre) + '_' + sello);

    const hojaPortada = libro.getSheets()[0];
    hojaPortada.setName('PORTADA');
    convocarExcelEscribir(hojaPortada, convocarExcelMatrizPortada(paquete), 2);

    const hojaResumen = libro.insertSheet('RESUMEN');
    convocarExcelEscribir(hojaResumen, convocarExcelMatrizResumen(paquete), 4);

    const matrizStats = [['SECCIÓN', 'Categoría', 'Registros', 'Llamadas', 'Contactos efectivos',
      'Exitosa', 'Pendiente', 'Fallida', 'Sin gestionar', 'Con información completa',
      'Balance', '% efectividad', '% éxito', '% fallida']];
    (paquete.secciones || []).forEach(function (sec) {
      (sec.filas || []).forEach(function (f, i) {
        matrizStats.push([i === 0 ? sec.titulo : '', f[0], f[1], f[2], f[3], f[4], f[5],
          f[6], f[7], f[8], f[9], f[10], f[11], f[12]]);
      });
      matrizStats.push([]);
    });
    const hojaStats = libro.insertSheet('ESTADISTICAS');
    convocarExcelEscribir(hojaStats, matrizStats, 14);

    const columnas = (paquete.columnasDatos || []).slice();
    if (columnas.indexOf('Tiene_Info_Completa') === -1) columnas.push('Tiene_Info_Completa');
    const matrizDatos = [columnas];
    base.forEach(function (filaOriginal) {
      const estatus = filaOriginal._estatus || '';
      const fila = columnas.map(function (c) {
        if (c === 'Tiene_Info_Completa') {
          const paraInfo = Object.assign({}, filaOriginal, { 'Estatus_Llamada': estatus });
          return convocarGestionTieneInfoCompleta(paraInfo, camposInfo) ? 'SI' : 'NO';
        }
        if (c === 'Estatus_Canonico') return estatus;
        if (c === 'Intentos_Calculados') {
          return filaOriginal._intentos == null ? 1 : convocarNumeroEntero(filaOriginal._intentos);
        }
        if (c === 'Es_Ultima_Gestion') return filaOriginal._ultima ? 'SI' : 'NO';
        if (c === 'Origen_Fila') {
          return filaOriginal._soloGestion
            ? 'Solo gestiones'
            : (filaOriginal._ultima ? 'Directorio + gestiones' : 'Solo directorio');
        }
        return filaOriginal[c] != null ? filaOriginal[c] : '';
      });
      matrizDatos.push(fila);
    });
    const hojaDatos = libro.insertSheet('DATOS_CRUDOS');
    convocarExcelEscribir(hojaDatos, matrizDatos, columnas.length);

    const matrizControl = [
      ['VALIDACIÓN', 'ESPERADO', 'OBTENIDO', 'RESULTADO'],
      ['Unidades = Exitosa + Pendiente + Fallida + Sin gestionar',
        paquete.resumen.unidadesAnalizadas,
        (paquete.resumen.confirmadas || 0) + (paquete.resumen.pendientes || 0) +
        (paquete.resumen.fallidas || 0) + (paquete.resumen.sinGestionar || 0),
        paquete.validacion.ok ? 'OK' : 'REVISAR'],
      ['Base utilizada', paquete.base, paquete.base, 'OK'],
      ['Filtros aplicados', JSON.stringify(filtros), JSON.stringify(filtros), 'INFO']
    ];
    ((paquete.validacion && paquete.validacion.checks) || []).forEach(function (c) {
      matrizControl.push([c.nombre, c.esperado, c.obtenido, c.ok ? 'OK' : 'REVISAR']);
    });
    matrizControl.push([]);
    matrizControl.push(['DEFINICIÓN', 'VALOR']);
    matrizControl.push(['Contacto efectivo', 'Exitosa + Pendiente']);
    matrizControl.push(['Exitosa', 'Información completa del formulario']);
    matrizControl.push(['Pendiente', 'Contestó pero falta información; conserva agenda']);
    matrizControl.push(['Fallida', 'No participa / no contesta / rechazo']);
    matrizControl.push(['Llamada', 'Una fila de Gestiones = una llamada']);
    const hojaControl = libro.insertSheet('CONTROL');
    convocarExcelEscribir(hojaControl, matrizControl, 4);

    const hojaParte = libro.insertSheet('PARTE_ESTADISTICO');
    convocarExcelEscribir(hojaParte, convocarExcelMatrizParte(paquete), 2);

    const matrizParametros = [
      ['PARÁMETRO', 'VALOR'],
      ['Campaña', nombre],
      ['Generado', paquete.generado],
      ['Base', baseTipo],
      ['Meta general', paquete.resumen.meta || 0],
      ['Campo de suma', paquete.resumen.campoSuma || ''],
      ['Campos de información completa', (camposInfo || []).join(' | ')],
      ['KPIs configurados', JSON.stringify(paquete.resumen.kpis || [])],
      ['Filtros', JSON.stringify(filtros)]
    ];
    const hojaParametros = libro.insertSheet('PARAMETROS');
    convocarExcelEscribir(hojaParametros, matrizParametros, 2);

    const hojaGlosario = libro.insertSheet('GLOSARIO');
    convocarExcelEscribir(hojaGlosario, convocarExcelMatrizGlosario(), 3);

    let bytes;
    try {
      SpreadsheetApp.flush();
      bytes = convocarExcelBytesLibro(libro);
    } finally {
      try { DriveApp.getFileById(libro.getId()).setTrashed(true); } catch (e) { /* limpieza */ }
    }
    const base64 = Utilities.base64Encode(bytes);

    return {
      ok: true,
      nombreArchivo: convocarSanitizar(nombre) + '_PARTE_ESTADISTICO_' + baseTipo + '_' + sello + '.xlsx',
      mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      contenidoBase64: base64,
      validacion: paquete.validacion
    };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

/** Utilidad de diagnóstico: devuelve la URL de la carpeta de la campaña solo a admin/analista. */
function convocarObtenerCarpetaUrl(nombre, usuario) {
  if (!convocarEsAdmin(usuario)) return '';
  const meta = convocarObtenerMeta(nombre);
  return meta ? meta.carpetaUrl : '';
}
