'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  Database,
  Eye,
  Moon,
  RefreshCw,
  Shield,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { ModalPortal } from '@/components/ModalPortal';
import type { NexusRoleKey } from '@/lib/moduleFlags';

const NEXUS_ROLES_UI: { key: NexusRoleKey; label: string; rank: number }[] = [
  { key: 'fundador_dev', label: 'Fundador Dev', rank: 60 },
  { key: 'superadmin', label: 'Superadmin', rank: 50 },
  { key: 'admin', label: 'Admin', rank: 40 },
  { key: 'coordinador_general', label: 'Coord. General', rank: 38 },
  { key: 'coordinador', label: 'Coordinador', rank: 30 },
  { key: 'supervisor', label: 'Supervisor', rank: 20 },
  { key: 'analista_operador', label: 'Analista - Operador', rank: 10 },
  { key: 'transitorio', label: 'Visitante / Transitorio', rank: 5 },
];

interface DevCommandCenterButtonProps {
  isRealFounderDev: boolean;
  simulatedRole: NexusRoleKey | null;
}

export function DevCommandCenterButton({
  isRealFounderDev,
  simulatedRole,
}: DevCommandCenterButtonProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'health' | 'impersonate'>('health');
  const [loading, setLoading] = useState(false);
  const [health, setHealth] = useState<any>(null);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [switchingRole, setSwitchingRole] = useState<string | null>(null);
  const [runningAction, setRunningAction] = useState<string | null>(null);

  const loadHealth = async () => {
    setLoading(true);
    setMsg(null);
    try {
      const res = await fetch('/api/admin/dev-health');
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'No se pudo cargar telemetría.');
      setHealth(data);
    } catch (e: any) {
      setMsg({ type: 'error', text: e?.message || 'Error consultando salud del sistema.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && tab === 'health') {
      loadHealth();
    }
  }, [open, tab]);

  if (!isRealFounderDev) return null;

  const handleSelectSimulatedRole = async (roleKey: NexusRoleKey | null) => {
    setSwitchingRole(roleKey || 'fundador_dev');
    setMsg(null);
    try {
      const res = await fetch('/api/admin/dev-impersonate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: roleKey }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'No se pudo cambiar vista.');
      setOpen(false);
      router.refresh();
    } catch (e: any) {
      setMsg({ type: 'error', text: e?.message || 'Error activando vista previa.' });
    } finally {
      setSwitchingRole(null);
    }
  };

  const handleQuickNightClose = async () => {
    setRunningAction('night');
    setMsg(null);
    try {
      const res = await fetch('/api/asys/cron/night-close', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lookbackDays: 14, includeToday: true }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error);
      setMsg({ type: 'success', text: data.message });
      loadHealth();
    } catch (e: any) {
      setMsg({ type: 'error', text: e?.message || 'Error ejecutando cierre nocturno.' });
    } finally {
      setRunningAction(null);
    }
  };

  const handleLifecycleDryRun = async () => {
    setRunningAction('lifecycle');
    setMsg(null);
    try {
      const res = await fetch('/api/admin/lifecycle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ retentionDays: 90, dryRun: true }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error);
      setMsg({ type: 'success', text: 'Simulación de purga Lifecycle (>90d) ejecutada sin incidencias.' });
      loadHealth();
    } catch (e: any) {
      setMsg({ type: 'error', text: e?.message || 'Error ejecutando simulación Lifecycle.' });
    } finally {
      setRunningAction(null);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border font-bold text-xs transition-all cursor-pointer shadow-sm ${
          simulatedRole
            ? 'bg-amber-500/20 border-amber-400 text-amber-200 hover:bg-amber-500/30 animate-pulse'
            : 'bg-indigo-950/80 border-indigo-700/80 text-indigo-200 hover:bg-indigo-900/80 hover:text-white'
        }`}
        title="Dev Command Center: Monitor de Salud Unificado y Simulador Ver como otro rol"
      >
        {simulatedRole ? <Eye className="w-3.5 h-3.5 text-amber-300" /> : <Activity className="w-3.5 h-3.5 text-indigo-400" />}
        <span className="hidden lg:inline">{simulatedRole ? `Vista: ${simulatedRole}` : 'Salud & Dev'}</span>
      </button>

      {open && (
        <ModalPortal>
          <div
            className="fixed inset-0 z-[9999] bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200 overflow-y-auto"
            onClick={() => setOpen(false)}
          >
            <div
              className="relative w-full max-w-4xl max-h-[88vh] bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl flex flex-col overflow-hidden text-slate-100 my-auto"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between gap-3 bg-slate-950/70 shrink-0">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-xl bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center text-indigo-400">
                    <Activity className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-white flex items-center gap-2">
                      Dev Command Center
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-950 text-amber-300 border border-amber-700">
                        SOLO FUNDADOR DEV
                      </span>
                    </h2>
                    <p className="text-[11px] text-slate-400">
                      Monitor de salud en vivo (Supabase, ASYS, Oriana, Errores) y simulador de permisos por rol
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Tabs */}
              <div className="px-6 py-2.5 border-b border-slate-800/80 bg-slate-900/90 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setTab('health')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                      tab === 'health'
                        ? 'bg-indigo-600 text-white shadow'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    <Database className="w-3.5 h-3.5" />
                    Monitor de Salud Unificado
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('impersonate')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                      tab === 'impersonate'
                        ? 'bg-amber-600 text-white shadow'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Ver como otro Rol {simulatedRole ? `(${simulatedRole})` : ''}
                  </button>
                </div>

                {tab === 'health' && (
                  <button
                    type="button"
                    onClick={loadHealth}
                    disabled={loading}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                    Refrescar
                  </button>
                )}
              </div>

              {msg && (
                <div
                  className={`mx-6 mt-3 px-4 py-2.5 rounded-xl text-xs font-medium border ${
                    msg.type === 'success'
                      ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-200'
                      : 'bg-rose-950/60 border-rose-700/60 text-rose-200'
                  }`}
                >
                  {msg.text}
                </div>
              )}

              {/* Body */}
              <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-5">
                {tab === 'health' ? (
                  loading || !health ? (
                    <div className="py-16 text-center text-slate-400 text-xs flex items-center justify-center gap-2">
                      <RefreshCw className="w-4 h-4 animate-spin text-indigo-400" />
                      Consultando telemetría real de Supabase, ASYS y Oriana...
                    </div>
                  ) : (
                    <>
                      {/* Barra de cuota Supabase 500 MB */}
                      <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-2.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-white flex items-center gap-2">
                            <Database className="w-4 h-4 text-sky-400" />
                            Cuota Base de Datos Supabase (Free Tier 500 MB)
                          </span>
                          <span className="font-mono font-bold text-sky-300">
                            {health.database.sizeMb > 0 ? `${health.database.sizeMb} MB` : 'Saludable'} / {health.database.quotaMb} MB ({health.database.pctUsed}%)
                          </span>
                        </div>
                        <div className="h-2.5 w-full rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${
                              health.database.pctUsed > 80
                                ? 'bg-rose-500'
                                : health.database.pctUsed > 60
                                  ? 'bg-amber-500'
                                  : 'bg-gradient-to-r from-emerald-500 to-sky-500'
                            }`}
                            style={{ width: `${Math.max(4, Math.min(100, health.database.pctUsed || 7))}%` }}
                          />
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 pt-1 text-[11px]">
                          <div className="p-2 rounded-xl bg-slate-900 border border-slate-800">
                            <div className="text-slate-400">Asistencias</div>
                            <div className="font-mono font-bold text-white">{health.database.counts.asistencias.toLocaleString()}</div>
                          </div>
                          <div className="p-2 rounded-xl bg-slate-900 border border-slate-800">
                            <div className="text-slate-400">Oriana Regs</div>
                            <div className="font-mono font-bold text-white">{health.database.counts.orianaRegistros.toLocaleString()}</div>
                          </div>
                          <div className="p-2 rounded-xl bg-slate-900 border border-slate-800">
                            <div className="text-slate-400">Usuarios Act.</div>
                            <div className="font-mono font-bold text-emerald-300">{health.database.counts.usuariosActivos}</div>
                          </div>
                          <div className="p-2 rounded-xl bg-slate-900 border border-slate-800">
                            <div className="text-slate-400">Transitorios</div>
                            <div className="font-mono font-bold text-cyan-300">{health.database.counts.transitorios}</div>
                          </div>
                          <div className="p-2 rounded-xl bg-slate-900 border border-slate-800">
                            <div className="text-slate-400">Edits Oriana</div>
                            <div className="font-mono font-bold text-amber-300">{health.database.counts.orianaEditsAuditados}</div>
                          </div>
                          <div className="p-2 rounded-xl bg-slate-900 border border-slate-800">
                            <div className="text-slate-400">Bot TG Coord.</div>
                            <div className="font-mono font-bold text-sky-300">{health.database.counts.botTelegramAutorizados}</div>
                          </div>
                        </div>
                      </div>

                      {/* KPIs operativos de HOY */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="p-4 rounded-2xl bg-emerald-950/30 border border-emerald-800/50 space-y-1">
                          <div className="text-[11px] font-mono uppercase text-emerald-300 flex items-center gap-1.5">
                            <Users className="w-3.5 h-3.5" /> ASYS Hoy ({health.todayVet})
                          </div>
                          <div className="text-2xl font-black text-white">
                            {health.asysToday.insideNow} <span className="text-xs font-normal text-emerald-300">DENTRO ahora</span>
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {health.asysToday.totalMarksToday} marcajes hoy · {health.asysToday.pendingJustifications} justificantes pend.
                          </div>
                        </div>

                        <div className="p-4 rounded-2xl bg-indigo-950/30 border border-indigo-800/50 space-y-1">
                          <div className="text-[11px] font-mono uppercase text-indigo-300 flex items-center gap-1.5">
                            <Bot className="w-3.5 h-3.5" /> Oriana Hoy
                          </div>
                          <div className="text-2xl font-black text-white">
                            {health.orianaToday.reportsCount} <span className="text-xs font-normal text-indigo-300">reportes</span>
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {health.orianaToday.totalCalls.toLocaleString()} llamadas · Telegram {health.orianaToday.telegramConfigured ? '✅ Activo' : '⚠️ Sin Token'}
                          </div>
                        </div>

                        <div className="p-4 rounded-2xl bg-rose-950/30 border border-rose-800/50 space-y-1">
                          <div className="text-[11px] font-mono uppercase text-rose-300 flex items-center gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5" /> Errores Abiertos Reales
                          </div>
                          <div className="text-2xl font-black text-white">{health.errors.openCount}</div>
                          <div className="text-[11px] text-slate-400">
                            Último cierre nocturno: {health.asysToday.lastAutoCloseAt ? new Date(health.asysToday.lastAutoCloseAt).toLocaleDateString('es-VE') : 'Aún sin cierres'}
                          </div>
                        </div>
                      </div>

                      {/* Acciones rápidas de mantenimiento */}
                      <div className="flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          disabled={runningAction === 'night'}
                          onClick={handleQuickNightClose}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold disabled:opacity-50"
                        >
                          <Moon className="w-3.5 h-3.5" />
                          {runningAction === 'night' ? 'Ejecutando...' : 'Ejecutar Cierre Nocturno ASYS'}
                        </button>
                        <button
                          type="button"
                          disabled={runningAction === 'lifecycle'}
                          onClick={handleLifecycleDryRun}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-amber-400" />
                          {runningAction === 'lifecycle' ? 'Simulando...' : 'Simular Purga Lifecycle (>90d)'}
                        </button>
                      </div>

                      {/* Lista compacta de errores recientes */}
                      {health.errors.recent.length > 0 && (
                        <div className="space-y-2">
                          <div className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                            Últimos errores abiertos en producción
                          </div>
                          <div className="space-y-1.5">
                            {health.errors.recent.map((e: any) => (
                              <div
                                key={e.id}
                                className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 flex items-center justify-between gap-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-rose-950 text-rose-300 mr-2">
                                    {e.module} · {e.action_trigger}
                                  </span>
                                  <span className="text-slate-200 truncate">{e.error_message}</span>
                                </div>
                                <span className="font-mono text-[11px] font-bold text-amber-300 shrink-0">
                                  ×{e.occurrences}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  )
                ) : (
                  /* TAB 2: SIMULADOR "VER COMO OTRO ROL" (SOLO FUNDADOR DEV) */
                  <div className="space-y-4">
                    <div className="p-4 rounded-2xl bg-amber-950/30 border border-amber-700/50 text-xs text-amber-200 space-y-1">
                      <div className="font-bold flex items-center gap-2 text-sm text-amber-300">
                        <Sparkles className="w-4 h-4" />
                        Previsualización instantánea de permisos sin cerrar sesión
                      </div>
                      <p className="text-amber-100/80">
                        Selecciona cualquier rol para ver el Lobby, los módulos visibles y los botones del Navbar exactamente como lo ve un usuario con ese rango. Siempre tendrás el banner superior para volver a <b>Fundador Dev</b> en 1 clic.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {NEXUS_ROLES_UI.map((r) => {
                        const isActive =
                          (!simulatedRole && r.key === 'fundador_dev') || simulatedRole === r.key;
                        return (
                          <button
                            key={r.key}
                            type="button"
                            disabled={switchingRole !== null}
                            onClick={() =>
                              handleSelectSimulatedRole(r.key === 'fundador_dev' ? null : r.key)
                            }
                            className={`p-3.5 rounded-2xl border text-left flex items-center justify-between gap-3 transition-all cursor-pointer ${
                              isActive
                                ? 'bg-amber-500/20 border-amber-400 text-white shadow-lg'
                                : 'bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-600 hover:bg-slate-800/70'
                            }`}
                          >
                            <div className="flex items-center gap-2.5">
                              <Shield className={`w-4 h-4 ${isActive ? 'text-amber-300' : 'text-slate-500'}`} />
                              <div>
                                <div className="text-xs font-bold">{r.label}</div>
                                <div className="text-[10px] font-mono text-slate-400">
                                  {r.key} · Rango {r.rank}
                                </div>
                              </div>
                            </div>
                            {isActive && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-400 text-slate-950">
                                <CheckCircle2 className="w-3 h-3" /> ACTIVO
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </>
  );
}

export function DevImpersonationBanner({ simulatedRole }: { simulatedRole: NexusRoleKey | null }) {
  const router = useRouter();
  const [exiting, setExiting] = useState(false);

  if (!simulatedRole) return null;

  const roleLabel = NEXUS_ROLES_UI.find((r) => r.key === simulatedRole)?.label || simulatedRole;

  const handleExit = async () => {
    setExiting(true);
    try {
      await fetch('/api/admin/dev-impersonate', { method: 'DELETE' });
      router.refresh();
    } finally {
      setExiting(false);
    }
  };

  return (
    <div className="w-full bg-gradient-to-r from-amber-600 via-orange-600 to-rose-600 text-white px-4 py-2 text-xs font-bold flex flex-wrap items-center justify-center gap-3 shadow-lg z-50">
      <span className="inline-flex items-center gap-1.5">
        <Eye className="w-4 h-4" />
        MODO VISTA PREVIA DEV — Estás viendo Nexus como: <u className="uppercase tracking-wider">{roleLabel}</u>
      </span>
      <button
        type="button"
        disabled={exiting}
        onClick={handleExit}
        className="px-3 py-1 rounded-lg bg-slate-950/90 hover:bg-slate-900 text-amber-300 text-[11px] font-black border border-amber-400/50 cursor-pointer"
      >
        {exiting ? 'Restaurando...' : '↩ Volver a Fundador Dev'}
      </button>
    </div>
  );
}
