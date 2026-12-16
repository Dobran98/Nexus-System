
// ─── MONITOR SILENCIOSO DE ERRORES HACIA NEXUS ───
(function() {
  if (window.__orianaErrHook) return;
  window.__orianaErrHook = true;
  function reportToNexus(actionTrigger, message, stack) {
    try {
      if (!message || String(message).includes('ResizeObserver')) return;
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({
          type: 'NEXUS_REPORT_ERROR',
          module: 'oriana',
          route: '/oriana',
          actionTrigger: actionTrigger,
          message: String(message),
          stack: stack ? String(stack) : '',
          severity: 'error'
        }, window.location.origin);
      }
    } catch (_) {}
  }
  window.addEventListener('error', function(e) {
    reportToNexus('ORIANA:JS:' + (e.lineno || 0), e.message || (e.error && e.error.message), e.error && e.error.stack);
  });
  window.addEventListener('unhandledrejection', function(e) {
    var r = e.reason;
    reportToNexus('ORIANA:Promise', (r && (r.message || r.error)) || String(r || 'Promesa rechazada'), r && r.stack);
  });
})();

// ─── GATE DE IDENTIDAD NEXUS SSO ───
window.mostrarTarjetaIngresoOriana = function(userData) {
  window._ssoUserTemp = userData;
  const card = document.querySelector('.login-card');
  if (!card) return;
  
  const initials = (userData.name || 'U').split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();
  card.innerHTML = `
    <div class="login-logo" style="margin-bottom:4px; font-size:24px; font-weight:900; letter-spacing:1px; color:#3b82f6;">ORIANA</div>
    <p class="login-subtitle" style="margin-bottom:20px; font-size:12px; color:#94a3b8;">Command Center · Intranet Nexus</p>
    
    <div style="background: rgba(15, 23, 42, 0.7); border: 1px solid rgba(59, 130, 246, 0.3); border-radius: 20px; padding: 22px; text-align: center; margin-bottom: 22px; backdrop-blur: 10px;">
      <div style="width: 58px; height: 58px; border-radius: 50%; background: linear-gradient(135deg, #2563eb, #4f46e5); color: white; display: flex; align-items: center; justify-content: center; font-size: 20px; font-weight: 800; margin: 0 auto 12px auto; box-shadow: 0 4px 18px rgba(37,99,235,0.45); border: 2px solid rgba(255,255,255,0.15);">
        ${initials}
      </div>
      <div style="display: inline-flex; align-items: center; gap: 5px; padding: 3px 12px; border-radius: 9999px; background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.3); color: #34d399; font-size: 11px; font-weight: 600; margin-bottom: 10px;">
        <span style="display:inline-block; width:6px; height:6px; border-radius:50%; background:#10b981;"></span>
        Sesión Nexus Conectada
      </div>
      <h3 style="color: #ffffff; font-size: 19px; font-weight: 800; margin: 0 0 5px 0;">${userData.name}</h3>
      <p style="color: #94a3b8; font-size: 12px; margin: 0;">${userData.role || 'Operador'} · <span style="color:#60a5fa;">${userData.email}</span></p>
    </div>

    <button class="btn btn-primary btn-lg" onclick="window.confirmarIngresoOriana()" style="width: 100%; display: flex; align-items: center; justify-content: center; gap: 8px; padding: 14px; font-weight: 700; border-radius: 14px; background: linear-gradient(135deg, #2563eb, #3b82f6); box-shadow: 0 4px 14px rgba(37,99,235,0.35); cursor: pointer; transition: transform 0.2s;">
      <span>Ingresar a Oriana</span>
      <span class="material-symbols-outlined" style="font-size: 20px;">arrow_forward</span>
    </button>
  `;
};

function classifyOrianaRole(rawRol, ssoMeta) {
  const rolUp = String(rawRol || '').toUpperCase().trim();
  const isSuper = Boolean(
    ssoMeta?.isFounder ||
    ssoMeta?.isFundadorDev ||
    ssoMeta?.isSuperAdmin ||
    ssoMeta?.isAdmin ||
    rolUp.includes('FUNDADOR') ||
    rolUp.includes('SUPER') ||
    rolUp.includes('DEV') ||
    rolUp.includes('ADMIN') ||
    rolUp.includes('COORDINADOR')
  );
  const isAdmin = Boolean(isSuper || rolUp.includes('SUPERVISOR'));
  const isPureAnalyst = !isAdmin && rolUp.includes('ANALISTA') && !rolUp.includes('OPERADOR');
  const ruleKey = isAdmin ? 'ADMIN' : (isPureAnalyst ? 'ANALISTA' : 'OPERADOR');
  return { rolUp, isSuper, isAdmin, isPureAnalyst, ruleKey };
}

window.confirmarIngresoOriana = function() {
  if (!window._ssoUserTemp) return;
  const u = window._ssoUserTemp;
  const roleInfo = classifyOrianaRole(u.role, u);
  const areaId = roleInfo.isAdmin ? 'ADMIN' : (u.areas?.[0] || 'GENERAL');
  completarSesion({
    usuario: u.username,
    nombre: u.name,
    rol: u.role || 'Operador',
    turno: u.turno || 'General',
    _ssoMeta: u
  }, areaId);
};

