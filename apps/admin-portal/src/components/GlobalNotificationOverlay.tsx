'use client';

import React, { useState, useEffect } from 'react';
import { ModalPortal } from './ModalPortal';
import {
  Bell,
  AlertTriangle,
  Info,
  CheckCircle2,
  X,
  ExternalLink,
  Volume2,
  Sparkles,
  ShieldAlert,
  CalendarRange,
  MapPin,
  Clock,
} from 'lucide-react';
import Link from 'next/link';

export function GlobalNotificationOverlay() {
  const [activeUrgentModal, setActiveUrgentModal] = useState<any | null>(null);
  const [toastAlert, setToastAlert] = useState<any | null>(null);
  const [lastSeenId, setLastSeenId] = useState<string | null>(null);

  const checkNotifications = async () => {
    try {
      if (typeof window !== 'undefined') {
        const p = window.location.pathname || '';
        if (p.startsWith('/login') || p.startsWith('/unauthorized')) return;
      }
      const res = await fetch('/api/notificaciones');
      if (res.status === 401 || !res.ok) return;

      const data = await res.json();
      if (!data.success || !Array.isArray(data.notificaciones)) return;

      const pendientes = data.notificaciones.filter((n: any) => n.estado === 'pendiente');

      // 1. Detectar avisos urgentes o con popup inmediato que aún no han sido confirmados por este usuario
      const urgent = pendientes.find(
        (n: any) =>
          (n.prioridad === 'urgente' || n.metadata?.popup === true) &&
          typeof window !== 'undefined' &&
          !localStorage.getItem(`nexus_ack_${n.id}`)
      );

      if (urgent) {
        // Si no está ya abierto en pantalla
        if (!activeUrgentModal || activeUrgentModal.id !== urgent.id) {
          setActiveUrgentModal(urgent);
        }
      } else {
        setActiveUrgentModal(null);
      }

      // 2. Detectar notificaciones nuevas para mostrar Toast flotante
      if (pendientes.length > 0) {
        const newest = pendientes[0];
        const storedLastId = sessionStorage.getItem('nexus_last_notif_seen');

        if (newest.id !== storedLastId && (!urgent || urgent.id !== newest.id)) {
          setToastAlert(newest);
          sessionStorage.setItem('nexus_last_notif_seen', newest.id);
          // Ocultar toast a los 8 segundos
          setTimeout(() => setToastAlert(null), 8000);
        }
      }
    } catch (e) {
      // Silenciar errores de sondeo en background
    }
  };

  useEffect(() => {
    checkNotifications();
    const interval = setInterval(checkNotifications, 15000); // Polling cada 15s
    return () => clearInterval(interval);
  }, []);

  const handleConfirmUrgent = async () => {
    if (!activeUrgentModal) return;
    try {
      // Registrar acknowledgment localmente para no repetir popups en avisos globales
      if (typeof window !== 'undefined') {
        localStorage.setItem(`nexus_ack_${activeUrgentModal.id}`, 'true');
      }

      // Si no es un aviso global compartido, actualizar estatus en BD
      if (activeUrgentModal.user_email !== 'global@impress.com') {
        await fetch('/api/notificaciones', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: activeUrgentModal.id,
            estado: 'completada',
            notas_resolucion: 'Aviso urgente confirmado y leído por el usuario en pantalla.',
          }),
        });
      }
      setActiveUrgentModal(null);
      checkNotifications();
    } catch (e) {
      console.error('Error confirming urgent notice:', e);
      setActiveUrgentModal(null);
    }
  };

  return (
    <>
      {/* ── 1. MODAL DE AVISO URGENTE (INTERRUPCIÓN TOTAL EN CUALQUIER VISTA) ── */}
      {activeUrgentModal && (
        <ModalPortal>
          <div className="fixed inset-0 z-[99999] bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-300 overflow-y-auto">
            {activeUrgentModal.metadata?.weeklySchedule ? (
              (() => {
                const meta = activeUrgentModal.metadata || {};
                const code = String(meta.sede_codigo || '').toUpperCase();
                const isVP = code === 'VICEPRESIDENCIA';
                const isEseq = code === 'ESEQUIBO';
                const theme = isVP
                  ? {
                      border: 'border-violet-400/90 ring-violet-500/30',
                      headerBg: 'from-violet-600 via-indigo-600 to-purple-700',
                      badge: 'bg-violet-950/90 text-violet-200 border-violet-400/50',
                      timeAccent: 'text-violet-300',
                      btn: 'from-violet-500 to-indigo-500 hover:from-violet-400 hover:to-indigo-400 text-white shadow-violet-900/50',
                      emoji: '🏛️',
                    }
                  : isEseq
                    ? {
                        border: 'border-sky-400/90 ring-sky-500/30',
                        headerBg: 'from-sky-500 via-blue-600 to-cyan-600',
                        badge: 'bg-sky-950/90 text-sky-200 border-sky-400/50',
                        timeAccent: 'text-sky-300',
                        btn: 'from-sky-500 to-cyan-500 hover:from-sky-400 hover:to-cyan-400 text-slate-950 shadow-sky-900/50',
                        emoji: '🏢',
                      }
                    : {
                        border: 'border-emerald-400/90 ring-emerald-500/30',
                        headerBg: 'from-emerald-500 via-teal-600 to-green-600',
                        badge: 'bg-emerald-950/90 text-emerald-200 border-emerald-400/50',
                        timeAccent: 'text-emerald-300',
                        btn: 'from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 shadow-emerald-900/50',
                        emoji: '📍',
                      };
                const tolMin = Number(meta.tolerancia_min ?? 0);

                return (
                  <div
                    className={`w-full max-w-xl bg-slate-900 border-2 ${theme.border} rounded-3xl shadow-2xl overflow-hidden ring-8 my-auto`}
                  >
                    {/* Banner superior de alto impacto visual */}
                    <div className={`bg-gradient-to-r ${theme.headerBg} px-6 py-6 text-white relative`}>
                      <div className="flex items-center justify-between gap-2 mb-3">
                        <span className={`inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider px-3 py-1 rounded-full border ${theme.badge}`}>
                          <CalendarRange className="w-3.5 h-3.5" />
                          PLANIFICACIÓN SEMANAL ASYS
                        </span>
                        {meta.semana_label && (
                          <span className="text-xs font-bold bg-black/25 px-3 py-1 rounded-full">
                            {meta.semana_label}
                          </span>
                        )}
                      </div>
                      <div className="text-xs uppercase tracking-widest text-white/80 font-semibold">
                        Tu ubicación asignada esta semana es:
                      </div>
                      <h3 className="text-2xl sm:text-3xl font-black tracking-tight mt-1 flex items-center gap-2.5">
                        <span>{theme.emoji}</span>
                        <span>{meta.sede_nombre || code || 'Sede Asignada'}</span>
                      </h3>
                    </div>

                    {/* Bloques grandes de Horario Entrada / Salida */}
                    <div className="p-6 space-y-5">
                      <div className="grid grid-cols-2 gap-3.5">
                        <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-center">
                          <div className="text-[11px] font-mono uppercase text-slate-400 flex items-center justify-center gap-1">
                            <Clock className="w-3.5 h-3.5 text-emerald-400" />
                            Hora de Entrada
                          </div>
                          <div className={`text-2xl sm:text-3xl font-black mt-1.5 tabular-nums ${theme.timeAccent}`}>
                            {meta.hora_entrada_12h || meta.hora_entrada || '09:00 a. m.'}
                          </div>
                          <div className="text-[10px] text-slate-500 mt-1">Hora oficial Venezuela (VET)</div>
                        </div>
                        <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-center">
                          <div className="text-[11px] font-mono uppercase text-slate-400 flex items-center justify-center gap-1">
                            <Clock className="w-3.5 h-3.5 text-amber-400" />
                            Hora de Salida
                          </div>
                          <div className="text-2xl sm:text-3xl font-black mt-1.5 tabular-nums text-white">
                            {meta.hora_salida_12h || meta.hora_salida || '04:00 p. m.'}
                          </div>
                          <div className="text-[10px] text-slate-500 mt-1">Salida antes requiere justificante</div>
                        </div>
                      </div>

                      {/* Aviso de Tolerancia y Geocerca */}
                      <div
                        className={`p-3.5 rounded-2xl border flex items-center gap-3 text-xs ${
                          tolMin === 0
                            ? 'bg-rose-950/40 border-rose-700/60 text-rose-200'
                            : 'bg-amber-950/40 border-amber-700/60 text-amber-200'
                        }`}
                      >
                        <AlertTriangle className="w-5 h-5 shrink-0 text-amber-400" />
                        <div>
                          <div className="font-bold">
                            {tolMin === 0
                              ? 'Puntualidad estricta (0 min de tolerancia)'
                              : `Tolerancia de entrada: ${tolMin} minutos`}
                          </div>
                          <div className="text-[11px] opacity-85 mt-0.5">
                            Marca tu entrada al llegar a <b>{meta.sede_nombre || code}</b> en ASYS. El sistema valida tu geocerca GPS y tu horario asignado automáticamente.
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono">
                        <span className="flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-slate-400" />
                          Módulo: <strong className="text-slate-200">ASYS</strong>
                        </span>
                        {meta.author_email && <span>Publicado por: {meta.author_email}</span>}
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-3 pt-3 border-t border-slate-800">
                        <Link
                          href="/asistencia"
                          onClick={handleConfirmUrgent}
                          className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5"
                        >
                          <span>Ir a ASYS</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </Link>
                        <button
                          type="button"
                          onClick={handleConfirmUrgent}
                          className={`px-6 py-3 rounded-xl bg-gradient-to-r ${theme.btn} font-black text-xs sm:text-sm shadow-xl transition-all cursor-pointer flex items-center gap-2`}
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          Confirmar mi Horario Semanal
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })()
            ) : (
            <div className="w-full max-w-lg bg-slate-900 border-2 border-amber-500/80 rounded-3xl shadow-2xl p-6 sm:p-8 space-y-6 relative ring-4 ring-amber-500/20 my-auto">
            {/* Header del Aviso */}
            <div className="flex items-center gap-3.5 border-b border-slate-800 pb-4">
              <div className="h-12 w-12 rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 shrink-0 animate-pulse">
                <ShieldAlert className="w-6 h-6" />
              </div>
              <div>
                <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-950 text-amber-300 border border-amber-800">
                  {activeUrgentModal.metadata?.broadcast ? '📢 Comunicado Global' : '🚨 Aviso Prioritario'}
                </span>
                <h3 className="text-lg font-black text-white tracking-tight mt-1">
                  {activeUrgentModal.titulo}
                </h3>
              </div>
            </div>

            {/* Contenido */}
            <div className="space-y-3">
              <p className="text-sm text-slate-200 leading-relaxed whitespace-pre-line bg-slate-950/60 p-4 rounded-2xl border border-slate-800/80">
                {activeUrgentModal.descripcion}
              </p>

              <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1 font-mono">
                <span>Módulo: <strong className="text-slate-200 uppercase">{activeUrgentModal.modulo}</strong></span>
                {activeUrgentModal.metadata?.author_email && (
                  <span>Emitido por: {activeUrgentModal.metadata.author_email}</span>
                )}
              </div>
            </div>

            {/* Acciones */}
            <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-800">
              {activeUrgentModal.enlace && activeUrgentModal.enlace !== '/' && (
                <Link
                  href={activeUrgentModal.enlace}
                  onClick={() => setActiveUrgentModal(null)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5"
                >
                  <span>Ir al recurso</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </Link>
              )}
              <button
                type="button"
                onClick={handleConfirmUrgent}
                className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-amber-600 to-yellow-600 hover:from-amber-500 hover:to-yellow-500 text-slate-950 font-black text-xs shadow-lg shadow-amber-900/40 transition-all cursor-pointer"
              >
                Entendido / Confirmar Lectura
              </button>
            </div>
          </div>
            )}
        </div>
        </ModalPortal>
      )}

      {/* ── 2. TOAST FLOTANTE PARA NOTIFICACIONES NUEVAS ── */}
      {toastAlert && !activeUrgentModal && (
        <div className="fixed top-20 right-4 z-[99990] max-w-sm w-full bg-slate-900/95 border border-blue-500/40 backdrop-blur-md rounded-2xl shadow-2xl p-4 flex items-start gap-3 animate-in slide-in-from-top-4 duration-300">
          <div className="h-9 w-9 rounded-xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-400 shrink-0 mt-0.5">
            <Bell className="w-4 h-4" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] font-mono uppercase text-blue-400 font-bold">
                {toastAlert.modulo}
              </span>
              <button
                onClick={() => setToastAlert(null)}
                className="text-slate-400 hover:text-white p-0.5"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <h4 className="text-xs font-bold text-white truncate">{toastAlert.titulo}</h4>
            <p className="text-[11px] text-slate-300 line-clamp-2 mt-0.5">{toastAlert.descripcion}</p>
          </div>
        </div>
      )}
    </>
  );
}
