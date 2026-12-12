'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Bug,
  X,
  RefreshCw,
  Search,
  CheckCircle2,
  AlertTriangle,
  Flame,
  Trash2,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Clock,
  Users,
  EyeOff,
  Wrench,
} from 'lucide-react';
import { ModalPortal } from './ModalPortal';

interface ErrorLogItem {
  id: number;
  fingerprint: string;
  module: string;
  route: string;
  action_trigger: string;
  error_message: string;
  error_stack: string;
  http_status: number | null;
  severity: 'critical' | 'error' | 'warning';
  source: 'client' | 'api' | 'spa';
  occurrences: number;
  status: 'open' | 'investigating' | 'resolved' | 'ignored';
  last_user_email: string;
  last_user_role: string;
  affected_users: string[];
  sample_context: Record<string, any>;
  resolution_notes: string;
  first_seen_at: string;
  last_seen_at: string;
  resolved_at: string | null;
  resolved_by: string;
}

interface ErrorSummary {
  open: number;
  investigating: number;
  resolved: number;
  ignored: number;
  totalUnique: number;
  totalOccurrences: number;
  modules: string[];
}

interface ErrorLogsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSummaryChange?: (openCount: number) => void;
}

function formatShortDate(iso?: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('es-VE', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return String(iso).slice(0, 16);
  }
}

