'use client';

import { useEffect } from 'react';

interface ReportPayload {
  module?: string;
  route?: string;
  actionTrigger: string;
  message: string;
  stack?: string;
  httpStatus?: number | null;
  severity?: 'critical' | 'error' | 'warning';
  source?: 'client' | 'api' | 'spa';
  context?: Record<string, any>;
}

const RECENT_SENT = new Map<string, number>();
const BURST_WINDOW_MS = 8000;

function shouldSkipBurst(key: string): boolean {
  const now = Date.now();
  const prev = RECENT_SENT.get(key);
  if (prev && now - prev < BURST_WINDOW_MS) return true;
  RECENT_SENT.set(key, now);
  if (RECENT_SENT.size > 100) {
    RECENT_SENT.forEach((ts, k) => {
      if (now - ts > BURST_WINDOW_MS * 2) RECENT_SENT.delete(k);
    });
  }
  return false;
}

export function GlobalErrorMonitor() {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const win = window as any;
    if (win.__nexusErrorMonitorInstalled) return;
    win.__nexusErrorMonitorInstalled = true;

    const nativeFetch = window.fetch.bind(window);

    const sendErrorReport = (payload: ReportPayload) => {
      try {
        const cleanMsg = String(payload.message || '').trim();
        if (!cleanMsg) return;
        const route = payload.route || window.location.pathname || '/';
        const key = `${payload.actionTrigger}|${payload.httpStatus ?? ''}|${cleanMsg.slice(0, 120)}`;
        if (shouldSkipBurst(key)) return;

        // Enviar usando nativeFetch para evitar cualquier recursión
        nativeFetch('/api/admin/error-logs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          keepalive: true,
          body: JSON.stringify({
            ...payload,
            route,
            context: {
              ...(payload.context || {}),
              href: window.location.pathname + window.location.search,
            },
          }),
        }).catch(() => {
          // Silencioso: el monitor de errores nunca debe interrumpir al usuario
        });
      } catch {
        // Silencioso
      }
    };

    // Exponer helper global opcional para reportes manuales desde módulos o iframes
    win.nexusReportError = sendErrorReport;

    // 1. Capturar errores JS no controlados
    const handleWindowError = (event: ErrorEvent) => {
      const msg = event.message || event.error?.message || 'Error de ejecución en navegador';
      // Ignorar ruido benigno del navegador
      if (msg.includes('ResizeObserver loop')) return;
      const loc = event.filename ? `${event.filename.split('/').pop()}:${event.lineno}:${event.colno}` : 'window.onerror';
      sendErrorReport({
        actionTrigger: `JS:${loc}`,
        message: msg,
        stack: event.error?.stack || '',
        severity: 'error',
        source: 'client',
      });
    };

    // 2. Capturar promesas rechazadas sin catch
    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      const msg =
        typeof reason === 'string'
          ? reason
          : reason?.message || reason?.error || 'Promesa rechazada sin manejar';
      if (String(msg).includes('AbortError') || String(msg).includes('The user aborted a request')) return;
      sendErrorReport({
        actionTrigger: 'JS:unhandledrejection',
        message: String(msg),
        stack: reason?.stack || '',
        severity: 'error',
        source: 'client',
      });
    };

    // 3. Recibir reportes de error desde iframes embebidos (ASYS, Briana, Oriana)
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const d = event.data;
      if (d && d.type === 'NEXUS_SESSION_EXPIRED') {
        if (!window.location.pathname.startsWith('/login')) {
          window.location.href = '/login?expired=1';
        }
        return;
      }
      if (d && d.type === 'NEXUS_REPORT_ERROR' && d.message) {
        sendErrorReport({
          module: d.module,
          route: d.route || window.location.pathname,
          actionTrigger: d.actionTrigger || 'SPA:error',
          message: String(d.message),
          stack: d.stack ? String(d.stack) : '',
          httpStatus: typeof d.httpStatus === 'number' ? d.httpStatus : null,
          severity: d.severity || 'error',
          source: 'spa',
          context: d.context || {},
        });
      }
    };

    // 4. Interceptar llamadas fetch a /api/* que respondan con error (400/403/404/500) o fallo de red
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method || (typeof input === 'object' && 'method' in input ? input.method : 'GET') || 'GET').toUpperCase();

      const isInternalApi =
        (urlStr.startsWith('/api/') || urlStr.startsWith(window.location.origin + '/api/')) &&
        !urlStr.includes('/api/admin/error-logs');

      try {
        const res = await nativeFetch(input, init);

        if (isInternalApi && res.status >= 400) {
          const parsedUrl = new URL(urlStr, window.location.origin);
          const apiPath = parsedUrl.pathname;
          const actionParam = parsedUrl.searchParams.get('action');

          // Ignorar 401 esperados en /login o endpoints de sondeo al cerrar sesión
          const isBackgroundPoll = apiPath === '/api/notificaciones' || apiPath === '/api/encuestas';
          const isExpectedUnauth =
            res.status === 401 &&
            (window.location.pathname.startsWith('/login') ||
              window.location.pathname.startsWith('/unauthorized') ||
              apiPath === '/api/auth/me' ||
              isBackgroundPoll);

          if (!isExpectedUnauth) {
            const actionLabel = actionParam ? `${method} ${apiPath}?action=${actionParam}` : `${method} ${apiPath}`;
            res
              .clone()
              .json()
              .then((body) => {
                const errMsg = body?.error || body?.message || body?.mensaje || `HTTP ${res.status} ${res.statusText || ''}`.trim();
                sendErrorReport({
                  actionTrigger: actionLabel,
                  message: String(errMsg),
                  httpStatus: res.status,
                  severity: res.status >= 500 ? 'critical' : res.status === 403 ? 'warning' : 'error',
                  source: 'api',
                  context: {
                    apiPath,
                    method,
                    status: res.status,
                    page: window.location.pathname,
                  },
                });
              })
              .catch(() => {
                sendErrorReport({
                  actionTrigger: actionLabel,
                  message: `HTTP ${res.status} en ${apiPath}`,
                  httpStatus: res.status,
                  severity: res.status >= 500 ? 'critical' : 'error',
                  source: 'api',
                  context: { apiPath, method, status: res.status },
                });
              });
          }
        }

        return res;
      } catch (netErr: any) {
        if (isInternalApi && netErr?.name !== 'AbortError') {
          const parsedUrl = new URL(urlStr, window.location.origin);
          const isPollNoise =
            (parsedUrl.pathname === '/api/notificaciones' || parsedUrl.pathname === '/api/encuestas') &&
            ['Failed to fetch', 'Load failed'].includes(String(netErr?.message || ''));
          if (!isPollNoise && (typeof document === 'undefined' || document.visibilityState !== 'hidden')) {
            sendErrorReport({
              actionTrigger: `${method} ${parsedUrl.pathname}`,
              message: netErr?.message || 'Fallo de red al contactar la API',
              severity: 'critical',
              source: 'client',
              context: { apiPath: parsedUrl.pathname, method },
            });
          }
        }
        throw netErr;
      }
    };

    window.addEventListener('error', handleWindowError);
    window.addEventListener('unhandledrejection', handleUnhandledRejection);
    window.addEventListener('message', handleMessage);

    return () => {
      window.removeEventListener('error', handleWindowError);
      window.removeEventListener('unhandledrejection', handleUnhandledRejection);
      window.removeEventListener('message', handleMessage);
      window.fetch = nativeFetch;
      win.__nexusErrorMonitorInstalled = false;
    };
  }, []);

  return null;
}