// ─── ESTADO GLOBAL ──────────────────────────────────────────────────────────
  let gConfig          = {};
  let gVariables       = {};          // { MODO: [{ variable, etiqueta, tipo, obligatorio, padre }] }
  let cUser            = {};          // { u, id, n, r, t }
  let tCamps           = [];
  let tVars            = [];          // variables en edición (config)
  let tEmojis          = [];          // [{tipo, nombre, emoji}]
  let tDest            = [];          // [{chatId, frecuencia, activo}]
  let tInd             = [];          // [{indicador, modo}]
  let gMetas           = [];          // [{modo, meta_diaria, variable_objetivo, unidad_label, activo}]
  let gTgTemplates     = {};          // { MODO: templateObj }
  let activeTgTemplate = null;
  let contadorCampanas = 0;

  const VENEZUELA_ESTADOS = [
    'AMAZONAS', 'ANZOÁTEGUI', 'APURE', 'ARAGUA', 'BARINAS', 'BOLÍVAR',
    'CARABOBO', 'COJEDES', 'DELTA AMACURO', 'DISTRITO CAPITAL', 'FALCÓN',
    'GUÁRICO', 'LA GUAIRA', 'LARA', 'MÉRIDA', 'MIRANDA', 'MONAGAS',
    'NUEVA ESPARTA', 'PORTUGUESA', 'SUCRE', 'TÁCHIRA', 'TRUJILLO',
    'YARACUY', 'ZULIA'
  ];

  const DEFAULT_TG_BLOCKS = [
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
    { key: 'detalles', label: 'Municipios / Detalles', emoji: '📝', visible: true }
  ];

  function getTodayVetYmd() {
    try {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Caracas',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(new Date());
    } catch (e) {
      return new Date().toISOString().split('T')[0];
    }
  }

  // Escape HTML para inyectar texto dinámico de forma segura
  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Paginación tablas
  let currPage   = 1, totalP   = 1;
  let currPageAn = 1, totalPAn = 1;

  // Nuevas variables globales para Áreas, Reglas y Temporizador
  let gAreas                = [];
  let gRules                = {};
  let gSuperRules           = { analistasTodos: true, todosModos: false };
  let countdownTimer        = null;
  let countdownSeconds      = 10;
  let reportPendingPayload  = null;

  // ─── PROMISIFIED API WRAPPER (PROXY) ───────────────────────────────────────
  const api = new Proxy({}, {
    get(target, prop) {
      if (typeof google !== 'undefined' && google.script && google.script.run) {
        return function(...args) {
          return new Promise((resolve, reject) => {
            google.script.run
              .withSuccessHandler(resolve)
              .withFailureHandler(reject)
              [prop](...args);
          });
        };
      }
            return async function(...args) {
        try {
          const res = await fetch(`/api/${prop}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ args })
          });
          if (res.status === 401) {
            try {
              if (window.parent && window.parent !== window) {
                window.parent.postMessage({ type: 'NEXUS_SESSION_EXPIRED' }, window.location.origin);
              }
              (window.top || window).location.href = '/login?expired=1';
            } catch (e) {}
            throw new Error('Sesión expirada. Redirigiendo al login...');
          }
          const json = await res.json();
          if (!res.ok) {
            throw new Error(json.message || `Error HTTP ${res.status}`);
          }
          return json;
        } catch (err) {
          console.error(`Error al invocar API ${prop}:`, err);
          throw err;
        }
      };
    }
  });

  // ─── TOAST NOTIFICATIONS SYSTEM ───────────────────────────────────────────
  function showToast(title, message, type = 'info', duration = 4000) {
    let container = document.querySelector('.toast-container');
    if (!container) {
      container = document.createElement('div');
      container.className = 'toast-container';
      document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;

    let iconName = 'info';
    if (type === 'success') iconName = 'check_circle';
    else if (type === 'error') iconName = 'error';
    else if (type === 'warning') iconName = 'warning';

    toast.innerHTML = `
      <div class="toast-icon">
        <span class="material-symbols-outlined">${iconName}</span>
      </div>
      <div class="toast-content">
        <div class="toast-title">${title}</div>
        <div class="toast-message">${message}</div>
      </div>
      <button class="toast-close">
        <span class="material-symbols-outlined">close</span>
      </button>
      <div class="toast-progress">
        <div class="toast-progress-bar"></div>
      </div>
    `;

    container.appendChild(toast);

    setTimeout(() => {
      toast.classList.add('show');
    }, 10);

    const progressBar = toast.querySelector('.toast-progress-bar');
    progressBar.style.transition = `transform ${duration}ms linear`;
    progressBar.style.transform = 'scaleX(0)';

    let dismissTimeout;
    const dismissToast = () => {
      clearTimeout(dismissTimeout);
      toast.classList.remove('show');
      toast.classList.add('hide');
      setTimeout(() => {
        toast.remove();
      }, 400);
    };

    toast.querySelector('.toast-close').addEventListener('click', dismissToast);
    dismissTimeout = setTimeout(dismissToast, duration);
  }

  const toast = {
    success: (msg, title = 'Éxito') => showToast(title, msg, 'success'),
    error: (msg, title = 'Error') => showToast(title, msg, 'error'),
    info: (msg, title = 'Información') => showToast(title, msg, 'info'),
    warning: (msg, title = 'Advertencia') => showToast(title, msg, 'warning')
  };

  // Redirección de alerts nativos al sistema Toast
  window.alert = function(msg) {
    if (!msg) return;
    const lower = msg.toLowerCase();
    if (lower.includes('éxito') || lower.includes('exitosamente') || lower.includes('completado') || lower.includes('guardado')) {
      toast.success(msg);
    } else if (lower.includes('error') || lower.includes('falló') || lower.includes('falta') || lower.includes('incorrecta') || lower.includes('campo') || lower.includes('no hay')) {
      toast.error(msg);
    } else if (lower.includes('advertencia') || lower.includes('cuidado') || lower.includes('retardado') || lower.includes('duplicado') || lower.includes('ya existe') || lower.includes('ocupado')) {
      toast.warning(msg);
    } else {
      toast.info(msg);
    }
  };

  // ─── INICIALIZACIÓN ─────────────────────────────────────────────────────────
  document.addEventListener('DOMContentLoaded', async function () {
    // Tema persistente
    if (localStorage.getItem('t') === 'l') document.body.classList.add('light-mode');

    // Fechas de hoy (hora oficial Venezuela) en todos los date pickers
    const hoy = getTodayVetYmd();
    ['fechaReporte','exp-f1','exp-f2','dash-f1','dash-f2','word-f1','word-f2','semaforo-fecha'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = hoy;
    });

    // Filtros de validación sin fecha preseleccionada
    ['filter-date','filter-date-an'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });

    // Cargar config inicial, áreas y reglas usando promesas
    try {
      gConfig = await api.obtenerConfiguracionVinculada();
      gVariables = await api.obtenerTodasVariables();
      fillS('exp-modo');
      
      // Cargar Áreas y Reglas
      gAreas = await api.obtenerAreas();
      const accessConfig = await api.obtenerReglasAcceso();
      gRules = accessConfig.rules;
      gSuperRules = accessConfig.superRules;
      
      // Nexus Single Sign-On (SSO) Automático — ingreso directo con rol oficial Nexus
      try {
        const ssoRes = await fetch('/api/auth/me?t=' + Date.now());
        const ssoData = await ssoRes.json();
        if (ssoData && ssoData.authenticated && ssoData.user) {
          console.log('[Oriana] Nexus SSO Sesión activa detectada:', ssoData.user.email, ssoData.user.role);
          window._ssoUserTemp = ssoData.user;
          window.confirmarIngresoOriana();
          return;
        }
      } catch (ssoErr) {
        console.warn('[Oriana] Verificación SSO silenciosa:', ssoErr);
      }

      // Si no hay sesión SSO activa, revelar formulario tradicional
      const ssoLoader = document.getElementById('oriana-sso-loader');
      const legacyForm = document.getElementById('oriana-legacy-form');
      if (ssoLoader) ssoLoader.style.display = 'none';
      if (legacyForm) legacyForm.style.display = 'block';
    } catch (e) {
      console.error('Error cargando configuración inicial:', e);
      toast.error('No se pudo cargar la configuración de campañas del servidor.');
    }

    // Asegurar la correcta interacción del checkbox "Trabajé todo el día"
    const chkDoble = document.querySelector('.chk-doble');
    const chkInput = document.getElementById('chk-todoeldia');
    if (chkDoble && chkInput) {
      chkDoble.addEventListener('click', function (e) {
        if (e.target !== chkInput) {
          e.preventDefault(); // Evitar doble evento de navegador en etiquetas
          chkInput.checked = !chkInput.checked;
          chkInput.dispatchEvent(new Event('change'));
        }
      });

      chkInput.addEventListener('change', function () {
        if (chkInput.checked) {
          chkDoble.classList.add('checked');
        } else {
          chkDoble.classList.remove('checked');
        }
      });
    }
  });

  // Auto-mayúsculas en inputs de texto (excepto usuario/contraseña y campos de escritura libre)
  document.addEventListener('input', function (e) {
    if ((e.target.tagName === 'TEXTAREA' ||
        (e.target.tagName === 'INPUT' && e.target.type === 'text')) &&
        !['login-user','login-pass'].includes(e.target.id) &&
        !e.target.classList.contains('free-text')) {
      const s = e.target.selectionStart, f = e.target.selectionEnd;
      e.target.value = e.target.value.toUpperCase();
      e.target.setSelectionRange(s, f);
    }
  });

  // Cerrar multi-selects al hacer clic fuera
  document.addEventListener('click', function (e) {
    if (!e.target.closest('.ms-container')) {
      document.querySelectorAll('.ms-dropdown').forEach(d => d.style.display = 'none');
    }
  });

  // ─── TEMA ───────────────────────────────────────────────────────────────────
  function toggleTheme() {
    document.body.classList.toggle('light-mode');
    localStorage.setItem('t', document.body.classList.contains('light-mode') ? 'l' : 'd');
    toast.info('Tema de visualización actualizado.');
  }

  // ─── NAVEGACIÓN ─────────────────────────────────────────────────────────────
  function navTo(id) {
    document.querySelectorAll('.section-tab,.nav-item').forEach(e => e.classList.remove('active'));
    document.getElementById('tab-' + id).classList.add('active');
    document.getElementById('nav-' + id).classList.add('active');
    if (id === 'validar')       loadTablaValidacion('REGULARES');
    if (id === 'val-analistas') loadTablaValidacion('ANALISTAS');
    if (id === 'dashboard')     loadDashboard();
  }

  // ─── LOGOUT ─────────────────────────────────────────────────────────────────
  function logout() {
    cUser = {}; tCamps = []; currPage = 1; currPageAn = 1;
    contadorCampanas = 0;
    document.getElementById('reportes-container').innerHTML = '';
    ['login-user','login-pass'].forEach(i => document.getElementById(i).value = '');
    document.getElementById('login-area-select').value = '';
    document.getElementById('login-msg').innerText = '';
    document.getElementById('user-role').innerText = '';
    document.getElementById('user-turno').innerText = '';
    document.getElementById('sidebar-name').innerText = '';
    document.getElementById('sidebar-role').innerText = '';
    document.getElementById('sidebar-turno').innerText = '';
    const cbTodoElDia = document.getElementById('chk-todoeldia');
    if (cbTodoElDia) {
      cbTodoElDia.checked = false;
      cbTodoElDia.dispatchEvent(new Event('change'));
    }
    document.querySelectorAll('.admin-only,.super-admin-only').forEach(e => e.classList.add('hidden'));
    document.getElementById('app-main').classList.add('hidden');
    document.getElementById('login-overlay').classList.remove('hidden');

    document.getElementById('login-area-wrapper').classList.add('hidden');
    toast.info('Sesión cerrada correctamente.');
  }

  // ─── LOGIN (con Selección de Área de Trabajo) ─────────────────────────────
  async function doLogin() {
    const u = document.getElementById('login-user').value.trim();
    const p = document.getElementById('login-pass').value.trim();
    if (!u || !p) return mostrarMsgLogin('Ingrese usuario y contraseña.');

    const btn = document.getElementById('btn-login');
    const loader = document.getElementById('loader-login');
    btn.disabled = true; btn.innerText = '...'; loader.style.display = 'block';
    document.getElementById('login-msg').innerText = '';

    try {
      const r = await api.validarUsuario(u, p);
      btn.disabled = false; btn.innerText = 'Ingresar'; loader.style.display = 'none';
      if (!r.success) return mostrarMsgLogin(r.message);

      const roleInfo = classifyOrianaRole(r.rol);
      const esAdmin = roleInfo.isAdmin;

      if (!esAdmin) {
        // Operadores y Analistas: Cargar y requerir selección de Área
        window._datosLoginTemp = r;
        
        // Poblar selector de áreas
        const areaSelect = document.getElementById('login-area-select');
        areaSelect.innerHTML = '<option value="" disabled selected>Seleccione su área de trabajo...</option>';
        gAreas.forEach(area => {
          areaSelect.add(new Option(area.nombre, area.nombre));
        });

        document.getElementById('login-area-wrapper').classList.remove('hidden');
        document.getElementById('btn-login').onclick = () => completarLoginArea(window._datosLoginTemp);
        document.getElementById('btn-login').innerText = 'Confirmar Área';
        toast.info('Por favor seleccione su área de trabajo para continuar.');
      } else {
        // Admin: login directo sin área
        completarSesion(r, 'ADMIN');
      }
    } catch (e) {
      btn.disabled = false; btn.innerText = 'Ingresar'; loader.style.display = 'none';
      mostrarMsgLogin('Error de servidor. Intente nuevamente.');
      toast.error('No se pudo verificar el usuario en el servidor.');
      console.error(e);
    }
  }

  function completarLoginArea(datosUsuario) {
    const areaSeleccionada = document.getElementById('login-area-select').value;
    if (!areaSeleccionada) {
      return mostrarMsgLogin('Por favor seleccione un área de trabajo.');
    }
    completarSesion(datosUsuario, areaSeleccionada);
  }

  function completarSession(r, areaOId) {
    completarSesion(r, areaOId);
  }

  function completarSesion(r, areaOId) {
    const loginEl = document.getElementById('login-user');
    const uVal = r.usuario || (loginEl && loginEl.value ? loginEl.value.trim() : '') || 'usuario';
    const roleInfo = classifyOrianaRole(r.rol, r._ssoMeta);
    cUser = { u: uVal, id: areaOId, n: r.nombre, r: r.rol, t: r.turno, roleInfo };

    document.getElementById('login-overlay').classList.add('hidden');
    document.getElementById('app-main').classList.remove('hidden');

    // Resetear visibilidad de privilegios antes de aplicar el rol actual
    document.querySelectorAll('.admin-only, .super-admin-only').forEach(e => e.classList.add('hidden'));

    // Mostrar datos del usuario
    document.getElementById('user-display').innerText = r.nombre;
    document.getElementById('user-role').innerText    = r.rol;
    document.getElementById('user-turno').innerText   = 'Área: ' + areaOId + ' | Turno: ' + r.turno;

    document.getElementById('sidebar-name').innerText  = r.nombre;
    const sbRole = document.getElementById('sidebar-role');
    sbRole.innerText = r.rol;
    document.getElementById('sidebar-turno').innerText = 'Turno: ' + r.turno;

    if (roleInfo.isSuper) {
      sbRole.style.color = 'var(--danger)';
      document.querySelectorAll('.super-admin-only').forEach(e => e.classList.remove('hidden'));
    } else if (roleInfo.isAdmin) {
      sbRole.style.color = 'var(--danger)';
    } else if (roleInfo.isPureAnalyst) {
      sbRole.style.color = 'var(--warning)';
    } else {
      sbRole.style.color = '#94a3b8';
    }

    if (roleInfo.isAdmin || roleInfo.isPureAnalyst) {
      document.querySelectorAll('.admin-only').forEach(e => e.classList.remove('hidden'));
      cargarListaUsuarios();
    }

    // Restaurar botón de login para próxima vez
    document.getElementById('btn-login').onclick = doLogin;
    document.getElementById('btn-login').innerText = 'Ingresar';
    document.getElementById('login-area-wrapper').classList.add('hidden');

    toast.success(`Bienvenido al sistema, ${r.nombre}.`);
    loadCfg();
  }

  function mostrarMsgLogin(msg) {
    document.getElementById('login-msg').innerText = msg;
    toast.error(msg, 'Acceso Denegado');
  }

  // ─── CARGA DE CONFIGURACIÓN ──────────────────────────────────────────────────
  async function loadCfg() {
    try {
      gConfig = await api.obtenerConfiguracionVinculada();
      gVariables = await api.obtenerTodasVariables();
      fillS('exp-modo');

      // Modo select en config
      const s = document.getElementById('cfg-modo-select');
      if (s) {
        s.innerHTML = '<option value="" disabled selected>Seleccione un modo...</option>';
        Object.keys(gConfig).forEach(k => s.add(new Option(k, k)));
        s.add(new Option('Nuevo...', 'NUEVO'));
      }

      // Multi-selects de modos en tablas de validación
      poblarMsDropdownModos(gConfig);

      // Cargar Áreas
      gAreas = await api.obtenerAreas();
      renderAreasConfig();

      // Cargar Reglas y Super Reglas
      const accessConfig = await api.obtenerReglasAcceso();
      gRules = accessConfig.rules;
      gSuperRules = accessConfig.superRules;
      renderRulesConfig();

      // Cargar Repositorio de Emojis y Destinatarios de reportes
      const emojis = await api.obtenerEmojis();
      tEmojis = [];
      Object.keys(emojis.modos || {}).forEach(n => tEmojis.push({ tipo: 'MODO', nombre: n, emoji: emojis.modos[n] }));
      Object.keys(emojis.campanas || {}).forEach(n => tEmojis.push({ tipo: 'CAMPAÑA', nombre: n, emoji: emojis.campanas[n] }));
      Object.keys(emojis.variables || {}).forEach(n => tEmojis.push({ tipo: 'VARIABLE', nombre: n, emoji: emojis.variables[n] }));
      renderEmojis();

      tDest = await api.obtenerDestinatarios();
      renderDest();
      loadBotAutorizados();

      tInd = await api.obtenerIndicadores();
      renderInd();

      // Cargar Metas diarias por modo y Plantillas de personalización Telegram
      await Promise.all([
        loadMetasModos(),
        loadTelegramTemplates()
      ]);

      // Reiniciar formulario de reporte
      contadorCampanas = 0;
      document.getElementById('reportes-container').innerHTML = '';
      iniciarFormulario();
    } catch (e) {
      console.error('Error cargando config:', e);
      toast.error('No se pudo cargar la configuración de campañas vinculadas.');
    }
  }

  async function cargarListaUsuarios() {
    try {
      const users = await api.obtenerListaUsuarios();
      const s = document.getElementById('dash-user');
      if (s) {
        s.innerHTML = '<option value="TODOS">Todos los Operadores</option>';
        users.forEach(u => s.add(new Option(u.nombre, u.usuario)));
      }
      poblarMsDropdownOps(users);
    } catch (e) {
      console.error('Error cargando usuarios:', e);
      toast.error('Error cargando la lista de usuarios en el panel.');
    }
  }

  // Sub-pestañas de Configuración (2 Columnas / Modos / Telegram / Accesos)
  function switchCfgGroup(group) {
    document.querySelectorAll('#cfg-subtabs .config-subtab-btn').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-group') === group);
    });
    document.querySelectorAll('#cfg-cards-grid [data-cfg-group]').forEach(card => {
      const cardGroup = card.getAttribute('data-cfg-group');
      card.style.display = (group === 'all' || cardGroup === group) ? '' : 'none';
    });
  }

  // Renderiza los inputs para editar, añadir y eliminar Áreas
  function addAreaRow() {
    const nextId = String(gAreas.length + 1);
    gAreas.push({ id: nextId, nombre: '' });
    renderAreasConfig();
  }

  function rmAreaRow(idx) {
    gAreas.splice(idx, 1);
    renderAreasConfig();
  }

  function renderAreasConfig() {
    const container = document.getElementById('areas-list-container');
    if (!container) return;
    if (!gAreas.length) {
      container.innerHTML = '<span class="muted" style="font-size:12px;">Sin áreas configuradas.</span>';
      return;
    }
    container.innerHTML = gAreas.map((area, index) => `
        <div class="area-config-row" style="display:flex;align-items:center;gap:8px;">
          <span style="font-weight:bold;color:var(--primary);font-size:12px;width:58px;">Área ${index + 1}:</span>
          <input type="text" class="input-mini area-input-val" data-id="${escHtml(area.id || String(index + 1))}" value="${escHtml(area.nombre)}"
            placeholder="Nombre de la sala / área..."
            oninput="gAreas[${index}].nombre=this.value.toUpperCase();"
            style="flex:1;text-transform:uppercase;">
          <button type="button" onclick="rmAreaRow(${index})" class="btn-mini" style="color:var(--danger);" title="Eliminar área">✕</button>
        </div>`).join('');
  }

  // Renderiza las checkboxes de modos para cada Perfil
  function renderRulesConfig() {
    const adminCont = document.getElementById('rules-admin-container');
    const analCont = document.getElementById('rules-analista-container');
    const operCont = document.getElementById('rules-operador-container');
    
    if (!adminCont || !analCont || !operCont) return;
    
    adminCont.innerHTML = '';
    analCont.innerHTML = '';
    operCont.innerHTML = '';
    
    // Configurar checkboxes de Super Reglas
    document.getElementById('sr-analistas-todos').checked = gSuperRules.analistasTodos;
    document.getElementById('sr-todos-modos').checked     = gSuperRules.todosModos;
    
    const modos = Object.keys(gConfig);
    
    const buildCheckboxes = (container, role, list) => {
      modos.forEach((modo, i) => {
        const isChecked = list.includes('*') || list.includes(modo);
        container.innerHTML += `
          <label style="display:flex;align-items:center;gap:6px;font-size:12px;cursor:pointer;white-space:nowrap;">
            <input type="checkbox" class="rule-chk-${role.toLowerCase()}" value="${modo}" ${isChecked ? 'checked' : ''}>
            ${modo}
          </label>`;
      });
    };
    
    buildCheckboxes(adminCont, 'ADMIN', gRules.ADMIN || []);
    buildCheckboxes(analCont, 'ANALISTA', gRules.ANALISTA || []);
    buildCheckboxes(operCont, 'OPERADOR', gRules.OPERADOR || []);
  }

  // Guardar configuración de Áreas de Trabajo
  async function saveAreasConfig() {
    const list = [];
    document.querySelectorAll('.area-input-val').forEach(input => {
      list.push({
        id: input.getAttribute('data-id'),
        nombre: input.value.toUpperCase().trim()
      });
    });
    
    const btn = document.querySelector('[onclick="saveAreasConfig()"]');
    btn.disabled = true; btn.innerText = 'Guardando...';
    document.getElementById('areas-cfg-msg').innerText = '';
    
    try {
      const res = await api.guardarAreas(list);
      btn.disabled = false; btn.innerHTML = '<span class="material-symbols-outlined">save</span> Guardar Nombres de Áreas';
      if (res.success) {
        toast.success(res.message);
        loadCfg();
      } else {
        toast.error(res.message);
      }
    } catch (e) {
      btn.disabled = false; btn.innerHTML = '<span class="material-symbols-outlined">save</span> Guardar Nombres de Áreas';
      toast.error('Error al guardar áreas en el servidor.');
    }
  }

  // Guardar configuración de Reglas de Acceso
  async function saveRulesConfig() {
    const getChks = role => {
      return Array.from(document.querySelectorAll(`.rule-chk-${role}`))
        .filter(chk => chk.checked)
        .map(chk => chk.value);
    };
    
    const rulesData = {
      ADMIN: getChks('admin'),
      ANALISTA: getChks('analista'),
      OPERADOR: getChks('operador')
    };
    
    const superRulesData = {
      analistasTodos: document.getElementById('sr-analistas-todos').checked,
      todosModos: document.getElementById('sr-todos-modos').checked
    };
    
    const btn = document.querySelector('[onclick="saveRulesConfig()"]');
    btn.disabled = true; btn.innerText = 'Guardando...';
    document.getElementById('rules-cfg-msg').innerText = '';
    
    try {
      const res = await api.guardarReglasAcceso(rulesData, superRulesData);
      btn.disabled = false; btn.innerHTML = '<span class="material-symbols-outlined">save</span> Guardar Reglas de Acceso';
      if (res.success) {
        toast.success(res.message);
        loadCfg();
      } else {
        toast.error(res.message);
      }
    } catch (e) {
      btn.disabled = false; btn.innerHTML = '<span class="material-symbols-outlined">save</span> Guardar Reglas de Acceso';
      toast.error('Error al guardar reglas de acceso.');
    }
  }

  // ─── MULTI-SELECTS ──────────────────────────────────────────────────────────
  function toggleMs(id) {
    const el = document.getElementById(id);
    const visible = el.style.display === 'block';
    document.querySelectorAll('.ms-dropdown').forEach(d => d.style.display = 'none');
    el.style.display = visible ? 'none' : 'block';
  }

  function updateMsText(dropId, textId, defaultText) {
    const count = document.querySelectorAll(`#${dropId} input:checked`).length;
    const el    = document.getElementById(textId);
    if (count === 0) {
      el.innerText = defaultText; el.style.fontWeight = 'normal'; el.style.color = '';
    } else {
      el.innerText = `${count} seleccionados`; el.style.fontWeight = 'bold'; el.style.color = 'var(--primary)';
    }
  }

  function getSelectedMs(dropId) {
    return Array.from(document.querySelectorAll(`#${dropId} input:checked`)).map(cb => cb.value.toUpperCase().trim());
  }

  function poblarMsDropdownModos(config) {
    const msModos   = document.getElementById('ms-dropdown-modos');
    const msModosAn = document.getElementById('ms-dropdown-modos-an');
    if (msModos)   msModos.innerHTML   = '';
    if (msModosAn) msModosAn.innerHTML = '';

    Object.keys(config).forEach(k => {
      const isAnalista = k.toUpperCase().includes('ANALISTA') || k.toUpperCase().includes('CUALITATIV');
      const html = `<label class="ms-option"><input type="checkbox" value="${k}"
        onchange="updateMsText('${isAnalista ? 'ms-dropdown-modos-an' : 'ms-dropdown-modos'}',
        '${isAnalista ? 'ms-text-modos-an' : 'ms-text-modos'}', 'Todos los modos')"> ${k}</label>`;
      if (isAnalista && msModosAn) msModosAn.innerHTML += html;
      else if (msModos)            msModos.innerHTML   += html;
    });
  }

  function poblarMsDropdownOps(users) {
    const msOps   = document.getElementById('ms-dropdown-ops');
    const msOpsAn = document.getElementById('ms-dropdown-ops-an');
    if (msOps)   msOps.innerHTML   = '';
    if (msOpsAn) msOpsAn.innerHTML = '';

    users.forEach(u => {
      const html = name => `<label class="ms-option"><input type="checkbox" value="${u.usuario}"
        onchange="updateMsText('${name}', '${name.replace('dropdown','text')}', '${name.includes('an') ? 'Todos los analistas' : 'Todos los operadores'}')"> ${u.nombre}</label>`;
      if (msOps)   msOps.innerHTML   += html('ms-dropdown-ops');
      if (msOpsAn) msOpsAn.innerHTML += html('ms-dropdown-ops-an');
    });
  }

  // ─── FORMULARIO DE REPORTES ─────────────────────────────────────────────────

  function iniciarFormulario() {
    document.getElementById('reportes-container').innerHTML = '';
    contadorCampanas = 0;
    agregarBloqueCampaña();
  }

  function agregarBloqueCampaña() {
    contadorCampanas++;
    const n         = contadorCampanas;
    const container = document.getElementById('reportes-container');

    const div     = document.createElement('div');
    div.className = 'report-card col';
    div.id        = `col-${n}`;

    const btnEliminar = n > 1
      ? `<button type="button" onclick="eliminarBloque(${n})" style="position:absolute;top:14px;right:14px;background:rgba(239,68,68,0.12);border:1px solid rgba(239,68,68,0.3);color:var(--danger);border-radius:var(--r-full);width:28px;height:28px;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0;"><span class='material-symbols-outlined' style='font-size:16px;'>close</span></button>`
      : '';

    div.innerHTML = `
      ${btnEliminar}
      <h4>Registro ${n}</h4>
      <div class="form-group">
        <label>Modo de Trabajo</label>
        <select class="modo-select" id="modo_${n}" required onchange="changeModo(${n})">
          <option value="" disabled selected>Seleccione un modo...</option>
        </select>
      </div>

      <div id="actividades_wrapper_${n}">
        ${templateActRow(n, 1)}
      </div>
      <button type="button" class="btn btn-secondary btn-mini hidden" id="btn_add_act_${n}"
        onclick="addActivityRow(${n})" style="margin-bottom:var(--sp-md);"><span class='material-symbols-outlined' style='font-size:15px;'>add</span> Añadir actividad</button>

      <div id="cont_${n}">
        <div class="form-group" id="ge_${n}">
          <label id="lbl_efec_${n}">Llamadas Efectivas</label>
          <input type="number" id="efectivas_${n}" min="0" placeholder="0">
        </div>
        <div class="form-group hidden" id="gd_${n}">
          <label>Detalle / Observaciones</label>
          <textarea id="detalle_${n}" rows="3" placeholder="Describa el detalle..."></textarea>
        </div>
        <div id="gv_${n}" class="hidden"></div>
        <div id="math_badge_${n}" class="hidden" style="margin:-4px 0 12px 0;padding:8px 12px;border-radius:10px;font-size:12px;font-weight:700;"></div>
        <div class="form-group hidden" id="ges_box_${n}">
          <label style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <span>Estados Abarcados (Selección Múltiple)</span>
            <span style="display:flex;gap:6px;">
              <button type="button" class="btn-mini" onclick="selectAllEstados(${n}, true)" style="font-size:11px;padding:2px 8px;">Todos (24)</button>
              <button type="button" class="btn-mini" onclick="selectAllEstados(${n}, false)" style="font-size:11px;padding:2px 8px;color:var(--danger);">Limpiar</button>
            </span>
          </label>
          <div class="ms-container">
            <div class="ms-button" onclick="toggleMs('ms-estados-drop-${n}')">
              <div style="display:flex;align-items:center;gap:8px;overflow:hidden;">
                <span class="material-symbols-outlined" style="font-size:17px;color:var(--on-surface-variant);">map</span>
                <span id="ms-estados-txt-${n}" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Seleccione estados...</span>
              </div>
              <span class="material-symbols-outlined">expand_more</span>
            </div>
            <div class="ms-dropdown" id="ms-estados-drop-${n}" style="max-height:240px;overflow-y:auto;padding:8px;">
              <input type="text" class="free-text" placeholder="Buscar estado..." oninput="filterEstadosDrop(${n}, this.value)" style="width:100%;margin-bottom:6px;padding:6px 8px;font-size:12px;">
              <div id="ms-estados-opts-${n}" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:4px;">
                ${VENEZUELA_ESTADOS.map(est => `<label class="ms-option" data-est="${est}" style="font-size:12px;padding:4px 6px;"><input type="checkbox" value="${est}" onchange="syncEstadosValue(${n})"> ${est}</label>`).join('')}
              </div>
            </div>
          </div>
          <input type="hidden" id="estados_${n}" value="">
        </div>
        <div id="gx_${n}" class="hidden">
          <div class="form-group" id="gt_${n}"><label>Llamadas Totales Realizadas</label><input type="number" id="totales_${n}" placeholder="0"></div>
          <div class="form-group" id="gi_${n}"><label>Cantidad de Incidencias Abarcadas</label><input type="number" id="incidencias_${n}" placeholder="0"></div>
          <div class="form-group" id="gm_${n}"><label>Municipios Abarcados</label><input type="text" id="municipios_${n}"></div>
        </div>
      </div>`;

    container.appendChild(div);
    fillModoSelect(n);
  }

  function templateActRow(n, rowId, isExtra = false) {
    const reqExtra = isExtra ? 'required' : '';
    return `
      <div class="act-row" id="act_row_${n}_${rowId}">
        ${isExtra ? `<button type="button" onclick="this.parentElement.remove()" style="position:absolute;top:10px;right:10px;background:rgba(239,68,68,0.1);border:1px solid rgba(239,68,68,0.25);color:var(--danger);border-radius:var(--r-full);width:24px;height:24px;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0;"><span class='material-symbols-outlined' style='font-size:14px;'>close</span></button>` : ''}
        <div class="form-group" style="margin-bottom:var(--sp-sm);">
          <label id="lbl_campana_${n}_${rowId}">Campaña / Actividad</label>
          <select id="campana_${n}_${rowId}" required onchange="changeCampanaRow(${n},${rowId})">
            <option disabled selected>Seleccione...</option>
          </select>
          <input type="text" id="campana_other_${n}_${rowId}" class="hidden campana-other-input"
            placeholder="Escriba nombre de actividad..." style="margin-top:6px;text-transform:uppercase;"
            oninput="this.value=this.value.toUpperCase()">
        </div>

        <div id="analista_fields_${n}_${rowId}" class="hidden" style="margin-top:var(--sp-sm);">
          <div style="display:flex;gap:var(--sp-md);flex-wrap:wrap;">
            <div style="flex:1;min-width:120px;">
              <label>Cant. Datos Analizados</label>
              <input type="number" id="datos_analizados_${n}_${rowId}" min="0"
                class="datos-analizados-input" placeholder="Ej: 15" ${reqExtra}>
            </div>
            <div style="flex:2;min-width:200px;">
              <label>Descripción / Análisis</label>
              <textarea id="desc_actividad_${n}_${rowId}" rows="1"
                class="desc-actividad-input" placeholder="Describa la tarea..." ${reqExtra}></textarea>
            </div>
          </div>
        </div>
      </div>`;
  }

  function eliminarBloque(n) {
    const col = document.getElementById(`col-${n}`);
    if (col) col.remove();
  }

  function addActivityRow(n) {
    const wrapper  = document.getElementById(`actividades_wrapper_${n}`);
    const rowCount = wrapper.querySelectorAll('.act-row').length + 1;
    const tmp      = document.createElement('div');
    tmp.innerHTML  = templateActRow(n, rowCount, true);
    wrapper.appendChild(tmp.firstElementChild);

    const s = document.getElementById(`campana_${n}_${rowCount}`);
    const m = document.getElementById(`modo_${n}`).value;
    (gConfig[m] || []).forEach(c => s.add(new Option(c, c)));
    s.add(new Option('Otros', 'Otros'));

    const isAnalista = m.toUpperCase().includes('ANALISTA') || m.toUpperCase().includes('CUALITATIV');
    if (isAnalista) document.getElementById(`analista_fields_${n}_${rowCount}`).classList.remove('hidden');
  }

  function changeCampanaRow(n, rowId) {
    const val   = document.getElementById(`campana_${n}_${rowId}`).value;
    const input = document.getElementById(`campana_other_${n}_${rowId}`);
    if (val === 'Otros') { input.classList.remove('hidden'); input.required = true; }
    else                  { input.classList.add('hidden');    input.required = false; }
  }

  function fillS(id) {
    const s = document.getElementById(id);
    if (!s) return;
    s.innerHTML = id === 'exp-modo'
      ? '<option value="TODOS">Todos</option>'
      : '<option value="" disabled selected>Seleccione...</option>';
    Object.keys(gConfig).forEach(k => s.add(new Option(k, k)));
  }

  // Filtrar los modos según reglas y super reglas
  function fillModoSelect(n) {
    const s   = document.getElementById(`modo_${n}`);
    if (!s) return;
    s.innerHTML = '<option value="" disabled selected>Seleccione...</option>';

    const roleKey = cUser.roleInfo?.ruleKey || classifyOrianaRole(cUser.r).ruleKey;
    const rolUp = String(cUser.r || '').toUpperCase();

    Object.keys(gConfig).forEach(k => {
      const kUp = k.toUpperCase();
      const esAnalistaMode = kUp.includes('ANALISTA') || kUp.includes('CUALITATIV');
      
      // 1. Bypass completo (Super Regla)
      if (gSuperRules.todosModos) {
        s.add(new Option(k, k));
        return;
      }
      
      // 2. Bypass de Analistas para todos (Super Regla)
      if (esAnalistaMode && gSuperRules.analistasTodos) {
        s.add(new Option(k, k));
        return;
      }
      
      // 3. Regla específica por Rol normalizado (fallback al string exacto si existe regla custom)
      const allowedModes = gRules[roleKey] || gRules[rolUp] || [];
      if (allowedModes.includes('*') || allowedModes.includes(k)) {
        s.add(new Option(k, k));
      }
    });
  }

  function changeModo(n) {
    const m   = document.getElementById(`modo_${n}`).value;
    const v   = m.toUpperCase();

    const wrapper = document.getElementById(`actividades_wrapper_${n}`);
    wrapper.innerHTML = templateActRow(n, 1);

    const s = document.getElementById(`campana_${n}_1`);
    (gConfig[m] || []).forEach(c => s.add(new Option(c, c)));
    s.add(new Option('Otros', 'Otros'));

    const ids       = { e: `efectivas_${n}`, d: `detalle_${n}`, t: `totales_${n}` };
    const boxGen    = document.getElementById(`gx_${n}`);
    const boxDet    = document.getElementById(`gd_${n}`);
    const boxEfec   = document.getElementById(`ge_${n}`);
    const btnAddAct = document.getElementById(`btn_add_act_${n}`);
    const lblCamp   = document.getElementById(`lbl_campana_${n}_1`);
    const anFields  = document.getElementById(`analista_fields_${n}_1`);
    const dAnaliz   = document.getElementById(`datos_analizados_${n}_1`);
    const dDesc     = document.getElementById(`desc_actividad_${n}_1`);

    boxEfec.classList.remove('hidden'); document.getElementById(ids.e).required = true;
    boxDet.classList.add('hidden');     document.getElementById(ids.d).required = false;
    boxGen.classList.add('hidden');     document.getElementById(ids.t).required = false;
    lblCamp.innerText = 'Campaña';
    btnAddAct.classList.add('hidden');
    anFields.classList.add('hidden');
    dAnaliz.required = false;
    dDesc.required   = false;

    // Modos con variables de evaluación personalizadas
    const gv = document.getElementById(`gv_${n}`);
    const mathBadge = document.getElementById(`math_badge_${n}`);
    const gesBox = document.getElementById(`ges_box_${n}`);
    gv.innerHTML = '';
    gv.classList.add('hidden');
    if (mathBadge) { mathBadge.classList.add('hidden'); mathBadge.innerHTML = ''; }
    if (gesBox) gesBox.classList.add('hidden');

    const varsCfg = (gVariables && gVariables[m]) || [];
    if (varsCfg.length > 0) {
      boxEfec.classList.add('hidden'); document.getElementById(ids.e).required = false;
      boxDet.classList.remove('hidden');
      boxGen.classList.add('hidden');
      if (gesBox) gesBox.classList.remove('hidden');
      lblCamp.innerText = 'Campaña / Actividad';
      btnAddAct.classList.add('hidden');
      anFields.classList.add('hidden');
      gv.classList.remove('hidden');

      let idxTot = -1, idxEf = -1, idxFal = -1;
      varsCfg.forEach((vv, idx) => {
        const vn = String(vv.variable || '').toLowerCase().trim();
        if (vn === 'llamadas totales') idxTot = idx;
        if (vn === 'llamadas efectivas') idxEf = idx;
        if (vn === 'llamadas fallidas') idxFal = idx;
      });
      const hasCallsEquation = idxTot >= 0 && idxEf >= 0 && idxFal >= 0;

      varsCfg.forEach((vv, idx) => {
        const esNum = String(vv.tipo || 'NUMERO').toUpperCase() !== 'TEXTO';
        const oblig = vv.obligatorio === true;
        const req   = oblig ? ' <span style="color:var(--danger);">*</span>' : '';
        const depNote = vv.padre ? ` <span style="color:var(--on-surface-variant);font-size:11px;">(depende de ${escHtml(vv.padre)})</span>` : '';
        const fg = document.createElement('div');
        fg.className = 'form-group';
        const onInp = hasCallsEquation && (idx === idxTot || idx === idxEf || idx === idxFal)
          ? ` oninput="syncCallsMath(${n}, ${idxTot}, ${idxEf}, ${idxFal}, ${idx})"`
          : '';
        fg.innerHTML = `<label>${escHtml(vv.etiqueta || vv.variable)}${req}${depNote}</label>` + (esNum
          ? `<input type="number" id="var_${n}_${idx}" min="0" placeholder="0"${onInp}>`
          : `<input type="text" id="var_${n}_${idx}" class="free-text" placeholder="...">`);
        gv.appendChild(fg);
      });

      if (hasCallsEquation && mathBadge) {
        mathBadge.classList.remove('hidden');
        syncCallsMath(n, idxTot, idxEf, idxFal, -1);
      }
      return;
    }

    if (v.includes('ANALISTA') || v.includes('CUALITATIV')) {
      lblCamp.innerText = 'Actividad Realizada';
      boxEfec.classList.add('hidden'); document.getElementById(ids.e).required = false;
      boxDet.classList.add('hidden');  document.getElementById(ids.d).required = false;
      btnAddAct.classList.remove('hidden');
      anFields.classList.remove('hidden');
      dAnaliz.required = true;
      dDesc.required   = true;
    } else if (v.includes('ESPECIAL') || v.includes('ESEQUIBO')) {
      boxDet.classList.remove('hidden'); document.getElementById(ids.d).required = true;
      if (gesBox) gesBox.classList.remove('hidden');
    } else if (v.includes('ISSABEL') || v.includes('ISABELL')) {
      boxGen.classList.remove('hidden'); document.getElementById(ids.t).required = true;
      document.getElementById(`gt_${n}`).classList.remove('hidden');
      document.getElementById(`gi_${n}`).classList.add('hidden');
      document.getElementById(`gm_${n}`).classList.add('hidden');
    } else if (v.includes('1X10') || v.includes('INCIDENCIA')) {
      boxGen.classList.remove('hidden'); document.getElementById(ids.t).required = true;
      document.getElementById(`gt_${n}`).classList.remove('hidden');
      document.getElementById(`gi_${n}`).classList.remove('hidden');
      if (gesBox) gesBox.classList.remove('hidden');
      document.getElementById(`gm_${n}`).classList[v.includes('1X10') ? 'add' : 'remove']('hidden');
    }
  }

  // ─── ENVIAR REPORTE (Con Factor de Edición de 10 segundos) ─────────────────
  function enviarReporte(e) {
    e.preventDefault();
    const regs   = [];
    const bloques = document.querySelectorAll('.report-card.col');

    for (const bloque of bloques) {
      const n  = parseInt(bloque.id.split('-')[1]);
      const mv = document.getElementById(`modo_${n}`).value;
      if (!mv || mv.includes('Seleccione')) { toast.error(`Falta seleccionar el MODO en el Registro ${n}`); return; }

      let actList = [], totalDatos = 0, detalleCuali = '';
      const mUp   = mv.toUpperCase();
      const varsCfg = (gVariables && gVariables[mv]) || [];
      const esCustom = varsCfg.length > 0;
      const isAn  = mUp.includes('ANALISTA') || mUp.includes('CUALITATIV');

      for (const row of bloque.querySelectorAll('.act-row')) {
        const rowId   = row.id.split('_').pop();
        const selEl   = document.getElementById(`campana_${n}_${rowId}`);
        const textEl  = document.getElementById(`campana_other_${n}_${rowId}`);
        if (!selEl) continue;

        const selVal  = selEl.value;
        if (!selVal || selVal.includes('Seleccione')) { toast.error(`Falta seleccionar campaña/actividad en Registro ${n}`); return; }

        const finalVal = selVal === 'Otros' ? (textEl ? textEl.value.trim() : '') : selVal;
        if (!finalVal)  { toast.error(`Falta especificar nombre en "Otros" del Registro ${n}`); return; }

        if (esCustom) {
          actList.push(finalVal.toUpperCase());
        } else if (isAn) {
          const datos = parseInt(document.getElementById(`datos_analizados_${n}_${rowId}`)?.value) || 0;
          const desc  = document.getElementById(`desc_actividad_${n}_${rowId}`)?.value.trim();
          if (!desc)   { toast.error(`Falta la descripción en una actividad del Registro ${n}`); return; }
          totalDatos += datos;
          actList.push(finalVal.toUpperCase());
          detalleCuali += `ACTIVIDAD: ${finalVal.toUpperCase()} | DATOS: ${datos} | DETALLE: ${desc}\n`;
        } else {
          actList.push(finalVal.toUpperCase());
        }
      }

      let efecFinal = document.getElementById(`efectivas_${n}`).value;
      let detFinal  = document.getElementById(`detalle_${n}`).value;
      let totFinal  = document.getElementById(`totales_${n}`).value;
      let variablesObj = null;

      if (esCustom) {
        variablesObj = {};
        let suma = 0;
        for (let idx = 0; idx < varsCfg.length; idx++) {
          const vv = varsCfg[idx];
          const el = document.getElementById(`var_${n}_${idx}`);
          const val = el ? el.value : '';
          const esTexto = String(vv.tipo || 'NUMERO').toUpperCase() === 'TEXTO';
          const oblig = vv.obligatorio === true;

          if (oblig && (esTexto ? !String(val).trim() : String(val).trim() === '')) {
            toast.error(`Debe llenar la variable obligatoria "${vv.etiqueta || vv.variable}" en el Registro ${n}.`);
            return;
          }

          if (esTexto) {
            variablesObj[vv.variable] = val;
          } else {
            const num = parseInt(val) || 0;
            variablesObj[vv.variable] = num;
            if (!vv.padre) suma += num;  // solo las variables principales suman al total
          }
        }
        // Validación estricta: Efectivas + Fallidas = Totales
        if (
          Object.prototype.hasOwnProperty.call(variablesObj, 'Llamadas Totales') &&
          Object.prototype.hasOwnProperty.call(variablesObj, 'Llamadas Efectivas') &&
          Object.prototype.hasOwnProperty.call(variablesObj, 'Llamadas Fallidas')
        ) {
          const vTot = Number(variablesObj['Llamadas Totales']) || 0;
          const vEf = Number(variablesObj['Llamadas Efectivas']) || 0;
          const vFal = Number(variablesObj['Llamadas Fallidas']) || 0;
          if (vEf + vFal !== vTot) {
            toast.error(`Registro ${n}: Llamadas Efectivas (${vEf}) + Fallidas (${vFal}) = ${vEf + vFal}, debe ser igual a Totales (${vTot}).`);
            return;
          }
        }
        efecFinal = suma;
        totFinal = 0;
      } else if (isAn) {
        efecFinal = actList.length; totFinal = totalDatos; detFinal = detalleCuali.trim();
      }

      regs.push({
        idOperador:   cUser.id,
        usuario:      cUser.u,
        fechaReporte: document.getElementById('fechaReporte').value,
        modo:         mv,
        campana:      actList.join(' | '),
        efectivas:    efecFinal,
        detalle:      detFinal,
        totales:      totFinal,
        estados:      document.getElementById(`estados_${n}`)?.value || '',
        municipios:   document.getElementById(`municipios_${n}`)?.value || '',
        incidencias:  document.getElementById(`incidencias_${n}`)?.value || '',
        variables:    variablesObj
      });
    }

    if (regs.length === 0) return toast.error('No hay registros para reportar.');

    // Almacenar el payload temporalmente (sin doble turno: jornadas fijas Esequibo 9-4 / VP 8-6)
    reportPendingPayload = { registros: regs, todoElDia: false, rol: cUser.r, turnoUsuario: cUser.t };

    // Iniciar y mostrar overlay de countdown
    iniciarCountdownEnvio();
  }

  function iniciarCountdownEnvio() {
    countdownSeconds = 10;
    document.getElementById('countdown-number').innerText = countdownSeconds;
    
    const bar = document.getElementById('countdown-progress-bar');
    bar.style.transition = 'none';
    bar.style.transform = 'scaleX(1)';
    
    document.getElementById('countdown-overlay').classList.remove('hidden');

    // Desencadenar animación de la barra
    setTimeout(() => {
      bar.style.transition = 'transform 10000ms linear';
      bar.style.transform = 'scaleX(0)';
    }, 50);

    // Iniciar contador
    clearInterval(countdownTimer);
    countdownTimer = setInterval(() => {
      countdownSeconds--;
      document.getElementById('countdown-number').innerText = countdownSeconds;
      if (countdownSeconds <= 0) {
        enviarReporteInmediato();
      }
    }, 1000);
  }

  function cancelarEnvioReporte() {
    clearInterval(countdownTimer);
    document.getElementById('countdown-overlay').classList.add('hidden');
    reportPendingPayload = null;
    toast.info('Envío cancelado. Puedes realizar modificaciones a tu reporte.');
  }

  async function enviarReporteInmediato() {
    clearInterval(countdownTimer);
    document.getElementById('countdown-overlay').classList.add('hidden');
    
    if (!reportPendingPayload) return;

    const btn    = document.getElementById('btn-enviar');
    const loader = document.getElementById('loader-form');
    
    btn.disabled = true; loader.style.display = 'block';

    try {
      const res = await api.guardarRegistro(reportPendingPayload);
      btn.disabled = false; loader.style.display = 'none';
      reportPendingPayload = null;
      if (res.success) {
        toast.success(res.message);
        const cbTodoElDia = document.getElementById('chk-todoeldia');
        if (cbTodoElDia) {
          cbTodoElDia.checked = false;
          cbTodoElDia.dispatchEvent(new Event('change'));
        }
        iniciarFormulario();
        document.getElementById('fechaReporte').value = getTodayVetYmd();
      } else {
        toast.error(res.message);
      }
    } catch (err) {
      btn.disabled = false; loader.style.display = 'none';
      reportPendingPayload = null;
      toast.error('Error de conexión al guardar. Intente nuevamente.\n' + err);
    }
  }

  // ─── DASHBOARD ──────────────────────────────────────────────────────────────
  async function loadDashboard() {
    const f1 = document.getElementById('dash-f1').value;
    const f2 = document.getElementById('dash-f2').value;
    const u  = document.getElementById('dash-user').value;
    const tb = document.querySelector('#table-dash tbody');

    tb.innerHTML = '<tr><td colspan="3" style="text-align:center;padding:20px;">Cargando Rendimiento...</td></tr>';
    document.getElementById('loader-dash').style.display = 'block';
    document.getElementById('dash-total-efec').innerText = '0';
    document.getElementById('dash-total-tot').innerText  = '0';

    try {
      const res = await api.obtenerDatosDashboard(f1, f2, u);
      document.getElementById('loader-dash').style.display = 'none';
      tb.innerHTML = '';
      document.getElementById('dash-total-efec').innerText = res.totalEfec;
      document.getElementById('dash-total-tot').innerText  = res.totalTot;

      if (res.datos.length === 0) {
        tb.innerHTML = '<tr><td colspan="3" style="text-align:center;color:gray;">Sin resultados en estas fechas</td></tr>';
        return;
      }
      res.datos.forEach(d => {
        tb.innerHTML += `<tr>
          <td style="font-weight:500;">${d.modo}</td>
          <td align="center" style="font-weight:bold;color:var(--primary);font-size:1.1rem;">${d.efectivas}</td>
          <td align="center" style="font-weight:bold;color:#64748b;font-size:1.1rem;">${d.totales}</td>
        </tr>`;
      });

      // Desglose por variables de evaluación
      const varsCard = document.getElementById('dash-vars-card');
      const varsTb   = document.querySelector('#table-dash-vars tbody');
      if (varsCard && varsTb) {
        if (res.variablesTotales && res.variablesTotales.length > 0) {
          varsCard.style.display = '';
          varsTb.innerHTML = res.variablesTotales.map(v =>
            `<tr><td style="font-weight:500;">${escHtml(v.etiqueta)}</td><td align="center" style="font-weight:bold;color:var(--secondary);">${v.total}</td></tr>`
          ).join('');
        } else {
          varsCard.style.display = 'none';
        }
      }

      // Barras de progreso de Metas por Modo
      const metasCard = document.getElementById('dash-metas-card');
      const metasList = document.getElementById('dash-metas-list');
      const metasSub  = document.getElementById('dash-metas-subtitle');
      if (metasCard && metasList) {
        const list = Array.isArray(res.metasProgreso) ? res.metasProgreso : [];
        if (list.length > 0) {
          metasCard.style.display = '';
          if (metasSub) metasSub.innerText = `Evaluado sobre ${res.diasHabiles || 1} día(s) hábil(es) del rango seleccionado`;
          metasList.innerHTML = list.map(mt => {
            const pctClamped = Math.min(100, Math.max(0, mt.pct));
            const barColor = mt.pct >= 100 ? '#10b981' : (mt.pct >= 70 ? '#f59e0b' : '#ef4444');
            return `
              <div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:12px;padding:12px;">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
                  <div>
                    <b style="font-size:13px;">${escHtml(mt.modo)}</b>
                    <span style="font-size:11px;color:var(--on-surface-variant);margin-left:6px;">(${escHtml(mt.variableObjetivo)})</span>
                  </div>
                  <div style="font-size:12px;font-weight:700;color:${barColor};">
                    ${mt.actual} / ${mt.metaPeriodo} ${escHtml(mt.unidadLabel)} (${mt.pct}%)
                  </div>
                </div>
                <div style="height:8px;border-radius:999px;background:rgba(255,255,255,0.08);overflow:hidden;">
                  <div style="height:100%;width:${pctClamped}%;background:${barColor};transition:width 0.35s ease;border-radius:999px;"></div>
                </div>
              </div>`;
          }).join('');
        } else {
          metasCard.style.display = 'none';
        }
      }

      // Actualizar Semáforo ASYS ↔ Oriana
      loadSemaforoCumplimiento();
    } catch (e) {
      document.getElementById('loader-dash').style.display = 'none';
      tb.innerHTML = '<tr><td colspan="3" style="color:red;text-align:center;">Error al cargar datos</td></tr>';
      toast.error('Error al cargar datos de rendimiento.');
    }
  }

  function exportarDashboardCSV() {
    const rows = document.querySelectorAll('#table-dash tbody tr');
    if (rows.length === 1 && rows[0].innerText.includes('Sin resultados')) return toast.error('No hay datos para exportar.');

    let csv = 'Modo,Efectivas/Actividades,Llamadas Totales\n';
    rows.forEach(r => {
      const cols = r.querySelectorAll('td');
      if (cols.length === 3) csv += `"${cols[0].innerText}","${cols[1].innerText}","${cols[2].innerText}"\n`;
    });

    const f1 = document.getElementById('dash-f1').value;
    const f2 = document.getElementById('dash-f2').value;
    const u  = document.getElementById('dash-user').value;
    const tE = document.getElementById('dash-total-efec').innerText;
    const tT = document.getElementById('dash-total-tot').innerText;
    csv += `"TOTAL GENERAL","${tE}","${tT}"\n`;

    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
    const link = document.createElement('a');
    link.href  = URL.createObjectURL(blob);
    link.download = `Rendimiento_${u}_${f1}_al_${f2}.csv`;
    link.click();
    toast.success('Rendimiento exportado en CSV con éxito.');
  }

  // ─── REPORTES WORD ──────────────────────────────────────────────────────────
  async function doExportWord(tipo) {
    const b           = document.getElementById('btn-word-' + tipo);
    const textOrig    = b.innerHTML;
    b.disabled = true; b.innerText = 'Generando Documento...';

    try {
      const r = await api.generarReporteWord(
        document.getElementById('word-f1').value,
        document.getElementById('word-f2').value,
        tipo
      );
      b.disabled = false; b.innerHTML = textOrig;
      if (r.success) {
        const a  = document.createElement('a');
        a.href   = 'data:application/msword;base64,' + r.base64;
        a.download = r.filename;
        a.click();
        toast.success('Reporte Word descargado correctamente.');
      } else {
        toast.error(r.message);
      }
    } catch (e) {
      b.disabled = false; b.innerHTML = textOrig;
      toast.error('Error generando reporte.');
    }
  }

  // ─── CONFIGURACIÓN DE MODOS ──────────────────────────────────────────────────
  function handleCfgModoChange() {
    const sel = document.getElementById('cfg-modo-select').value;
    const inp = document.getElementById('cfg-modo-input');
    if (sel === 'NUEVO') {
      inp.classList.remove('hidden'); inp.value = ''; tCamps = []; tVars = [];
    } else {
      inp.classList.add('hidden'); inp.value = sel;
      tCamps = gConfig[sel] ? [...gConfig[sel]] : [];
      tVars = (gVariables[sel] || []).map(v => ({ variable: v.variable, etiqueta: v.etiqueta, tipo: v.tipo, obligatorio: v.obligatorio === true, padre: v.padre || '' }));
    }
    renderC();
    renderVars();
  }

  function addVarToList() {
    tVars.push({ variable: '', etiqueta: '', tipo: 'NUMERO', obligatorio: false, padre: '' });
    renderVars();
  }
  function rmVar(i) { tVars.splice(i, 1); renderVars(); }
  function toggleOblig(i) { tVars[i].obligatorio = !tVars[i].obligatorio; renderVars(); }

  function renderVars() {
    const c = document.getElementById('cfg-var-list');
    if (!c) return;
    if (tVars.length === 0) {
      c.innerHTML = '<span style="color:var(--on-surface-variant);font-size:12px;">Sin variables definidas. Este modo usará los campos por defecto.</span>';
      return;
    }
    c.innerHTML = tVars.map((v, i) => {
      const otros = tVars.filter((o, j) => j !== i && (o.variable || '').trim());
      const opcionesPadre = otros.map(o => {
        const n = o.variable.trim();
        return `<option value="${escHtml(n)}" ${v.padre === n ? 'selected' : ''}>${escHtml(n)}</option>`;
      }).join('');
      return `
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <input type="text" class="free-text" placeholder="Variable (ej: Excels Trabajados)" value="${escHtml(v.variable)}"
          style="flex:1;min-width:150px;" oninput="tVars[${i}].variable=this.value;">
        <input type="text" class="free-text" placeholder="Etiqueta (opcional)" value="${escHtml(v.etiqueta)}"
          style="flex:1;min-width:150px;" oninput="tVars[${i}].etiqueta=this.value;">
        <select style="width:110px;" onchange="tVars[${i}].tipo=this.value;">
          <option value="NUMERO" ${v.tipo !== 'TEXTO' ? 'selected' : ''}>Número</option>
          <option value="TEXTO" ${v.tipo === 'TEXTO' ? 'selected' : ''}>Texto</option>
        </select>
        <select style="width:170px;" onchange="tVars[${i}].padre=this.value;">
          <option value="">Depende de: Ninguna</option>
          ${opcionesPadre}
        </select>
        <button type="button" class="oblig-toggle ${v.obligatorio ? 'on' : ''}" onclick="toggleOblig(${i})" title="Marcar como obligatorio">
          <span class="material-symbols-outlined" style="font-size:15px;">${v.obligatorio ? 'check_circle' : 'radio_button_unchecked'}</span>
          Obligatorio ${v.obligatorio ? 'SÍ' : 'NO'}
        </button>
        <button type="button" onclick="rmVar(${i})" class="btn-mini" style="color:var(--danger);" title="Eliminar">✕</button>
      </div>`;
    }).join('');
  }

  function addCampaignToList() {
    const v = document.getElementById('cfg-new-camp').value.trim();
    if (v && !tCamps.includes(v)) { tCamps.push(v); document.getElementById('cfg-new-camp').value = ''; renderC(); }
  }
  function rmC(i) { tCamps.splice(i, 1); renderC(); }
  function renderC() {
    const l = document.getElementById('cfg-camp-list');
    l.innerHTML = tCamps.length === 0
      ? '<li style="color:gray;">Sin campañas/actividades</li>'
      : tCamps.map((c, i) => `<li class="campaign-item">${c} <span class="campaign-remove" onclick="rmC(${i})">&times;</span></li>`).join('');
  }

  async function saveConfig() {
    const sel = document.getElementById('cfg-modo-select').value;
    const m   = sel === 'NUEVO' ? document.getElementById('cfg-modo-input').value.trim().toUpperCase() : sel;
    const msg = document.getElementById('cfg-msg');
    if (!m || m.toLowerCase().includes('seleccione un modo')) {
      toast.error('Seleccione un modo existente o elija "Nuevo..." para crear uno.');
      if (msg) { msg.style.color = '#fca5a5'; msg.innerText = 'Debe seleccionar o escribir un modo válido.'; }
      return;
    }

    const vars = tVars
      .map(v => ({ variable: (v.variable || '').trim(), etiqueta: (v.etiqueta || '').trim(), tipo: v.tipo === 'TEXTO' ? 'TEXTO' : 'NUMERO', obligatorio: v.obligatorio === true, padre: (v.padre || '').trim() }))
      .filter(v => v.variable);

    try {
      const r  = await api.guardarNuevaConfiguracion(m, tCamps.join(', '));
      const rv = await api.guardarVariablesModo(m, vars);
      const okMsg = (rv && rv.success) ? rv.message : (r && r.message) || 'Configuración guardada.';
      toast.success(okMsg);
      if (msg) { msg.style.color = '#6ee7b7'; msg.innerText = okMsg; }
      await loadCfg();
    } catch (e) {
      toast.error('Error guardando configuración.');
      if (msg) { msg.style.color = '#fca5a5'; msg.innerText = 'Error al guardar configuración.'; }
    }
  }

  // ─── INDICADORES MACRO (SUPABASE) ───────────────────────────────────────────
  function addIndRow() { tInd.push({ indicador: '', modo: '' }); renderInd(); }
  function rmInd(i) { tInd.splice(i, 1); renderInd(); }

  function renderInd() {
    const c = document.getElementById('ind-list-container');
    if (!c) return;
    if (tInd.length === 0) {
      c.innerHTML = '<span style="color:var(--on-surface-variant);font-size:12px;">Sin indicadores. Cada indicador agrupa un modo en los reportes y pestañas del Excel.</span>';
      return;
    }
    const modos = Object.keys(gConfig);
    c.innerHTML = tInd.map((it, i) => {
      const opciones = '<option value="" disabled ' + (!it.modo ? 'selected' : '') + '>Seleccione modo...</option>' +
        modos.map(m => `<option value="${escHtml(m)}" ${it.modo === m ? 'selected' : ''}>${escHtml(m)}</option>`).join('');
      return `
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <input type="text" class="free-text" placeholder="Nombre del indicador (ej: LLAMADAS GENERAL)" value="${escHtml(it.indicador)}"
          style="flex:1;min-width:200px;" oninput="tInd[${i}].indicador=this.value;">
        <select style="flex:1;min-width:160px;" onchange="tInd[${i}].modo=this.value;">${opciones}</select>
        <button type="button" onclick="rmInd(${i})" class="btn-mini" style="color:var(--danger);" title="Eliminar">✕</button>
      </div>`;
    }).join('');
  }

  async function saveInd() {
    const btn = document.querySelector('[onclick="saveInd()"]');
    const msg = document.getElementById('ind-msg');
    if (btn) btn.disabled = true;
    try {
      const r = await api.guardarIndicadores(tInd);
      if (btn) btn.disabled = false;
      if (r.success) { toast.success(r.message); if (msg) msg.innerText = r.message; }
      else { toast.error(r.message); if (msg) msg.innerText = r.message; }
    } catch (e) {
      if (btn) btn.disabled = false;
      toast.error('Error guardando indicadores.');
    }
  }

  async function generarHojasPorModo() {
    const btn = document.querySelector('[onclick="generarHojasPorModo()"]');
    const msg = document.getElementById('ind-msg');
    if (btn) { btn.disabled = true; btn.innerHTML = '<span class="material-symbols-outlined">sync</span> Sincronizando hojas por modo...'; }
    if (msg) msg.innerText = '';
    try {
      let r;
      if (typeof api.actualizarHojasPorModo === 'function') {
        r = await api.actualizarHojasPorModo();
      } else {
        r = await api.actualizarArchivosIndicadores();
      }
      if (btn) { btn.disabled = false; btn.innerHTML = '<span class="material-symbols-outlined">sync</span> Sincronizar Hojas por Modo de Trabajo'; }
      if (r && r.success) {
        toast.success(r.message || 'Hojas por modo sincronizadas.');
        if (msg) msg.innerText = r.message;
      } else {
        toast.error((r && r.message) || 'Error al sincronizar hojas.');
        if (msg) msg.innerText = (r && r.message) || 'Error al procesar.';
      }
    } catch (e) {
      if (btn) { btn.disabled = false; btn.innerHTML = '<span class="material-symbols-outlined">sync</span> Sincronizar Hojas por Modo de Trabajo'; }
      toast.error('Error al sincronizar hojas por modo de trabajo: ' + (e.message || e));
    }
  }

  async function generarIndicadores() {
    return generarHojasPorModo();
  }

  // ─── REPOSITORIO DE EMOJIS (ADMIN) ───────────────────────────────────────────
  function addEmojiRow() { tEmojis.push({ tipo: 'VARIABLE', nombre: '', emoji: '' }); renderEmojis(); }
  function rmEmoji(i) { tEmojis.splice(i, 1); renderEmojis(); }

  function renderEmojis() {
    const c = document.getElementById('emoji-list-container');
    if (!c) return;
    if (tEmojis.length === 0) {
      c.innerHTML = '<span style="color:var(--on-surface-variant);font-size:12px;">Sin emojis configurados.</span>';
      return;
    }
    c.innerHTML = tEmojis.map((e, i) => `
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <select style="width:110px;" onchange="tEmojis[${i}].tipo=this.value;">
          <option value="VARIABLE" ${e.tipo === 'VARIABLE' ? 'selected' : ''}>Variable</option>
          <option value="MODO" ${e.tipo === 'MODO' ? 'selected' : ''}>Modo</option>
          <option value="CAMPAÑA" ${e.tipo === 'CAMPAÑA' ? 'selected' : ''}>Campaña</option>
        </select>
        <input type="text" class="free-text" placeholder="Nombre exacto (modo/campaña en MAYÚSCULAS)" value="${escHtml(e.nombre)}"
          style="flex:1;min-width:160px;" oninput="tEmojis[${i}].nombre=this.value;">
        <input type="text" class="free-text" placeholder="Emoji" value="${escHtml(e.emoji)}"
          style="width:70px;text-align:center;" oninput="tEmojis[${i}].emoji=this.value;">
        <button type="button" onclick="rmEmoji(${i})" class="btn-mini" style="color:var(--danger);" title="Eliminar">✕</button>
      </div>`).join('');
  }

  async function saveEmojis() {
    const btn = document.querySelector('[onclick="saveEmojis()"]');
    const msg = document.getElementById('emoji-msg');
    if (btn) btn.disabled = true;
    try {
      const r = await api.guardarEmojis(tEmojis);
      if (btn) btn.disabled = false;
      if (r.success) { toast.success(r.message); if (msg) msg.innerText = r.message; }
      else { toast.error(r.message); if (msg) msg.innerText = r.message; }
    } catch (e) {
      if (btn) btn.disabled = false;
      toast.error('Error guardando emojis.');
    }
  }

  // ─── DESTINATARIOS DE REPORTES PROGRAMADOS ──────────────────────────────────
  function addDestRow() { tDest.push({ chatId: '', frecuencia: 'DIARIO', activo: true }); renderDest(); }
  function rmDest(i) { tDest.splice(i, 1); renderDest(); }
  function toggleDest(i) { tDest[i].activo = !tDest[i].activo; renderDest(); }

  function renderDest() {
    const c = document.getElementById('dest-list-container');
    if (!c) return;
    if (tDest.length === 0) {
      c.innerHTML = '<span style="color:var(--on-surface-variant);font-size:12px;">Sin destinatarios. Agregue al menos un Chat ID de Telegram.</span>';
      return;
    }
    c.innerHTML = tDest.map((d, i) => `
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <input type="text" class="free-text" placeholder="Chat ID de Telegram (ej: -1001234567890)" value="${escHtml(d.chatId)}"
          style="flex:1;min-width:180px;" oninput="tDest[${i}].chatId=this.value;">
        <select style="width:120px;" onchange="tDest[${i}].frecuencia=this.value;">
          <option value="DIARIO" ${d.frecuencia === 'DIARIO' ? 'selected' : ''}>Diario</option>
          <option value="SEMANAL" ${d.frecuencia === 'SEMANAL' ? 'selected' : ''}>Semanal</option>
        </select>
        <button type="button" class="oblig-toggle ${d.activo ? 'on' : ''}" onclick="toggleDest(${i})">
          <span class="material-symbols-outlined" style="font-size:15px;">${d.activo ? 'check_circle' : 'radio_button_unchecked'}</span>
          Activo ${d.activo ? 'SÍ' : 'NO'}
        </button>
        <button type="button" onclick="rmDest(${i})" class="btn-mini" style="color:var(--danger);" title="Eliminar">✕</button>
      </div>`).join('');
  }

  async function saveDest() {
    const btn = document.querySelector('[onclick="saveDest()"]');
    const msg = document.getElementById('dest-msg');
    if (btn) btn.disabled = true;
    try {
      const r = await api.guardarDestinatarios(tDest);
      if (btn) btn.disabled = false;
      if (r.success) { toast.success(r.message); if (msg) msg.innerText = r.message; }
      else { toast.error(r.message); if (msg) msg.innerText = r.message; }
    } catch (e) {
      if (btn) btn.disabled = false;
      toast.error('Error guardando destinatarios.');
    }
  }

  async function instalarTriggers() {
    const btn = document.querySelector('[onclick="instalarTriggers()"]');
    const msg = document.getElementById('dest-msg');
    if (btn) { btn.disabled = true; btn.innerText = 'Instalando...'; }
    try {
      const r = await api.instalarTriggersReportes();
      if (btn) { btn.disabled = false; btn.innerHTML = '<span class="material-symbols-outlined">schedule</span> Instalar Triggers'; }
      if (r.success) { toast.success(r.message); if (msg) msg.innerText = r.message; }
      else { toast.error(r.message); if (msg) msg.innerText = r.message; }
    } catch (e) {
      if (btn) { btn.disabled = false; btn.innerHTML = '<span class="material-symbols-outlined">schedule</span> Instalar Triggers'; }
      toast.error('Error instalando triggers.');
    }
  }

  // ─── BOT PRIVADO TELEGRAM (SOLO ADMIN / COORDINADORES) ──────────────────────
  async function generarPinBotPrivado() {
    const box = document.getElementById('bot-pin-box');
    try {
      const r = await api.generarPinBotPrivado({
        userId: cUser?.id || cUser?.u || 'coord',
        email: cUser?.u || cUser?.n || '',
        role: cUser?.r || 'Coordinador'
      });
      if (!r?.success) {
        toast.error(r?.message || 'No se pudo generar el PIN.');
        return;
      }
      if (box) {
        box.style.display = 'block';
        box.innerHTML = `
          <div style="font-weight:700;margin-bottom:4px;">🔑 PIN generado (válido por 10 min):</div>
          <div style="font-size:20px;font-weight:900;letter-spacing:3px;font-family:monospace;color:#38bdf8;">${escHtml(r.pin)}</div>
          <div style="margin-top:4px;">Envía en chat privado al bot de Oriana: <code style="background:rgba(0,0,0,0.35);padding:2px 6px;border-radius:6px;">${escHtml(r.command)}</code></div>
        `;
      }
      toast.success('PIN de vinculación generado (10 min).');
    } catch (e) {
      toast.error('Error generando PIN del Bot Privado.');
    }
  }

  async function activarWebhookBotPrivado() {
    try {
      const res = await fetch('/api/oriana/telegram-webhook', { method: 'PUT' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || 'No se pudo activar el webhook.');
        return;
      }
      toast.success(data.message || 'Webhook activado correctamente.');
    } catch (e) {
      toast.error('Error de conexión activando webhook de Telegram.');
    }
  }

  async function loadBotAutorizados() {
    const c = document.getElementById('bot-auth-list');
    if (!c) return;
    try {
      const list = await api.obtenerBotAutorizados();
      if (!Array.isArray(list) || list.length === 0) {
        c.innerHTML = '<span style="color:var(--on-surface-variant);">Aún no hay coordinadores vinculados al chat privado.</span>';
        return;
      }
      c.innerHTML = list.map(u => `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 10px;border-radius:10px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);">
          <div>
            <strong>${escHtml(u.user_email)}</strong> <span style="opacity:0.7;">(${escHtml(u.user_role)})</span>
            <div style="font-size:11px;opacity:0.65;">Telegram: ${escHtml(u.telegram_name || '')} ${u.telegram_username ? '@' + escHtml(u.telegram_username) : ''} · Chat ${escHtml(u.chat_id)}</div>
          </div>
          <button type="button" class="btn-mini" style="color:var(--danger);" onclick="revocarBotAutorizado('${escHtml(u.chat_id)}')">Revocar</button>
        </div>
      `).join('');
    } catch (e) {
      c.innerHTML = '<span style="color:var(--on-surface-variant);">Sin acceso a lista de vinculados.</span>';
    }
  }

  async function revocarBotAutorizado(chatId) {
    if (!confirm('¿Revocar acceso al Bot Privado para este chat?')) return;
    try {
      const r = await api.revocarBotAutorizado(chatId);
      if (r?.success) {
        toast.success(r.message || 'Acceso revocado.');
        loadBotAutorizados();
      } else {
        toast.error(r?.message || 'No se pudo revocar.');
      }
    } catch (e) {
      toast.error('Error revocando acceso.');
    }
  }

  // ─── EDICIÓN AUDITADA DE REPORTES (COORDINADOR / ADMIN) ─────────────────────
  async function editarRegistroAuditadoPrompt(rowId, curEfec, curFall, curCamp) {
    const newEfStr = prompt(`Corregir Efectivas (Registro #${rowId}):`, String(curEfec ?? 0));
    if (newEfStr === null) return;
    const newFaStr = prompt(`Corregir Fallidas / Incidencias (Registro #${rowId}):`, String(curFall ?? 0));
    if (newFaStr === null) return;
    const newCamp = prompt(`Campaña / Descripción (Registro #${rowId}):`, String(curCamp ?? ''));
    if (newCamp === null) return;
    const motivo = prompt('Motivo obligatorio de la corrección auditada (mínimo 5 caracteres):', '');
    if (motivo === null) return;
    if (motivo.trim().length < 5) {
      toast.error('Debes escribir un motivo de al menos 5 caracteres para auditoría.');
      return;
    }
    try {
      const r = await api.editarRegistroAuditado({
        registroId: rowId,
        efectivas: Number(newEfStr) || 0,
        fallidas: Number(newFaStr) || 0,
        campana: newCamp.trim(),
        motivo: motivo.trim(),
        editorEmail: cUser?.u || cUser?.n || 'Coordinación',
        editorRole: cUser?.r || 'Coordinador'
      });
      if (r?.success) {
        toast.success(r.message || 'Registro actualizado y auditado.');
        loadTablaValidacion('REGULAR');
      } else {
        toast.error(r?.message || 'No se pudo corregir el registro.');
      }
    } catch (e) {
      toast.error('Error aplicando corrección auditada.');
    }
  }

  // ─── TABLAS DE VALIDACIÓN (UNIFICADAS) ──────────────────────────────────────

  async function loadTablaValidacion(tipo, pageOverride) {
    const isAn      = tipo === 'ANALISTAS';
    const pageVar   = isAn ? 'currPageAn' : 'currPage';
    const tableId   = isAn ? 'admin-table-an' : 'admin-table';
    const rowsId    = isAn ? 'rows-per-page-an' : 'rows-per-page';
    const f1Id      = isAn ? 'filter-1-an'      : 'filter-1';
    const fdId      = isAn ? 'filter-date-an'   : 'filter-date';
    const msDrop    = isAn ? 'ms-dropdown-modos-an' : 'ms-dropdown-modos';
    const msOps     = isAn ? 'ms-dropdown-ops-an'   : 'ms-dropdown-ops';
    const msTurnos  = isAn ? 'ms-dropdown-turnos-an': 'ms-dropdown-turnos';
    const pageInpId = isAn ? 'curr-page-input-an'   : 'curr-page-input';
    const totalPgId = isAn ? 'total-pages-an'        : 'total-pages';
    const totalRcId = isAn ? 'total-records-an'      : 'total-records';
    const btnPrevId = isAn ? 'btn-prev-an'           : 'btn-prev';
    const btnNextId = isAn ? 'btn-next-an'           : 'btn-next';
    const colSpan   = isAn ? 10 : 11;

    if (pageOverride) {
      if (isAn) currPageAn = pageOverride;
      else      currPage   = pageOverride;
    }
    const paginaActual = isAn ? currPageAn : currPage;

    const cant    = parseInt(document.getElementById(rowsId).value);
    const f1      = document.getElementById(f1Id)?.value || '';
    const fd      = document.getElementById(fdId)?.value || '';
    const arrM    = getSelectedMs(msDrop);
    const arrO    = getSelectedMs(msOps);
    const arrT    = getSelectedMs(msTurnos);

    const tb = document.querySelector(`#${tableId} tbody`);
    if (tb) tb.innerHTML = `<tr><td colspan="${colSpan}" style="text-align:center;padding:20px;">Buscando...</td></tr>`;

    try {
      const res = await api.obtenerRegistrosAdmin(paginaActual, cant, f1, '', fd, arrM, arrO, tipo, arrT);
      if (!tb) return;
      tb.innerHTML = '';

      if (isAn) { totalPAn = res.totalPaginas; currPageAn = res.paginaActual; }
      else       { totalP   = res.totalPaginas; currPage   = res.paginaActual; }

      document.getElementById(pageInpId).value   = res.paginaActual;
      document.getElementById(totalPgId).innerText = res.totalPaginas;
      document.getElementById(totalRcId).innerText = res.totalRegistros;
      document.getElementById(btnPrevId).disabled  = res.paginaActual <= 1;
      document.getElementById(btnNextId).disabled  = res.paginaActual >= res.totalPaginas;

      if (res.datos.length === 0) {
        tb.innerHTML = `<tr><td colspan="${colSpan}" style="text-align:center;">Sin resultados</td></tr>`;
        return;
      }

      if (isAn) renderFilasAnalistas(tb, res.datos);
      else       renderFilasRegulares(tb, res.datos);
    } catch (e) {
      if (tb) tb.innerHTML = `<tr><td colspan="${colSpan}" style="color:red;text-align:center;">Error al cargar</td></tr>`;
      toast.error('Error cargando registros de validación.');
    }
  }

  function _getTurnoBadge(turno) {
    const t = String(turno).toUpperCase();
    if (t.includes('TARDE'))  return `<span class="badge badge-tarde">${turno}</span>`;
    return `<span class="badge badge-manana">${turno}</span>`;
  }

  function _getModeBadge(modo) {
    const m = String(modo).toUpperCase();
    let cls = 'mode-normal';
    if (m.includes('INCIDENCIA')) cls = 'mode-incidencia';
    else if (m.includes('ESEQUIBO')) cls = 'mode-esequibo';
    else if (m.includes('1X10'))     cls = 'mode-1x10';
    else if (m.includes('ANALISTA') || m.includes('CUALITATIV')) cls = 'mode-analista';
    return `<span class="mode-badge ${cls}">${modo}</span>`;
  }

  function renderFilasRegulares(tb, datos) {
    datos.forEach(r => {
      tb.innerHTML += `
        <tr data-row="${r.rowId}">
          <td style="font-family:monospace;font-size:12px;color:var(--on-surface-variant);">#${r.id}</td>
          <td style="font-size:13px;">${r.fecha}</td>
          <td style="font-weight:500;">${r.usuario}</td>
          <td>${_getTurnoBadge(r.turno)}</td>
          <td>${_getModeBadge(r.modo)}</td>
          <td style="font-size:13px;max-width:200px;">${r.campana}</td>
          <td class="text-center" style="font-weight:700;color:var(--secondary);">${r.efectivas}</td>
          <td class="text-center" style="color:var(--on-surface-variant);">${r.incidencias}</td>
          <td class="text-center"><input class="input-mini ve" type="number" value="${r.valEfec || ''}" placeholder="—"></td>
          <td class="text-center"><input class="input-mini vi" type="number" value="${r.valInc  || ''}" placeholder="—"></td>
          <td class="text-center">
            <div style="display:flex;gap:4px;justify-content:center;">
              <button class="btn-mini-save" onclick="saveRowValidacion(${r.rowId}, this, '.ve', '.vi')" title="Guardar validación">
                <span class="material-symbols-outlined">save</span>
              </button>
              <button class="btn-mini-save" style="background:rgba(245,158,11,0.18);color:#fbbf24;border-color:rgba(245,158,11,0.4);" onclick="editarRegistroAuditadoPrompt(${r.rowId}, ${Number(r.efectivas) || 0}, ${Number(r.incidencias) || 0}, '${String(r.campana || '').replace(/'/g, "\\'")}')" title="Corrección auditada (Admin / Coordinador)">
                <span class="material-symbols-outlined">edit</span>
              </button>
            </div>
          </td>
        </tr>`;
    });
  }

  function renderFilasAnalistas(tb, datos) {
    const calidades = ['Excelente (100%)', 'Bien (85%)', 'Mejorable (70%)', 'Normal (50%)', 'Deficiente (30%)', 'Mala (10%)', 'Pésima (0%)'];
    datos.forEach(r => {
      const opts = `<option value="">Seleccionar calidad...</option>` +
        calidades.map(q => `<option value="${q}" ${r.valInc === q ? 'selected' : ''}>${q}</option>`).join('');

      tb.innerHTML += `
        <tr data-row="${r.rowId}">
          <td style="font-family:monospace;font-size:12px;color:var(--on-surface-variant);">#${r.id}</td>
          <td style="font-size:13px;">${r.fecha}</td>
          <td style="font-weight:500;">${r.usuario}</td>
          <td>${_getTurnoBadge(r.turno)}</td>
          <td>${_getModeBadge(r.modo)}</td>
          <td style="font-size:13px;max-width:200px;">${r.campana}</td>
          <td class="text-center" style="font-weight:700;color:var(--primary);">${r.efectivas}</td>
          <td class="text-center"><input class="input-mini ve-an" type="number" value="${r.valEfec || ''}" placeholder="—"></td>
          <td><select class="vi-an" style="width:160px;padding:7px 10px;font-size:13px;">${opts}</select></td>
          <td class="text-center">
            <button class="btn-mini-save" onclick="saveRowValidacion(${r.rowId}, this, '.ve-an', '.vi-an')">
              <span class="material-symbols-outlined">save</span>
            </button>
          </td>
        </tr>`;
    });
  }

  // ─── ACCIONES DE VALIDACIÓN ──────────────────────────────────────────────────

  async function saveRowValidacion(rowId, btn, veClass, viClass) {
    const tr   = btn.closest('tr');
    const ve   = tr.querySelector(veClass).value;
    const vi   = tr.querySelector(viClass).value;
    const icon = btn.innerHTML;
    btn.innerHTML = '...';

    try {
      await api.guardarValidacionAdmin(rowId, ve, vi, cUser.u, cUser.r);
      btn.innerHTML = '✔';
      toast.success(`Fila #${rowId} validada correctamente.`);
      setTimeout(() => btn.innerHTML = icon, 1500);
    } catch (e) {
      btn.innerHTML = '❌';
      toast.error('No se pudo guardar la validación individual.');
      setTimeout(() => btn.innerHTML = icon, 1500);
    }
  }

  async function saveTableMasivo(tableId, veClass, viClass) {
    const list = [];
    document.querySelectorAll(`#${tableId} tbody tr`).forEach(tr => {
      const rowId = tr.getAttribute('data-row');
      const ve    = tr.querySelector(veClass)?.value;
      const vi    = tr.querySelector(viClass)?.value;
      if (rowId) list.push({ rowId: parseInt(rowId), efectivas: ve, incidencias: vi });
    });

    const btn  = document.querySelector(`[onclick="saveTable()"], [onclick="saveTableAn()"]`);
    if (btn) { btn.innerHTML = 'Guardando...'; btn.disabled = true; }

    try {
      await api.guardarValidacionMasiva(list, cUser.u, cUser.r);
      toast.success('Guardado masivo completado exitosamente.');
      if (btn) {
        btn.innerHTML = '💾 GUARDAR TODO (MASIVO)';
        btn.disabled = false;
      }
      const isAn = tableId.includes('-an');
      loadTablaValidacion(isAn ? 'ANALISTAS' : 'REGULARES');
    } catch (e) {
      toast.error('Error al realizar el guardado masivo.');
      if (btn) {
        btn.innerHTML = '💾 GUARDAR TODO (MASIVO)';
        btn.disabled = false;
      }
    }
  }

  // Alias para compatibilidad con los onclick del HTML
  function saveTable()   { saveTableMasivo('admin-table',    '.ve',    '.vi'); }
  function saveTableAn() { saveTableMasivo('admin-table-an', '.ve-an', '.vi-an'); }
  function loadTable(p)           { loadTablaValidacion('REGULARES', p); }
  function loadTableAnalistas(p)  { loadTablaValidacion('ANALISTAS', p); }
  function changePage(d)          { loadTablaValidacion('REGULARES', currPage   + d); }
  function changePageAn(d)        { loadTablaValidacion('ANALISTAS', currPageAn + d); }
  function jumpToPage()   { const p = parseInt(document.getElementById('curr-page-input').value); loadTablaValidacion('REGULARES', Math.min(Math.max(1, p), totalP)); }
  function jumpToPageAn() { const p = parseInt(document.getElementById('curr-page-input-an').value); loadTablaValidacion('ANALISTAS', Math.min(Math.max(1, p), totalPAn)); }

  // ─── EXPORTAR BD ─────────────────────────────────────────────────────────────
  async function doExport() {
    const b = document.getElementById('btn-exp');
    b.disabled = true; b.innerText = '...';

    try {
      const r = await api.generarReporteXLSX(
        document.getElementById('exp-f1').value,
        document.getElementById('exp-f2').value,
        document.getElementById('exp-modo').value
      );
      b.disabled = false; b.innerText = 'Generar Excel Completo';
      if (r.success) {
        const a  = document.createElement('a');
        a.href   = 'data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,' + r.base64;
        a.download = r.filename;
        a.click();
        toast.success(`Excel multi-pestaña descargado (${r.sheetsCount || 1} pestañas · ${r.totalRows || 0} registros).`);
      } else {
        toast.error(r.message);
      }
    } catch (e) {
      b.disabled = false; b.innerText = 'Generar Excel Completo';
      toast.error('Error al exportar base de datos.');
    }
  }

  // ─── MULTI-SELECT ESTADOS DE VENEZUELA & ECUACIÓN DE LLAMADAS ──────────────
  function syncEstadosValue(n) {
    const cbs = Array.from(document.querySelectorAll(`#ms-estados-opts-${n} input[type="checkbox"]:checked`));
    const vals = cbs.map(cb => cb.value);
    const hidden = document.getElementById(`estados_${n}`);
    const txt = document.getElementById(`ms-estados-txt-${n}`);
    if (hidden) hidden.value = vals.join(', ');
    if (txt) {
      if (vals.length === 0) {
        txt.innerText = 'Seleccione estados...';
        txt.style.color = '';
        txt.style.fontWeight = 'normal';
      } else if (vals.length <= 3) {
        txt.innerText = vals.join(', ');
        txt.style.color = 'var(--primary)';
        txt.style.fontWeight = '700';
      } else {
        txt.innerText = `${vals.length} estados seleccionados (${vals.slice(0, 2).join(', ')}...)`;
        txt.style.color = 'var(--primary)';
        txt.style.fontWeight = '700';
      }
    }
  }

  function selectAllEstados(n, checked) {
    document.querySelectorAll(`#ms-estados-opts-${n} input[type="checkbox"]`).forEach(cb => {
      cb.checked = checked;
    });
    syncEstadosValue(n);
  }

  function filterEstadosDrop(n, q) {
    const low = String(q || '').trim().toUpperCase();
    document.querySelectorAll(`#ms-estados-opts-${n} label`).forEach(lbl => {
      const est = String(lbl.getAttribute('data-est') || '').toUpperCase();
      lbl.style.display = (!low || est.includes(low)) ? '' : 'none';
    });
  }

  function syncCallsMath(n, idxTot, idxEf, idxFal, changedIdx) {
    const elTot = document.getElementById(`var_${n}_${idxTot}`);
    const elEf  = document.getElementById(`var_${n}_${idxEf}`);
    const elFal = document.getElementById(`var_${n}_${idxFal}`);
    const badge = document.getElementById(`math_badge_${n}`);
    if (!elTot || !elEf || !elFal || !badge) return;

    const rawTot = elTot.value.trim();
    const rawEf  = elEf.value.trim();
    const rawFal = elFal.value.trim();

    let tot = parseInt(rawTot) || 0;
    let ef  = parseInt(rawEf) || 0;
    let fal = parseInt(rawFal) || 0;

    // Auto-calcular Fallidas cuando el usuario escribe Totales o Efectivas
    if ((changedIdx === idxTot || changedIdx === idxEf) && rawTot !== '' && rawEf !== '') {
      if (tot >= ef) {
        fal = tot - ef;
        elFal.value = String(fal);
      }
    } else if (changedIdx === idxFal && rawEf !== '' && rawFal !== '' && rawTot === '') {
      tot = ef + fal;
      elTot.value = String(tot);
    }

    if (rawTot === '' && rawEf === '' && rawFal === '') {
      badge.style.background = 'rgba(59,130,246,0.1)';
      badge.style.border = '1px solid rgba(59,130,246,0.25)';
      badge.style.color = '#93c5fd';
      badge.innerHTML = 'ℹ️ Regla matemática activa: <b>Llamadas Efectivas + Llamadas Fallidas = Llamadas Totales</b>.';
      return;
    }

    if (ef + fal === tot) {
      const pct = tot > 0 ? Math.round((ef / tot) * 1000) / 10 : 0;
      badge.style.background = 'rgba(16,185,129,0.12)';
      badge.style.border = '1px solid rgba(16,185,129,0.35)';
      badge.style.color = '#6ee7b7';
      badge.innerHTML = `✅ Cuadra exacto: <b>${ef}</b> Efectivas + <b>${fal}</b> Fallidas = <b>${tot}</b> Totales (Efectividad: <b>${pct}%</b>)`;
    } else {
      const diff = (ef + fal) - tot;
      badge.style.background = 'rgba(239,68,68,0.14)';
      badge.style.border = '1px solid rgba(239,68,68,0.4)';
      badge.style.color = '#fca5a5';
      badge.innerHTML = `⛔ No cuadra: Efectivas (${ef}) + Fallidas (${fal}) = <b>${ef + fal}</b>, pero Totales es <b>${tot}</b> (diferencia: ${diff > 0 ? '+' + diff : diff}). Corrija antes de guardar.`;
    }
  }

  // ─── SEMÁFORO EN VIVO ASYS ↔ ORIANA ────────────────────────────────────────
  async function loadSemaforoCumplimiento() {
    const fechaInput = document.getElementById('semaforo-fecha');
    const fecha = (fechaInput && fechaInput.value) || getTodayVetYmd();
    if (fechaInput && !fechaInput.value) fechaInput.value = fecha;

    const kpisEl = document.getElementById('semaforo-kpis');
    const pendEl = document.getElementById('semaforo-pendientes');
    const okEl   = document.getElementById('semaforo-cumplieron');
    const extEl  = document.getElementById('semaforo-extra');
    if (!pendEl || !okEl) return;

    pendEl.innerHTML = '<span class="muted">Consultando ASYS y Oriana...</span>';
    okEl.innerHTML   = '<span class="muted">Consultando...</span>';

    try {
      const res = await api.obtenerSemaforoCumplimiento(fecha);
      if (!res || !res.success) {
        pendEl.innerHTML = '<span style="color:#fca5a5;">No se pudo calcular el cruce.</span>';
        return;
      }
      const r = res.resumen || {};
      const pctColor = r.pctCumplimiento >= 90 ? '#34d399' : (r.pctCumplimiento >= 60 ? '#fbbf24' : '#f87171');
      if (kpisEl) {
        kpisEl.innerHTML = `
          <div style="background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);border-radius:12px;padding:10px 12px;">
            <div style="font-size:11px;color:var(--on-surface-variant);">Presentes en ASYS</div>
            <div style="font-size:22px;font-weight:800;color:#fff;">${r.totalPresentesAsys || 0}</div>
          </div>
          <div style="background:rgba(16,185,129,0.08);border:1px solid rgba(16,185,129,0.25);border-radius:12px;padding:10px 12px;">
            <div style="font-size:11px;color:#6ee7b7;">Ya Reportaron</div>
            <div style="font-size:22px;font-weight:800;color:#34d399;">${r.cumplieron || 0}</div>
          </div>
          <div style="background:rgba(239,68,68,0.08);border:1px solid rgba(239,68,68,0.25);border-radius:12px;padding:10px 12px;">
            <div style="font-size:11px;color:#fca5a5;">Pendientes</div>
            <div style="font-size:22px;font-weight:800;color:#f87171;">${r.pendientes || 0}</div>
          </div>
          <div style="background:rgba(59,130,246,0.08);border:1px solid rgba(59,130,246,0.25);border-radius:12px;padding:10px 12px;">
            <div style="font-size:11px;color:#93c5fd;">% Cumplimiento</div>
            <div style="font-size:22px;font-weight:800;color:${pctColor};">${r.pctCumplimiento || 0}%</div>
          </div>`;
      }

      const cntPend = document.getElementById('sem-cnt-pend');
      const cntOk   = document.getElementById('sem-cnt-ok');
      if (cntPend) cntPend.innerText = String((res.pendientes || []).length);
      if (cntOk)   cntOk.innerText   = String((res.cumplieron || []).length);

      pendEl.innerHTML = (res.pendientes || []).length === 0
        ? '<span style="color:#6ee7b7;">🎉 ¡Todos los operadores presentes en ASYS ya entregaron su reporte!</span>'
        : res.pendientes.map(p => `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:7px 10px;border-radius:8px;background:rgba(15,23,42,0.55);border:1px solid rgba(239,68,68,0.2);">
              <div>
                <b style="color:#fff;">${escHtml(p.nombre)}</b>
                <div style="font-size:11px;color:var(--on-surface-variant);">${escHtml(p.sedeHorario)} · Entrada: ${escHtml(p.horaEntradaAsys)}</div>
              </div>
              <span style="font-size:10px;font-weight:700;padding:2px 7px;border-radius:999px;background:rgba(239,68,68,0.2);color:#fca5a5;">Salida ${escHtml(p.horaSalidaOficial)}</span>
            </div>`).join('');

      okEl.innerHTML = (res.cumplieron || []).length === 0
        ? '<span class="muted">Aún no hay reportes registrados hoy.</span>'
        : res.cumplieron.map(c => `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:7px 10px;border-radius:8px;background:rgba(15,23,42,0.55);border:1px solid rgba(16,185,129,0.2);">
              <div>
                <b style="color:#fff;">${escHtml(c.nombre)}</b>
                <div style="font-size:11px;color:var(--on-surface-variant);">${escHtml(c.modosReportados)} · ${c.reportesHoy} rep. (${escHtml(c.horaUltimoReporte)})</div>
              </div>
              <span style="font-size:10px;font-weight:700;padding:2px 7px;border-radius:999px;background:rgba(16,185,129,0.2);color:#6ee7b7;">OK</span>
            </div>`).join('');

      if (extEl) {
        const extras = res.sinEntradaConReporte || [];
        extEl.innerHTML = extras.length > 0
          ? `ℹ️ <b>${extras.length} persona(s)</b> enviaron reporte en Oriana sin entrada en ASYS hoy: ${extras.map(e => escHtml(e.nombre)).join(', ')}.`
          : '';
      }
    } catch (err) {
      pendEl.innerHTML = '<span style="color:#fca5a5;">Error consultando cruce ASYS ↔ Oriana.</span>';
    }
  }

  // ─── METAS DIARIAS POR MODO ────────────────────────────────────────────────
  async function loadMetasModos() {
    const container = document.getElementById('metas-list-container');
    if (!container) return;
    try {
      const saved = await api.obtenerMetasModos();
      const mapSaved = {};
      (Array.isArray(saved) ? saved : []).forEach(m => {
        if (m && m.modo) mapSaved[String(m.modo).trim().toUpperCase()] = m;
      });
      const modos = Object.keys(gConfig || {});
      gMetas = modos.map(modo => {
        const prev = mapSaved[modo.toUpperCase()];
        return {
          modo,
          meta_diaria: prev ? Number(prev.meta_diaria || 0) : 0,
          variable_objetivo: prev ? String(prev.variable_objetivo || '') : '',
          unidad_label: prev ? String(prev.unidad_label || 'unidades') : 'unidades',
          activo: prev ? (prev.activo !== false) : false
        };
      });
      renderMetasModos();
    } catch (e) {
      console.warn('Error cargando metas:', e);
    }
  }

  function renderMetasModos() {
    const container = document.getElementById('metas-list-container');
    if (!container) return;
    if (!gMetas.length) {
      container.innerHTML = '<span class="muted" style="font-size:12px;">Sin modos configurados.</span>';
      return;
    }
    container.innerHTML = gMetas.map((mt, idx) => {
      const vars = (gVariables && gVariables[mt.modo]) || [];
      const varOptions = [
        `<option value="" ${!mt.variable_objetivo ? 'selected' : ''}>Efectivas / Principal</option>`,
        `<option value="__REGISTROS__" ${mt.variable_objetivo === '__REGISTROS__' ? 'selected' : ''}>Cantidad de Reportes</option>`,
        ...vars.map(v => `<option value="${escHtml(v.variable)}" ${mt.variable_objetivo === v.variable ? 'selected' : ''}>Variable: ${escHtml(v.etiqueta || v.variable)}</option>`)
      ].join('');
      return `
        <div style="display:grid;grid-template-columns:1.3fr 90px 1.1fr 110px;gap:8px;align-items:center;padding:8px 10px;border-radius:10px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);">
          <div style="font-size:12px;font-weight:700;color:#e2e8f0;">${escHtml(mt.modo)}</div>
          <input type="number" min="0" value="${mt.meta_diaria || ''}" placeholder="Meta/día"
            oninput="gMetas[${idx}].meta_diaria=Number(this.value)||0;gMetas[${idx}].activo=(Number(this.value)||0)>0;"
            style="padding:6px 8px;font-size:12px;">
          <select onchange="gMetas[${idx}].variable_objetivo=this.value;" style="padding:6px 8px;font-size:12px;">
            ${varOptions}
          </select>
          <input type="text" class="free-text" value="${escHtml(mt.unidad_label)}" placeholder="unidad"
            oninput="gMetas[${idx}].unidad_label=this.value;"
            style="padding:6px 8px;font-size:12px;">
        </div>`;
    }).join('');
  }

  async function saveMetasModos() {
    const msg = document.getElementById('metas-msg');
    if (msg) msg.innerText = 'Guardando metas...';
    try {
      const r = await api.guardarMetasModos(gMetas, cUser.n || cUser.u || 'Admin');
      if (r.success) {
        toast.success(r.message);
        if (msg) { msg.style.color = '#6ee7b7'; msg.innerText = r.message; }
      } else {
        toast.error(r.message);
        if (msg) { msg.style.color = '#fca5a5'; msg.innerText = r.message; }
      }
    } catch (e) {
      toast.error('Error guardando metas diarias.');
      if (msg) { msg.style.color = '#fca5a5'; msg.innerText = 'Error al guardar metas.'; }
    }
  }

  // ─── PERSONALIZADOR COMPLETO DE MENSAJES TELEGRAM POR MODO ─────────────────
  function normalizeClientTgTpl(raw, modo) {
    const baseBlocks = (Array.isArray(raw && raw.bloques_orden) && raw.bloques_orden.length > 0)
      ? raw.bloques_orden
      : DEFAULT_TG_BLOCKS;
    const seen = new Set();
    const merged = [];
    baseBlocks.forEach(b => {
      if (!b || !b.key) return;
      const def = DEFAULT_TG_BLOCKS.find(d => d.key === b.key);
      seen.add(b.key);
      merged.push({
        key: b.key,
        label: b.label || (def ? def.label : b.key),
        emoji: b.emoji !== undefined ? b.emoji : (def ? def.emoji : '🔹'),
        visible: b.visible !== false
      });
    });
    DEFAULT_TG_BLOCKS.forEach(def => {
      if (!seen.has(def.key)) merged.push(Object.assign({}, def));
    });
    return {
      modo: modo || (raw && raw.modo) || '__DEFAULT__',
      enviar_telegram: raw ? (raw.enviar_telegram !== false) : true,
      titulo_personalizado: raw ? String(raw.titulo_personalizado || '') : '',
      mostrar_header: raw ? (raw.mostrar_header !== false) : true,
      mostrar_pie: raw ? (raw.mostrar_pie !== false) : true,
      texto_pie: raw ? String(raw.texto_pie || '') : '',
      bloques_orden: merged,
      variables_ocultas: Array.isArray(raw && raw.variables_ocultas) ? [...raw.variables_ocultas] : []
    };
  }

  async function loadTelegramTemplates() {
    const sel = document.getElementById('tg-tpl-modo-select');
    if (!sel) return;
    try {
      const list = await api.obtenerPlantillasTelegram();
      gTgTemplates = {};
      (Array.isArray(list) ? list : []).forEach(t => {
        if (t && t.modo) {
          gTgTemplates[t.modo] = normalizeClientTgTpl(t, t.modo);
        }
      });
      if (!gTgTemplates['__DEFAULT__']) {
        gTgTemplates['__DEFAULT__'] = normalizeClientTgTpl({}, '__DEFAULT__');
      }
      const prevVal = sel.value || '__DEFAULT__';
      sel.innerHTML = '<option value="__DEFAULT__">🌐 Plantilla General (Por Defecto)</option>';
      Object.keys(gConfig || {}).forEach(m => {
        const tpl = gTgTemplates[m];
        const statusTag = tpl ? (tpl.enviar_telegram ? ' [Personalizado]' : ' [🔇 Oculto en Telegram]') : '';
        sel.add(new Option(`${m}${statusTag}`, m));
      });
      if (Array.from(sel.options).some(o => o.value === prevVal)) sel.value = prevVal;
      handleTgTplModeChange();
    } catch (e) {
      console.warn('Error cargando plantillas Telegram:', e);
    }
  }

  function handleTgTplModeChange() {
    const sel = document.getElementById('tg-tpl-modo-select');
    if (!sel) return;
    const modo = sel.value || '__DEFAULT__';
    const base = gTgTemplates[modo] || gTgTemplates['__DEFAULT__'] || {};
    activeTgTemplate = normalizeClientTgTpl(JSON.parse(JSON.stringify(base)), modo);

    const chkEnv = document.getElementById('tg-tpl-enviar');
    const chkHdr = document.getElementById('tg-tpl-header');
    const chkPie = document.getElementById('tg-tpl-pie');
    const inpTit = document.getElementById('tg-tpl-titulo');
    const inpPie = document.getElementById('tg-tpl-texto-pie');
    if (chkEnv) chkEnv.checked = activeTgTemplate.enviar_telegram !== false;
    if (chkHdr) chkHdr.checked = activeTgTemplate.mostrar_header !== false;
    if (chkPie) chkPie.checked = activeTgTemplate.mostrar_pie !== false;
    if (inpTit) inpTit.value = activeTgTemplate.titulo_personalizado || '';
    if (inpPie) inpPie.value = activeTgTemplate.texto_pie || '';

    renderTgTplVarsChecks();
    renderTgTplBlocks();
    updateTgTplStateAndPreview();
  }

  function renderTgTplVarsChecks() {
    const box = document.getElementById('tg-tpl-vars-box');
    const list = document.getElementById('tg-tpl-vars-checks');
    if (!box || !list || !activeTgTemplate) return;
    const modo = activeTgTemplate.modo;
    const vars = (modo !== '__DEFAULT__' && gVariables && gVariables[modo]) ? gVariables[modo] : [];
    if (vars.length === 0) {
      box.classList.add('hidden');
      list.innerHTML = '';
      return;
    }
    box.classList.remove('hidden');
    const hiddenSet = new Set((activeTgTemplate.variables_ocultas || []).map(v => v.toLowerCase()));
    list.innerHTML = vars.map(v => {
      const isVisible = !hiddenSet.has(String(v.variable).toLowerCase());
      return `<label style="display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:8px;background:rgba(15,23,42,0.55);border:1px solid rgba(255,255,255,0.1);font-size:12px;cursor:pointer;">
        <input type="checkbox" ${isVisible ? 'checked' : ''} onchange="toggleTgTplHiddenVar('${escHtml(v.variable)}', this.checked)">
        ${escHtml(v.etiqueta || v.variable)}
      </label>`;
    }).join('');
  }

  function toggleTgTplHiddenVar(varName, isVisible) {
    if (!activeTgTemplate) return;
    const set = new Set(activeTgTemplate.variables_ocultas || []);
    if (isVisible) set.delete(varName);
    else set.add(varName);
    activeTgTemplate.variables_ocultas = Array.from(set);
    renderTgLivePreview();
  }

  function moveTgBlock(idx, delta) {
    if (!activeTgTemplate) return;
    const arr = activeTgTemplate.bloques_orden;
    const target = idx + delta;
    if (target < 0 || target >= arr.length) return;
    const tmp = arr[idx];
    arr[idx] = arr[target];
    arr[target] = tmp;
    renderTgTplBlocks();
    renderTgLivePreview();
  }

  function renderTgTplBlocks() {
    const c = document.getElementById('tg-tpl-blocks-list');
    if (!c || !activeTgTemplate) return;
    c.innerHTML = activeTgTemplate.bloques_orden.map((b, i) => `
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:6px 8px;border-radius:8px;background:rgba(15,23,42,0.5);border:1px solid rgba(255,255,255,0.08);opacity:${b.visible ? '1' : '0.55'};">
        <button type="button" class="btn-mini" onclick="moveTgBlock(${i}, -1)" ${i === 0 ? 'disabled' : ''} title="Subir">↑</button>
        <button type="button" class="btn-mini" onclick="moveTgBlock(${i}, 1)" ${i === activeTgTemplate.bloques_orden.length - 1 ? 'disabled' : ''} title="Bajar">↓</button>
        <label style="display:inline-flex;align-items:center;gap:5px;font-size:12px;cursor:pointer;min-width:85px;">
          <input type="checkbox" ${b.visible ? 'checked' : ''} onchange="activeTgTemplate.bloques_orden[${i}].visible=this.checked;renderTgTplBlocks();renderTgLivePreview();">
          ${b.visible ? 'Visible' : 'Oculto'}
        </label>
        <input type="text" class="free-text" value="${escHtml(b.emoji)}" oninput="activeTgTemplate.bloques_orden[${i}].emoji=this.value;renderTgLivePreview();" style="width:46px;text-align:center;padding:4px;font-size:13px;" title="Emoji">
        <input type="text" class="free-text" value="${escHtml(b.label)}" oninput="activeTgTemplate.bloques_orden[${i}].label=this.value;renderTgLivePreview();" style="flex:1;min-width:140px;padding:4px 8px;font-size:12px;" title="Etiqueta">
        <span style="font-size:10px;color:var(--on-surface-variant);font-family:monospace;">${escHtml(b.key)}</span>
      </div>`).join('');
  }

  function updateTgTplStateAndPreview() {
    if (!activeTgTemplate) return;
    const chkEnv = document.getElementById('tg-tpl-enviar');
    const chkHdr = document.getElementById('tg-tpl-header');
    const chkPie = document.getElementById('tg-tpl-pie');
    const inpTit = document.getElementById('tg-tpl-titulo');
    const inpPie = document.getElementById('tg-tpl-texto-pie');
    activeTgTemplate.enviar_telegram = chkEnv ? chkEnv.checked : true;
    activeTgTemplate.mostrar_header  = chkHdr ? chkHdr.checked : true;
    activeTgTemplate.mostrar_pie     = chkPie ? chkPie.checked : true;
    activeTgTemplate.titulo_personalizado = inpTit ? inpTit.value.trim() : '';
    activeTgTemplate.texto_pie = inpPie ? inpPie.value.trim() : '';

    const banner = document.getElementById('tg-tpl-suppressed-banner');
    const box = document.getElementById('tg-tpl-details-box');
    if (banner && box) {
      if (activeTgTemplate.enviar_telegram) {
        banner.classList.add('hidden');
        box.classList.remove('hidden');
      } else {
        banner.classList.remove('hidden');
        box.classList.add('hidden');
      }
    }
    renderTgLivePreview();
  }

  function renderTgLivePreview() {
    const pre = document.getElementById('tg-tpl-preview');
    if (!pre || !activeTgTemplate) return;
    if (!activeTgTemplate.enviar_telegram) {
      pre.textContent = '🔇 Sin emisión a Telegram para este modo.';
      return;
    }
    const modoDemo = activeTgTemplate.modo === '__DEFAULT__' ? 'LLAMADA' : activeTgTemplate.modo;
    const varsDemo = (gVariables && gVariables[modoDemo]) || [];
    const hiddenSet = new Set((activeTgTemplate.variables_ocultas || []).map(v => v.toLowerCase()));
    const headerKeys = new Set(['operador', 'rol', 'jornada', 'fecha']);
    const lines = [];

    if (activeTgTemplate.mostrar_header) {
      lines.push(`📊 ${activeTgTemplate.titulo_personalizado || 'REPORTE DE OPERATIVIDAD'} 📊`);
      lines.push('➖➖➖➖➖➖➖➖➖➖');
    }
    activeTgTemplate.bloques_orden.filter(b => headerKeys.has(b.key) && b.visible).forEach(b => {
      const em = b.emoji ? b.emoji + ' ' : '';
      if (b.key === 'operador') lines.push(`${em}${b.label}: Operador Ejemplo`);
      if (b.key === 'rol') lines.push(`${em}${b.label}: Analista - Operador`);
      if (b.key === 'jornada') lines.push(`${em}${b.label}: ESEQUIBO (9:00 AM - 4:00 PM)`);
      if (b.key === 'fecha') lines.push(`${em}${b.label}: ${getTodayVetYmd()}`);
    });
    if (activeTgTemplate.mostrar_header || lines.length > 0) lines.push('➖➖➖➖➖➖➖➖➖➖\n');

    activeTgTemplate.bloques_orden.filter(b => !headerKeys.has(b.key) && b.visible).forEach(b => {
      const em = b.emoji ? b.emoji + ' ' : '';
      if (b.key === 'modo') lines.push(`🔹 ${b.label.toUpperCase()}: ${modoDemo}`);
      else if (b.key === 'indicador') lines.push(`   ${em}${b.label}: INDICADOR ASOCIADO`);
      else if (b.key === 'campana') lines.push(`   ${em}${b.label}: CAMPAÑA EJEMPLO`);
      else if (b.key === 'variables') {
        if (varsDemo.length > 0) {
          varsDemo.forEach(v => {
            if (hiddenSet.has(String(v.variable).toLowerCase())) return;
            lines.push(`${v.padre ? '      └' : '   📊'} ${v.etiqueta || v.variable}: 120`);
          });
        } else {
          lines.push(`   📊 Variable Ejemplo: 45`);
        }
      }
      else if (b.key === 'llamadas_efectivas' && varsDemo.length === 0) lines.push(`   ${em}${b.label}: 42`);
      else if (b.key === 'llamadas_totales' && varsDemo.length === 0) lines.push(`   ${em}${b.label}: 180`);
      else if (b.key === 'efectividad_pct') lines.push(`   ${em}${b.label}: 23.3%`);
      else if (b.key === 'incidencias' && varsDemo.length === 0) lines.push(`   ${em}${b.label}: 5`);
      else if (b.key === 'estados') lines.push(`   ${em}${b.label}: CARABOBO, LARA, MIRANDA`);
      else if (b.key === 'detalles') lines.push(`   ${em}${b.label}: Jornada completada sin novedades`);
    });

    if (activeTgTemplate.mostrar_pie) {
      lines.push('\n➖➖➖➖➖➖➖➖➖➖');
      lines.push('📋 TOTAL ACTIVIDADES REPORTADAS: 1');
      if (activeTgTemplate.texto_pie) lines.push(`\n${activeTgTemplate.texto_pie}`);
    }
    pre.textContent = lines.join('\n');
  }

  async function saveTgTemplate() {
    if (!activeTgTemplate) return;
    updateTgTplStateAndPreview();
    const msg = document.getElementById('tg-tpl-msg');
    if (msg) msg.innerText = 'Guardando personalización...';
    try {
      const r = await api.guardarPlantillaTelegram(activeTgTemplate, cUser.n || cUser.u || 'Admin');
      if (r.success) {
        gTgTemplates[activeTgTemplate.modo] = normalizeClientTgTpl(r.template || activeTgTemplate, activeTgTemplate.modo);
        toast.success(r.message);
        if (msg) { msg.style.color = '#6ee7b7'; msg.innerText = r.message; }
        await loadTelegramTemplates();
      } else {
        toast.error(r.message);
        if (msg) { msg.style.color = '#fca5a5'; msg.innerText = r.message; }
      }
    } catch (e) {
      toast.error('Error guardando personalización de Telegram.');
      if (msg) { msg.style.color = '#fca5a5'; msg.innerText = 'Error al guardar.'; }
    }
  }