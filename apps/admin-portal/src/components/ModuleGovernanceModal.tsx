'use client';

import React, { useState, useEffect } from 'react';
import { ModalPortal } from './ModalPortal';
import {
  Sliders,
  X,
  CheckCircle2,
  AlertTriangle,
  Lock,
  Globe,
  Wrench,
  RefreshCw,
  Layers,
  LayoutGrid,
  ShieldAlert,
  Sparkles,
  Power,
  BookOpen,
  Link2
} from 'lucide-react';
import type { ManualPermission, ModalPermission, ModuleFlag, NexusRoleKey } from '@/lib/moduleFlags';

interface RoleOption {
  key: NexusRoleKey;
  label: string;
  rank: number;
}

interface ModuleGovernanceModalProps {
  isOpen: boolean;
  onClose: () => void;
  isFundadorDev: boolean;
}

export function ModuleGovernanceModal({ isOpen, onClose, isFundadorDev }: ModuleGovernanceModalProps) {
  const [activeTab, setActiveTab] = useState<'modules' | 'modals' | 'manuals'>('modules');
  const [flags, setFlags] = useState<Record<string, ModuleFlag>>({});
  const [modals, setModals] = useState<Record<string, ModalPermission>>({});
  const [manuals, setManuals] = useState<Record<string, ManualPermission>>({});
  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  const fetchGovernance = async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/admin/module-flags');
      const data = await res.json();
      if (data.flags) setFlags(data.flags);
      if (data.modals) setModals(data.modals);
      if (data.manuals) setManuals(data.manuals);
      if (data.roles) setRoles(data.roles);
    } catch (err) {
      console.error('Error fetching module governance:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setFeedback(null);
      fetchGovernance();
    }
  }, [isOpen]);

  const editableRoles = roles.filter((r) => r.key !== 'fundador_dev');

  const updateModuleConfig = async (
    moduleId: string,
    patch: Partial<Pick<ModuleFlag, 'status' | 'onlyFounderDev' | 'allowedRoles'>>
  ) => {
    const current = flags[moduleId];
    if (!current) return;
    try {
      setSavingId(moduleId);
      setFeedback(null);
      const res = await fetch('/api/admin/module-flags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'module',
          moduleId,
          status: patch.status ?? current.status,
          onlyFounderDev: patch.onlyFounderDev ?? Boolean(current.onlyFounderDev),
          allowedRoles: patch.allowedRoles ?? current.allowedRoles,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setFeedback({ text: data.message, type: 'success' });
        if (data.flags) setFlags(data.flags);
      } else {
        setFeedback({ text: data.error || 'Error al actualizar módulo', type: 'error' });
      }
    } catch (err: any) {
      setFeedback({ text: err.message || 'Error de red', type: 'error' });
    } finally {
      setSavingId(null);
    }
  };

  const updateModalConfig = async (
    modalId: string,
    patch: Partial<Pick<ModalPermission, 'enabled' | 'onlyFounderDev' | 'allowedRoles'>>
  ) => {
    const current = modals[modalId];
    if (!current) return;
    try {
      setSavingId(modalId);
      setFeedback(null);
      const res = await fetch('/api/admin/module-flags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'modal',
          modalId,
          enabled: patch.enabled ?? current.enabled,
          onlyFounderDev: patch.onlyFounderDev ?? current.onlyFounderDev,
          allowedRoles: patch.allowedRoles ?? current.allowedRoles,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setFeedback({ text: data.message, type: 'success' });
        if (data.modals) setModals(data.modals);
      } else {
        setFeedback({ text: data.error || 'Error al actualizar permisos de modal', type: 'error' });
      }
    } catch (err: any) {
      setFeedback({ text: err.message || 'Error de red', type: 'error' });
    } finally {
      setSavingId(null);
    }
  };

  const updateManualConfig = async (
    manualId: string,
    patch: Partial<Pick<ManualPermission, 'enabled' | 'syncWithTarget' | 'onlyFounderDev' | 'allowedRoles'>>
  ) => {
    const current = manuals[manualId];
    if (!current) return;
    try {
      setSavingId(manualId);
      setFeedback(null);
      const res = await fetch('/api/admin/module-flags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'manual',
          manualId,
          enabled: patch.enabled ?? current.enabled,
          syncWithTarget: patch.syncWithTarget ?? current.syncWithTarget,
          onlyFounderDev: patch.onlyFounderDev ?? current.onlyFounderDev,
          allowedRoles: patch.allowedRoles ?? current.allowedRoles,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setFeedback({ text: data.message, type: 'success' });
        if (data.manuals) setManuals(data.manuals);
      } else {
        setFeedback({ text: data.error || 'Error al actualizar visibilidad del manual', type: 'error' });
      }
    } catch (err: any) {
      setFeedback({ text: err.message || 'Error de red', type: 'error' });
    } finally {
      setSavingId(null);
    }
  };

  const applyPresetAsysOriana = async () => {
    try {
      setSavingId('preset');
      setFeedback(null);
      const res = await fetch('/api/admin/module-flags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'preset_asys_oriana' }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setFeedback({ text: data.message, type: 'success' });
        if (data.flags) setFlags(data.flags);
        if (data.modals) setModals(data.modals);
        if (data.manuals) setManuals(data.manuals);
      } else {
        setFeedback({ text: data.error || 'Error aplicando preset', type: 'error' });
      }
    } catch (err: any) {
      setFeedback({ text: err.message || 'Error de red', type: 'error' });
    } finally {
      setSavingId(null);
    }
  };

  const toggleRoleInList = (currentList: NexusRoleKey[] | undefined, roleKey: NexusRoleKey): NexusRoleKey[] => {
    const set = new Set<NexusRoleKey>(['fundador_dev', ...(currentList || [])]);
    if (set.has(roleKey)) set.delete(roleKey);
    else set.add(roleKey);
    return Array.from(set);
  };

  if (!isOpen) return null;

  return (
    <ModalPortal>
      <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200 overflow-y-auto">
        <div className="relative w-full max-w-4xl max-h-[92vh] bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl flex flex-col overflow-hidden my-auto">
          {/* Cabecera */}
          <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/60 shrink-0">
            <div className="flex items-center space-x-3">
              <div className="h-10 w-10 rounded-2xl bg-gradient-to-tr from-amber-500 via-rose-500 to-indigo-600 flex items-center justify-center text-white shadow-lg shadow-amber-950/40">
                <Sliders className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-white tracking-tight flex items-center gap-2">
                  Gobernanza Dev — Módulos y Permisos de Modales
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-950/80 text-amber-300 border border-amber-800/80 font-black">
                    {isFundadorDev ? 'Consola Fundador Dev' : 'Superadmin Autorizado'}
                  </span>
                </h3>
                <p className="text-xs text-slate-400">
                  Controla exactamente qué módulos y modales ve cada rol, o bloquéalos en Solo Dev / Fundador.
                </p>
              </div>
            </div>

            <button
              onClick={onClose}
              className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Navegación Tabs + Preset */}
          <div className="px-6 py-3 bg-slate-950/40 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2 text-xs font-bold">
              <button
                onClick={() => setActiveTab('modules')}
                className={`px-3.5 py-1.5 rounded-xl flex items-center gap-1.5 cursor-pointer transition-all ${
                  activeTab === 'modules'
                    ? 'bg-amber-500 text-slate-950 font-black shadow-md'
                    : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Módulos del Sistema ({Object.keys(flags).length})</span>
              </button>
              <button
                onClick={() => setActiveTab('modals')}
                className={`px-3.5 py-1.5 rounded-xl flex items-center gap-1.5 cursor-pointer transition-all ${
                  activeTab === 'modals'
                    ? 'bg-indigo-600 text-white font-black shadow-md'
                    : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Permisos de Modales ({Object.keys(modals).length})</span>
              </button>
              <button
                onClick={() => setActiveTab('manuals')}
                className={`px-3.5 py-1.5 rounded-xl flex items-center gap-1.5 cursor-pointer transition-all ${
                  activeTab === 'manuals'
                    ? 'bg-sky-600 text-white font-black shadow-md'
                    : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Manuales ({Object.keys(manuals).length})</span>
              </button>
            </div>

            <button
              type="button"
              onClick={applyPresetAsysOriana}
              disabled={savingId === 'preset'}
              className="px-3 py-1.5 rounded-xl bg-emerald-950/70 hover:bg-emerald-900/70 border border-emerald-700/70 text-emerald-300 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
              <span>{savingId === 'preset' ? 'Aplicando...' : 'Solo ASYS + Oriana para Operadores'}</span>
            </button>
          </div>

          {/* Feedback */}
          {feedback && (
            <div
              className={`mx-6 mt-4 p-3 rounded-2xl flex items-center gap-3 text-xs shrink-0 ${
                feedback.type === 'success'
                  ? 'bg-emerald-950/80 border border-emerald-800/80 text-emerald-300'
                  : 'bg-rose-950/80 border border-rose-800/80 text-rose-300'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
              )}
              <span className="font-medium">{feedback.text}</span>
            </div>
          )}

          {/* Contenido */}
          <div className="flex-1 overflow-y-auto p-6 space-y-4">
            {loading ? (
              <div className="p-12 text-center text-slate-500 flex items-center justify-center gap-2 text-xs">
                <RefreshCw className="w-4 h-4 animate-spin text-blue-400" />
                <span>Cargando configuración de gobernanza desde Supabase...</span>
              </div>
            ) : activeTab === 'modules' ? (
              Object.values(flags).map((mod) => {
                const isSaving = savingId === mod.id;
                const isFounderLocked = Boolean(mod.onlyFounderDev);
                return (
                  <div
                    key={mod.id}
                    className={`p-4 rounded-2xl border space-y-3 transition-all ${
                      isFounderLocked
                        ? 'bg-amber-950/15 border-amber-700/50'
                        : 'bg-slate-950/60 border-slate-800/80 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-white">{mod.name}</span>
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                            {mod.category}
                          </span>
                          {isFounderLocked && (
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-950 text-amber-300 border border-amber-700 font-bold">
                              SOLO DEV / FUNDADOR
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          Ruta: <code className="text-cyan-400">{mod.route}</code>
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 bg-slate-900 p-1 rounded-xl border border-slate-800">
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => updateModuleConfig(mod.id, { status: 'public', onlyFounderDev: false })}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer ${
                            mod.status === 'public' && !isFounderLocked
                              ? 'bg-emerald-600 text-white shadow'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          <Globe className="w-3.5 h-3.5" /> Público
                        </button>
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => updateModuleConfig(mod.id, { status: 'testing', onlyFounderDev: true })}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer ${
                            mod.status === 'testing' || isFounderLocked
                              ? 'bg-amber-600 text-white shadow'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          <Lock className="w-3.5 h-3.5" /> Solo Dev / Pruebas
                        </button>
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => updateModuleConfig(mod.id, { status: 'maintenance' })}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer ${
                            mod.status === 'maintenance'
                              ? 'bg-rose-600 text-white shadow'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          <Wrench className="w-3.5 h-3.5" /> Mantenimiento
                        </button>
                      </div>
                    </div>

                    {/* Roles permitidos */}
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800/70">
                      <span className="text-[10px] font-mono uppercase text-slate-400 mr-1">
                        Visible para:
                      </span>
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() =>
                          updateModuleConfig(mod.id, {
                            onlyFounderDev: !isFounderLocked,
                            allowedRoles: !isFounderLocked ? ['fundador_dev'] : mod.allowedRoles,
                          })
                        }
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer flex items-center gap-1 ${
                          isFounderLocked
                            ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                            : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-white'
                        }`}
                      >
                        <ShieldAlert className="w-3 h-3" />
                        <span>Solo Fundador Dev</span>
                      </button>

                      {!isFounderLocked &&
                        editableRoles.map((r) => {
                          const checked = (mod.allowedRoles || []).includes(r.key);
                          return (
                            <button
                              key={r.key}
                              type="button"
                              disabled={isSaving}
                              onClick={() =>
                                updateModuleConfig(mod.id, {
                                  allowedRoles: toggleRoleInList(mod.allowedRoles, r.key),
                                })
                              }
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition-all ${
                                checked
                                  ? 'bg-blue-600/20 border-blue-500 text-blue-200'
                                  : 'bg-slate-900 border-slate-800 text-slate-500 hover:text-slate-300'
                              }`}
                            >
                              {checked ? '✓ ' : ''}{r.label}
                            </button>
                          );
                        })}
                    </div>
                  </div>
                );
              })
            ) : activeTab === 'modals' ? (
              Object.values(modals).map((modalCfg) => {
                const isSaving = savingId === modalCfg.id;
                const isFounderLocked = Boolean(modalCfg.onlyFounderDev);
                return (
                  <div
                    key={modalCfg.id}
                    className={`p-4 rounded-2xl border space-y-3 transition-all ${
                      !modalCfg.enabled
                        ? 'bg-rose-950/15 border-rose-800/40'
                        : isFounderLocked
                        ? 'bg-amber-950/15 border-amber-700/50'
                        : 'bg-slate-950/60 border-slate-800/80'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-white">{modalCfg.name}</span>
                          {!modalCfg.enabled && (
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-rose-950 text-rose-300 border border-rose-700 font-bold">
                              DESACTIVADO
                            </span>
                          )}
                          {isFounderLocked && modalCfg.enabled && (
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-950 text-amber-300 border border-amber-700 font-bold">
                              SOLO DEV / FUNDADOR
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-400 mt-0.5">{modalCfg.description}</p>
                      </div>

                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => updateModalConfig(modalCfg.id, { enabled: !modalCfg.enabled })}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border cursor-pointer ${
                          modalCfg.enabled
                            ? 'bg-emerald-950/70 border-emerald-700 text-emerald-300 hover:bg-emerald-900/70'
                            : 'bg-rose-950/70 border-rose-700 text-rose-300 hover:bg-rose-900/70'
                        }`}
                      >
                        <Power className="w-3.5 h-3.5" />
                        <span>{modalCfg.enabled ? 'Habilitado' : 'Oculto Global'}</span>
                      </button>
                    </div>

                    {modalCfg.enabled && (
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800/70">
                        <span className="text-[10px] font-mono uppercase text-slate-400 mr-1">
                          Pueden ver este modal:
                        </span>
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() =>
                            updateModalConfig(modalCfg.id, {
                              onlyFounderDev: !isFounderLocked,
                              allowedRoles: !isFounderLocked ? ['fundador_dev'] : modalCfg.allowedRoles,
                            })
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer flex items-center gap-1 ${
                            isFounderLocked
                              ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                              : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-white'
                          }`}
                        >
                          <ShieldAlert className="w-3 h-3" />
                          <span>Solo Fundador Dev</span>
                        </button>

                        {!isFounderLocked &&
                          editableRoles.map((r) => {
                            const checked = (modalCfg.allowedRoles || []).includes(r.key);
                            return (
                              <button
                                key={r.key}
                                type="button"
                                disabled={isSaving}
                                onClick={() =>
                                  updateModalConfig(modalCfg.id, {
                                    allowedRoles: toggleRoleInList(modalCfg.allowedRoles, r.key),
                                  })
                                }
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition-all ${
                                  checked
                                    ? 'bg-indigo-600/25 border-indigo-500 text-indigo-200'
                                    : 'bg-slate-900 border-slate-800 text-slate-500 hover:text-slate-300'
                                }`}
                              >
                                {checked ? '✓ ' : ''}{r.label}
                              </button>
                            );
                          })}
                      </div>
                    )}
                  </div>
                );
              })
            ) : (
              Object.values(manuals).map((manualCfg) => {
                const isSaving = savingId === manualCfg.id;
                const isFounderLocked = Boolean(manualCfg.onlyFounderDev);
                const linkedTarget = manualCfg.linkedModuleId
                  ? `módulo ${manualCfg.linkedModuleId.toUpperCase()}`
                  : manualCfg.linkedModalId
                  ? `modal ${manualCfg.linkedModalId}`
                  : null;
                return (
                  <div
                    key={manualCfg.id}
                    className={`p-4 rounded-2xl border space-y-3 transition-all ${
                      !manualCfg.enabled
                        ? 'bg-rose-950/15 border-rose-800/40'
                        : isFounderLocked
                        ? 'bg-amber-950/15 border-amber-700/50'
                        : 'bg-slate-950/60 border-slate-800/80'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-white">{manualCfg.name}</span>
                          {!manualCfg.enabled && (
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-rose-950 text-rose-300 border border-rose-700 font-bold">
                              OCULTO
                            </span>
                          )}
                          {manualCfg.enabled && manualCfg.syncWithTarget && linkedTarget && (
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-sky-950/80 text-sky-300 border border-sky-800/80 font-bold">
                              AUTO · {linkedTarget}
                            </span>
                          )}
                          {isFounderLocked && manualCfg.enabled && (
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-950 text-amber-300 border border-amber-700 font-bold">
                              SOLO DEV / FUNDADOR
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-400 mt-0.5">{manualCfg.description}</p>
                      </div>

                      <div className="flex items-center gap-2">
                        {linkedTarget && (
                          <button
                            type="button"
                            disabled={isSaving || !manualCfg.enabled}
                            onClick={() =>
                              updateManualConfig(manualCfg.id, { syncWithTarget: !manualCfg.syncWithTarget })
                            }
                            className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1 border cursor-pointer transition-all disabled:opacity-50 ${
                              manualCfg.syncWithTarget
                                ? 'bg-sky-950/70 border-sky-700 text-sky-300 hover:bg-sky-900/70'
                                : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-white'
                            }`}
                            title="Si está activo, el usuario solo ve este manual si también tiene permiso para ver su módulo/modal asociado"
                          >
                            <Link2 className="w-3.5 h-3.5" />
                            <span>{manualCfg.syncWithTarget ? 'Sincronizado' : 'Independiente'}</span>
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => updateManualConfig(manualCfg.id, { enabled: !manualCfg.enabled })}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border cursor-pointer ${
                            manualCfg.enabled
                              ? 'bg-emerald-950/70 border-emerald-700 text-emerald-300 hover:bg-emerald-900/70'
                              : 'bg-rose-950/70 border-rose-700 text-rose-300 hover:bg-rose-900/70'
                          }`}
                        >
                          <Power className="w-3.5 h-3.5" />
                          <span>{manualCfg.enabled ? 'Visible' : 'Oculto Global'}</span>
                        </button>
                      </div>
                    </div>

                    {manualCfg.enabled && (
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800/70">
                        <span className="text-[10px] font-mono uppercase text-slate-400 mr-1">
                          Pueden leer este manual:
                        </span>
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() =>
                            updateManualConfig(manualCfg.id, {
                              onlyFounderDev: !isFounderLocked,
                              allowedRoles: !isFounderLocked ? ['fundador_dev'] : manualCfg.allowedRoles,
                            })
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer flex items-center gap-1 ${
                            isFounderLocked
                              ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                              : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-white'
                          }`}
                        >
                          <ShieldAlert className="w-3 h-3" />
                          <span>Solo Fundador Dev</span>
                        </button>

                        {!isFounderLocked &&
                          editableRoles.map((r) => {
                            const checked = (manualCfg.allowedRoles || []).includes(r.key);
                            return (
                              <button
                                key={r.key}
                                type="button"
                                disabled={isSaving}
                                onClick={() =>
                                  updateManualConfig(manualCfg.id, {
                                    allowedRoles: toggleRoleInList(manualCfg.allowedRoles, r.key),
                                  })
                                }
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition-all ${
                                  checked
                                    ? 'bg-sky-600/25 border-sky-500 text-sky-200'
                                    : 'bg-slate-900 border-slate-800 text-slate-500 hover:text-slate-300'
                                }`}
                              >
                                {checked ? '✓ ' : ''}{r.label}
                              </button>
                            );
                          })}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Footer */}
          <div className="px-6 py-3.5 bg-slate-950/80 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400 shrink-0">
            <span>Cambios guardados en Supabase; recarga la vista principal para ver reflejado el menú.</span>
            <button
              onClick={() => { onClose(); window.location.reload(); }}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black transition-colors cursor-pointer"
            >
              Aplicar y Recargar Lobby
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