export function ErrorLogsModal({ isOpen, onClose, onSummaryChange }: ErrorLogsModalProps) {
  const [logs, setLogs] = useState<ErrorLogItem[]>([]);
  const [summary, setSummary] = useState<ErrorSummary>({
    open: 0,
    investigating: 0,
    resolved: 0,
    ignored: 0,
    totalUnique: 0,
    totalOccurrences: 0,
    modules: [],
  });
  const [storageMode, setStorageMode] = useState<'supabase' | 'memory_fallback'>('supabase');
  const [loading, setLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>('open');
  const [moduleFilter, setModuleFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'last_seen_at' | 'occurrences'>('occurrences');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [notesDraft, setNotesDraft] = useState<Record<number, string>>({});
  const [savingId, setSavingId] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('status', statusFilter);
      params.set('module', moduleFilter);
      params.set('sort', sortBy);
      if (search.trim()) params.set('search', search.trim());

      const res = await fetch(`/api/admin/error-logs?${params.toString()}`);
      const data = await res.json();
      if (res.ok && data.success) {
        setLogs(data.logs || []);
        if (data.summary) {
          setSummary(data.summary);
          onSummaryChange?.(data.summary.open || 0);
        }
        if (data.storageMode) setStorageMode(data.storageMode);
      } else {
        setFeedback({ type: 'error', text: data.error || 'No se pudo consultar el log de errores.' });
      }
    } catch (e: any) {
      setFeedback({ type: 'error', text: e?.message || 'Error de conexión consultando logs.' });
    } finally {
      setLoading(false);
    }
  }, [statusFilter, moduleFilter, sortBy, search, onSummaryChange]);

  useEffect(() => {
    if (isOpen) {
      loadLogs();
    }
  }, [isOpen, loadLogs]);

  if (!isOpen) return null;

  const handleUpdate = async (item: ErrorLogItem, nextStatus?: ErrorLogItem['status'], saveNotes = false) => {
    setSavingId(item.id);
    setFeedback(null);
    try {
      const payload: any = { id: item.id };
      if (nextStatus) payload.status = nextStatus;
      if (saveNotes || notesDraft[item.id] !== undefined) {
        payload.resolution_notes = notesDraft[item.id] ?? item.resolution_notes ?? '';
      }

      const res = await fetch('/api/admin/error-logs', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setFeedback({ type: 'success', text: 'Registro actualizado correctamente.' });
        await loadLogs();
      } else {
        setFeedback({ type: 'error', text: data.error || 'No se pudo actualizar.' });
      }
    } catch (e: any) {
      setFeedback({ type: 'error', text: e?.message || 'Error de red' });
    } finally {
      setSavingId(null);
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm('¿Eliminar este registro de error permanentemente?')) return;
    setSavingId(id);
    try {
      const res = await fetch(`/api/admin/error-logs?id=${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (res.ok && data.success) {
        setFeedback({ type: 'success', text: 'Registro eliminado.' });
        await loadLogs();
      } else {
        setFeedback({ type: 'error', text: data.error || 'Error eliminando registro.' });
      }
    } finally {
      setSavingId(null);
    }
  };

  const handleClearResolved = async () => {
    if (!confirm('¿Depurar todos los errores marcados como Resueltos o Ignorados?')) return;
    setLoading(true);
    try {
      const res = await fetch('/api/admin/error-logs?clearResolved=true', { method: 'DELETE' });
      const data = await res.json();
      if (res.ok && data.success) {
        setFeedback({ type: 'success', text: data.message || 'Resueltos depurados.' });
        await loadLogs();
      } else {
        setFeedback({ type: 'error', text: data.error || 'No se pudo depurar.' });
      }
    } finally {
      setLoading(false);
    }
  };

  const handleCopyDiagnostic = (item: ErrorLogItem) => {
    const md = [
      `### Error #${item.id} (${item.occurrences}x · ${item.module.toUpperCase()})`,
      `- **Disparador / Acción:** \`${item.action_trigger}\``,
      `- **Ruta:** \`${item.route || '/'}\``,
      `- **HTTP / Severidad:** ${item.http_status ?? 'JS Runtime'} / ${item.severity}`,
      `- **Descripción:** ${item.error_message}`,
      `- **Último usuario / rol:** ${item.last_user_email || 'N/A'} (${item.last_user_role || 'N/A'})`,
      `- **Usuarios afectados (${item.affected_users?.length || 0}):** ${(item.affected_users || []).join(', ') || 'N/A'}`,
      `- **Primera / Última vez:** ${item.first_seen_at} → ${item.last_seen_at}`,
      item.sample_context && Object.keys(item.sample_context).length > 0
        ? `- **Contexto:** \`${JSON.stringify(item.sample_context)}\``
        : '',
      item.error_stack ? `\n\`\`\`\n${item.error_stack}\n\`\`\`` : '',
    ]
      .filter(Boolean)
      .join('\n');

    navigator.clipboard?.writeText(md).then(() => {
      setCopiedId(item.id);
      setTimeout(() => setCopiedId(null), 1800);
    });
  };

  const handleExportCsv = () => {
    const headers = [
      'ID',
      'Ocurrencias',
      'Estado',
      'Severidad',
      'Modulo',
      'Ruta',
      'Accion_Disparador',
      'HTTP',
      'Descripcion',
      'Ultimo_Usuario',
      'Ultimo_Rol',
      'Primera_Vez',
      'Ultima_Vez',
      'Notas',
    ];
    const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [
      headers.join(','),
      ...logs.map((r) =>
        [
          r.id,
          r.occurrences,
          r.status,
          r.severity,
          r.module,
          r.route,
          r.action_trigger,
          r.http_status ?? '',
          r.error_message,
          r.last_user_email,
          r.last_user_role,
          r.first_seen_at,
          r.last_seen_at,
          r.resolution_notes,
        ]
          .map(esc)
          .join(',')
      ),
    ];
    const blob = new Blob(['\uFEFF' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nexus_error_logs_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const severityBadge = (sev: ErrorLogItem['severity']) => {
    if (sev === 'critical')
      return 'bg-rose-950/90 text-rose-300 border-rose-700/70';
    if (sev === 'warning')
      return 'bg-amber-950/90 text-amber-300 border-amber-700/70';
    return 'bg-orange-950/90 text-orange-300 border-orange-700/70';
  };

  const statusBadge = (st: ErrorLogItem['status']) => {
    if (st === 'resolved') return 'bg-emerald-950/90 text-emerald-300 border-emerald-700/70';
    if (st === 'investigating') return 'bg-blue-950/90 text-blue-300 border-blue-700/70';
    if (st === 'ignored') return 'bg-slate-800 text-slate-400 border-slate-700';
    return 'bg-rose-950/90 text-rose-300 border-rose-700/70';
  };

  return (
    <ModalPortal>
      <div className="fixed inset-0 z-[9999] bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
        <div className="w-full max-w-5xl bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh] my-auto">
          {/* Header */}
          <div className="px-6 py-4 bg-slate-950/80 border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-rose-600/20 border border-rose-500/30 flex items-center justify-center text-rose-400 shrink-0">
                <Bug className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-extrabold text-white flex items-center gap-2">
                  <span>Registro de Errores & Telemetría</span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-rose-950 text-rose-300 border border-rose-800">
                    DEDUPLICADO
                  </span>
                </h2>
                <p className="text-[11px] text-slate-400">
                  Agrupa cada fallo único por acción y descripción, contando cuántas veces ocurre sin saturar la base de datos.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={handleExportCsv}
                disabled={logs.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 text-xs font-semibold transition-all cursor-pointer"
                title="Descargar listado filtrado en CSV"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">CSV</span>
              </button>
              <button
                onClick={loadLogs}
                disabled={loading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition-all cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">Actualizar</span>
              </button>
              <button
                onClick={onClose}
                className="p-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white transition-all cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Aviso si la migración 0014 aún no está aplicada */}
          {storageMode === 'memory_fallback' && (
            <div className="px-6 py-2.5 bg-amber-950/60 border-b border-amber-800/60 text-amber-200 text-xs flex items-center gap-2 shrink-0">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                Modo respaldo temporal en memoria: ejecuta{' '}
                <code className="px-1.5 py-0.5 rounded bg-amber-900/60 font-mono text-[11px]">
                  supabase/migrations/0014_nexus_error_logs.sql
                </code>{' '}
                en Supabase SQL Editor para persistencia permanente entre despliegues.
              </span>
            </div>
          )}

          {/* KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 px-6 py-4 bg-slate-900/80 border-b border-slate-800/80 shrink-0">
            <div className="rounded-2xl bg-rose-950/30 border border-rose-900/50 p-3">
              <p className="text-[10px] uppercase tracking-wider font-bold text-rose-400">Abiertos (Únicos)</p>
              <p className="text-2xl font-black text-white mt-0.5">{summary.open}</p>
            </div>
            <div className="rounded-2xl bg-blue-950/30 border border-blue-900/50 p-3">
              <p className="text-[10px] uppercase tracking-wider font-bold text-blue-400">En Revisión</p>
              <p className="text-2xl font-black text-white mt-0.5">{summary.investigating}</p>
            </div>
            <div className="rounded-2xl bg-emerald-950/30 border border-emerald-900/50 p-3">
              <p className="text-[10px] uppercase tracking-wider font-bold text-emerald-400">Resueltos</p>
              <p className="text-2xl font-black text-white mt-0.5">{summary.resolved}</p>
            </div>
            <div className="rounded-2xl bg-slate-950/70 border border-slate-800 p-3">
              <p className="text-[10px] uppercase tracking-wider font-bold text-slate-400">Ocurrencias Totales</p>
              <p className="text-2xl font-black text-amber-300 mt-0.5">{summary.totalOccurrences}</p>
            </div>
          </div>

          {/* Filtros */}
          <div className="px-6 py-3 bg-slate-950/50 border-b border-slate-800 flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por acción, ruta, mensaje o usuario..."
                className="w-full pl-9 pr-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-rose-500"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs text-slate-200 focus:outline-none focus:border-rose-500"
            >
              <option value="all">Todos los estados</option>
              <option value="open">Abiertos ({summary.open})</option>
              <option value="investigating">En Revisión ({summary.investigating})</option>
              <option value="resolved">Resueltos ({summary.resolved})</option>
              <option value="ignored">Ignorados ({summary.ignored})</option>
            </select>

            <select
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value)}
              className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs text-slate-200 focus:outline-none focus:border-rose-500"
            >
              <option value="all">Todos los módulos</option>
              {summary.modules.map((m) => (
                <option key={m} value={m}>
                  {m.toUpperCase()}
                </option>
              ))}
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'last_seen_at' | 'occurrences')}
              className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs text-slate-200 focus:outline-none focus:border-rose-500"
            >
              <option value="occurrences">Ordenar: Más frecuentes</option>
              <option value="last_seen_at">Ordenar: Más recientes</option>
            </select>

            {(summary.resolved > 0 || summary.ignored > 0) && (
              <button
                onClick={handleClearResolved}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-rose-950/70 border border-slate-700 hover:border-rose-700/60 text-slate-300 hover:text-rose-200 text-xs font-semibold transition-all cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Limpiar Resueltos</span>
              </button>
            )}
          </div>

          {/* Feedback */}
          {feedback && (
            <div
              className={`mx-6 mt-3 px-4 py-2 rounded-xl border text-xs flex items-center justify-between shrink-0 ${
                feedback.type === 'success'
                  ? 'bg-emerald-950/60 border-emerald-800 text-emerald-300'
                  : 'bg-rose-950/60 border-rose-800 text-rose-300'
              }`}
            >
              <span>{feedback.text}</span>
              <button onClick={() => setFeedback(null)} className="text-slate-400 hover:text-white">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Lista de Errores */}
          <div className="flex-1 overflow-y-auto p-6 space-y-3">
            {loading && logs.length === 0 ? (
              <div className="py-16 text-center text-slate-400 text-sm">Cargando registro de errores...</div>
            ) : logs.length === 0 ? (
              <div className="py-16 text-center space-y-2">
                <CheckCircle2 className="w-10 h-10 text-emerald-500/80 mx-auto" />
                <p className="text-sm font-bold text-slate-200">Sin errores en este filtro</p>
                <p className="text-xs text-slate-400">
                  Cualquier fallo de permisos, API o ejecución que ocurra en el sistema aparecerá aquí agrupado automáticamente.
                </p>
              </div>
            ) : (
              logs.map((item) => {
                const isExpanded = expandedId === item.id;
                const draftNote = notesDraft[item.id] ?? item.resolution_notes ?? '';

                return (
                  <div
                    key={item.id}
                    className="rounded-2xl bg-slate-950/70 border border-slate-800 hover:border-slate-700 transition-all overflow-hidden"
                  >
                    <div className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1.5 flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-black bg-amber-500/20 text-amber-300 border border-amber-500/40 font-mono">
                            <Flame className="w-3 h-3" />
                            ×{item.occurrences}
                          </span>
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-indigo-950 text-indigo-300 border border-indigo-800/70">
                            {item.module}
                          </span>
                          {item.http_status && (
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold font-mono bg-slate-800 text-slate-200 border border-slate-700">
                              HTTP {item.http_status}
                            </span>
                          )}
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border ${severityBadge(item.severity)}`}>
                            {item.severity}
                          </span>
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border ${statusBadge(item.status)}`}>
                            {item.status === 'open'
                              ? 'Abierto'
                              : item.status === 'investigating'
                                ? 'En Revisión'
                                : item.status === 'resolved'
                                  ? 'Resuelto'
                                  : 'Ignorado'}
                          </span>
                        </div>

                        <p className="text-xs font-mono text-cyan-300 break-all">
                          <span className="text-slate-500">Acción:</span> {item.action_trigger || 'N/A'}
                          {item.route ? <span className="text-slate-500"> · Ruta: {item.route}</span> : null}
                        </p>

                        <p className="text-sm font-semibold text-white break-words">{item.error_message}</p>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400 pt-0.5">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3 text-slate-500" />
                            Última vez: <strong className="text-slate-300">{formatShortDate(item.last_seen_at)}</strong>
                          </span>
                          {item.last_user_email && (
                            <span className="inline-flex items-center gap-1">
                              <Users className="w-3 h-3 text-slate-500" />
                              {item.last_user_email}
                              {item.last_user_role ? ` (${item.last_user_role})` : ''}
                              {item.affected_users?.length > 1 ? ` +${item.affected_users.length - 1} más` : ''}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => handleCopyDiagnostic(item)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold cursor-pointer"
                          title="Copiar diagnóstico formateado"
                        >
                          {copiedId === item.id ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                              <span>Copiado</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copiar</span>
                            </>
                          )}
                        </button>

                        {item.status !== 'resolved' && (
                          <button
                            disabled={savingId === item.id}
                            onClick={() => handleUpdate(item, 'resolved')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-950/70 hover:bg-emerald-900/80 border border-emerald-700/60 text-emerald-300 text-[11px] font-bold cursor-pointer"
                            title="Marcar como resuelto"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Resolver</span>
                          </button>
                        )}

                        <button
                          onClick={() => setExpandedId(isExpanded ? null : item.id)}
                          className="p-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                          title="Ver detalles técnicos y notas"
                        >
                          {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="px-4 pb-4 pt-3 border-t border-slate-800/80 bg-slate-900/50 space-y-3 text-xs">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3 space-y-1">
                            <p className="text-[10px] font-bold uppercase text-slate-400">Detalle de Impacto</p>
                            <p className="text-slate-300">
                              <span className="text-slate-500">Primera detección:</span> {formatShortDate(item.first_seen_at)}
                            </p>
                            <p className="text-slate-300">
                              <span className="text-slate-500">Origen:</span> {item.source} · <span className="text-slate-500">Huella:</span>{' '}
                              <code className="text-[10px] text-slate-400">{item.fingerprint.slice(0, 12)}</code>
                            </p>
                            <p className="text-slate-300 break-all">
                              <span className="text-slate-500">Usuarios afectados ({item.affected_users?.length || 0}):</span>{' '}
                              {(item.affected_users || []).join(', ') || 'Sin registrar'}
                            </p>
                          </div>

                          <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3 space-y-1">
                            <p className="text-[10px] font-bold uppercase text-slate-400">Contexto Capturado</p>
                            <pre className="text-[11px] text-slate-300 font-mono whitespace-pre-wrap break-all max-h-28 overflow-y-auto">
                              {Object.keys(item.sample_context || {}).length > 0
                                ? JSON.stringify(item.sample_context, null, 2)
                                : 'Sin contexto adicional'}
                            </pre>
                          </div>
                        </div>

                        {item.error_stack && (
                          <div className="rounded-xl bg-slate-950 border border-slate-800 p-3">
                            <p className="text-[10px] font-bold uppercase text-slate-400 mb-1">Stack Trace</p>
                            <pre className="text-[11px] text-rose-200/90 font-mono whitespace-pre-wrap break-all max-h-40 overflow-y-auto">
                              {item.error_stack}
                            </pre>
                          </div>
                        )}

                        <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-end">
                          <div className="flex-1">
                            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                              Notas de solución / seguimiento Dev
                            </label>
                            <input
                              type="text"
                              value={draftNote}
                              onChange={(e) => setNotesDraft((prev) => ({ ...prev, [item.id]: e.target.value }))}
                              placeholder="Ej. Corregido en commit xyz / Pendiente migración..."
                              className="w-full px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:border-indigo-500"
                            />
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              disabled={savingId === item.id}
                              onClick={() => handleUpdate(item, undefined, true)}
                              className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer"
                            >
                              Guardar Nota
                            </button>
                            {item.status !== 'investigating' && (
                              <button
                                disabled={savingId === item.id}
                                onClick={() => handleUpdate(item, 'investigating')}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-blue-950/70 hover:bg-blue-900/70 border border-blue-700/60 text-blue-300 text-xs font-semibold cursor-pointer"
                              >
                                <Wrench className="w-3.5 h-3.5" />
                                <span>En Revisión</span>
                              </button>
                            )}
                            {item.status !== 'ignored' && (
                              <button
                                disabled={savingId === item.id}
                                onClick={() => handleUpdate(item, 'ignored')}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
                              >
                                <EyeOff className="w-3.5 h-3.5" />
                                <span>Ignorar</span>
                              </button>
                            )}
                            {item.status !== 'open' && (
                              <button
                                disabled={savingId === item.id}
                                onClick={() => handleUpdate(item, 'open')}
                                className="px-2.5 py-1.5 rounded-xl bg-rose-950/70 hover:bg-rose-900/70 border border-rose-700/60 text-rose-300 text-xs font-semibold cursor-pointer"
                              >
                                Reabrir
                              </button>
                            )}
                            <button
                              disabled={savingId === item.id}
                              onClick={() => handleDelete(item.id)}
                              className="p-1.5 rounded-xl bg-slate-800 hover:bg-rose-900/80 text-slate-400 hover:text-rose-200 cursor-pointer"
                              title="Eliminar registro"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
