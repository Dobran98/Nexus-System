'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import {
  ArrowLeft, CheckCircle2, AlertCircle, Clock, RotateCcw,
  ChevronRight, ChevronLeft, User, Building2, Phone, Hash,
  ShieldCheck, Sparkles, BarChart3, RefreshCw, Users, Layers,
  Award, Scissors, Download, Upload, Search, GitBranch,
  Plus, Trash2, Check, XCircle, Zap, TrendingUp, Undo2
} from 'lucide-react';
import { ModuleManualButton } from '@/components/ModuleManualButton';

interface ReclasificacionRecord {
  id: number;
  lote_id: string;
  n_fila: number;
  modo: string;
  estado_geo: string;
  municipio: string;
  parroquia: string;
  correlativo: string;
  status_original: string;
  nuevo_status: string | null;
  codigo_situr: string | null;
  codigo_cne: string | null;
  nombre_obpp: string | null;
  responsable_nombre: string | null;
  cedula: string | null;
  telefono: string | null;
  codigo_incidencia: string | null;
  descripcion_detallada: string | null;
  institucion_responsable: string | null;
  tipo_accion: string | null;
  categoria: string | null;
  subcategoria: string | null;
  rama_area: string | null;
  nueva_rama_area: string | null;
  asignado_a_usuario: string | null;
  asignado_celula?: string | null;
  clasificado_por: string | null;
  observaciones: string | null;
  estado_revision: 'pendiente' | 'verificado' | 'corregido' | 'descartado' | 'duda';
  consolidado?: boolean;
  revision_coordinador?: string | null;
  revision_nota?: string | null;
}

interface TeamMember {
  id: string;
  usuario: string;
  nombre: string;
  email: string | null;
  celula: string;
  activo_hoy: boolean;
  lote_inicial: number;
  lote_recarga: number;
  pendientes: number;
  verificados: number;
  consolidados: number;
  analizados_hoy: number;
}

interface ExtraFieldDef {
  nombre: string;
  label: string;
  tipo: 'texto' | 'lista' | 'numero';
  opciones: string[];
  requerido: boolean;
}

interface CascadeSchema {
  niveles: string[];
  estados: string[];
  camposNormales: ExtraFieldDef[];
  matriz: string[][];
}

interface SummaryData {
  activeLoteId: string | null;
  lotes: any[];
  totals: {
    total: number;
    sin_asignar: number;
    en_bandejas: number;
    listos_corte: number;
    consolidados: number;
    verificados: number;
    pendientes: number;
    revisiones_pendientes: number;
    activos_hoy: number;
    pctGlobal: number;
  };
  recommendation: {
    icon: string;
    title: string;
    detail: string;
    actionKey: string;
  };
  equipo: TeamMember[];
  leaderboard: Array<{
    operator: string;
    total: number;
    verificado: number;
    pendiente: number;
    consolidado: number;
    pct: number;
  }>;
  cortes: any[];
  schema: CascadeSchema;
}

interface DesempenoData {
  dias: number;
  totalEventos: number;
  analistas: Array<{
    analista: string;
    celula: string;
    asignados: number;
    analizados: number;
    reintentos: number;
    incidencias: number;
    devueltos: number;
    rectificados: number;
    aprobados: number;
    cortes: number;
    calidadPct: number;
  }>;
  diario: Array<{
    fecha: string;
    analizados: number;
    cortes: number;
    devueltos: number;
    rectificados: number;
  }>;
}

const SNIPPETS_OBSERVACION = [
  'Se verificó contacto con el ciudadano afectado.',
  'Institución competente atendió y solventó la solicitud.',
  'Se corrige rama y tipificación en cascada técnica.',
  'Teléfono apagado o sin respuesta tras múltiples intentos.',
  'Caso derivado a inspección técnica en terreno.',
  'Registro duplicado consolidado y desestimado.',
];

function uniqueCascadeOptions(matriz: string[][], levelIdx: number, parents: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const row of matriz) {
    let matches = true;
    for (let i = 0; i < levelIdx; i++) {
      if (parents[i] && String(row[i] || '').trim() !== parents[i]) {
        matches = false;
        break;
      }
    }
    if (!matches) continue;
    const val = String(row[levelIdx] || '').trim();
    if (val && !seen.has(val)) {
      seen.add(val);
      out.push(val);
    }
  }
  return out;
}

function findCascadeNote(matriz: string[][], vals: string[]): string {
  for (const row of matriz) {
    const match = vals.every((v, idx) => !v || String(row[idx] || '').trim() === v);
    if (match && row[3]) return String(row[3]).trim();
  }
  return '';
}

function downloadRecordsCsv(filename: string, rows: any[]) {
  if (!rows.length) return;
  const cols = [
    'id', 'n_fila', 'correlativo', 'estado_geo', 'municipio', 'parroquia',
    'nombre_obpp', 'responsable_nombre', 'cedula', 'telefono', 'status_original',
    'nuevo_status', 'rama_area', 'nueva_rama_area', 'categoria', 'subcategoria',
    'tipo_accion', 'institucion_responsable', 'observaciones', 'estado_revision',
    'consolidado', 'revision_coordinador', 'asignado_a_usuario', 'clasificado_por'
  ];
  const escape = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [cols.join(','), ...rows.map((r) => cols.map((c) => escape(r[c])).join(','))];
  const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function ReclasificacionPage() {
  const [activeTab, setActiveTab] = useState<'triage' | 'hub' | 'desempeno' | 'catalogo'>('triage');
  const [canCoordinate, setCanCoordinate] = useState<boolean>(false);
  const [selectedLoteId, setSelectedLoteId] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [actionBusy, setActionBusy] = useState<string | null>(null);

  const [records, setRecords] = useState<ReclasificacionRecord[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [queueFilter, setQueueFilter] = useState<string>('');
  const [showOnlyPending, setShowOnlyPending] = useState<boolean>(false);

  const [summary, setSummary] = useState<SummaryData | null>(null);
  const [revisiones, setRevisiones] = useState<ReclasificacionRecord[]>([]);
  const [desempeno, setDesempeno] = useState<DesempenoData | null>(null);
  const [diasDesempeno, setDiasDesempeno] = useState<number>(30);

  const [feedbackMsg, setFeedbackMsg] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  // Formulario dinámico de captura en cascada
  const [selectedStatus, setSelectedStatus] = useState<string>('Solucionado');
  const [selectedRama, setSelectedRama] = useState<string>('');
  const [selectedCategoria, setSelectedCategoria] = useState<string>('');
  const [selectedSubcategoria, setSelectedSubcategoria] = useState<string>('');
  const [selectedTipoAccion, setSelectedTipoAccion] = useState<string>('');
  const [institucionResp, setInstitucionResp] = useState<string>('');
  const [observaciones, setObservaciones] = useState<string>('');

  // Gestión de equipo Hub & Spoke
  const [newAnalyst, setNewAnalyst] = useState({
    usuario: '', nombre: '', email: '', celula: 'CELULA_1', lote_inicial: 30, lote_recarga: 15,
  });

  // Editor de catálogo en cascada + TSV import
  const [editableSchema, setEditableSchema] = useState<CascadeSchema | null>(null);
  const [tsvCascadeText, setTsvCascadeText] = useState<string>('');
  const [importBatchName, setImportBatchName] = useState<string>('');
  const [importTsvText, setImportTsvText] = useState<string>('');

  const notify = useCallback((text: string, type: 'success' | 'error' = 'success') => {
    setFeedbackMsg({ text, type });
    setTimeout(() => setFeedbackMsg(null), 4000);
  }, []);

  const schema: CascadeSchema = useMemo(
    () =>
      summary?.schema ||
      editableSchema || {
        niveles: ['Rama / Área', 'Categoría', 'Subcategoría'],
        estados: ['Solucionado', 'En Proceso', 'Pendiente', 'Reintento', 'Incidencia', 'No Aplica', 'Duplicado'],
        camposNormales: [],
        matriz: [],
      },
    [summary?.schema, editableSchema]
  );

  const fetchQueue = useCallback(async (loteOverride?: string, scopeAll = false) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ action: 'my_queue' });
      const lote = loteOverride ?? selectedLoteId;
      if (lote) qs.set('lote_id', lote);
      if (scopeAll) qs.set('scope', 'all');

      const res = await fetch(`/api/admin/reclasificacion?${qs.toString()}`);
      const data = await res.json();
      if (data.success && data.records) {
        setRecords(data.records);
        setCurrentIndex(0);
        setCanCoordinate(Boolean(data.canCoordinate));
        if (!selectedLoteId && data.lotes?.[0]?.id) {
          setSelectedLoteId(data.lotes[0].id);
        }
        if (data.schema && !editableSchema) {
          setEditableSchema(data.schema);
        }
      }
    } catch (err) {
      console.error('Error fetching queue:', err);
    } finally {
      setLoading(false);
    }
  }, [selectedLoteId, editableSchema]);

  const fetchSummary = useCallback(async (loteOverride?: string) => {
    try {
      const qs = new URLSearchParams({ action: 'summary' });
      const lote = loteOverride ?? selectedLoteId;
      if (lote) qs.set('lote_id', lote);

      const res = await fetch(`/api/admin/reclasificacion?${qs.toString()}`);
      const data = await res.json();
      if (data.success) {
        setSummary(data);
        if (data.schema) setEditableSchema(data.schema);
        if (!selectedLoteId && data.activeLoteId) setSelectedLoteId(data.activeLoteId);
      }
    } catch (err) {
      console.error('Error fetching summary:', err);
    }
  }, [selectedLoteId]);

  const fetchRevisiones = useCallback(async () => {
    if (!canCoordinate) return;
    try {
      const qs = new URLSearchParams({ action: 'revisiones' });
      if (selectedLoteId) qs.set('lote_id', selectedLoteId);
      const res = await fetch(`/api/admin/reclasificacion?${qs.toString()}`);
      const data = await res.json();
      if (data.success) setRevisiones(data.records || []);
    } catch {}
  }, [canCoordinate, selectedLoteId]);

  const fetchDesempeno = useCallback(async (dias = diasDesempeno) => {
    try {
      const res = await fetch(`/api/admin/reclasificacion?action=desempeno&dias=${dias}`);
      const data = await res.json();
      if (data.success) setDesempeno(data);
    } catch {}
  }, [diasDesempeno]);

  useEffect(() => {
    fetchQueue();
    fetchSummary();
  }, []);

  useEffect(() => {
    if (activeTab === 'hub') {
      fetchSummary();
      fetchRevisiones();
    } else if (activeTab === 'desempeno') {
      fetchDesempeno();
    }
  }, [activeTab, fetchSummary, fetchRevisiones, fetchDesempeno]);

  const filteredRecords = useMemo(() => {
    const term = queueFilter.trim().toLowerCase();
    return records.filter((r) => {
      if (showOnlyPending && r.estado_revision !== 'pendiente') return false;
      if (!term) return true;
      return (
        String(r.correlativo || '').toLowerCase().includes(term) ||
        String(r.nombre_obpp || '').toLowerCase().includes(term) ||
        String(r.responsable_nombre || '').toLowerCase().includes(term) ||
        String(r.telefono || '').toLowerCase().includes(term) ||
        String(r.parroquia || '').toLowerCase().includes(term)
      );
    });
  }, [records, queueFilter, showOnlyPending]);

  const currentRecord = filteredRecords[currentIndex] || filteredRecords[0] || null;

  // Sincronizar campos al cambiar registro activo
  useEffect(() => {
    if (currentRecord) {
      setSelectedStatus(currentRecord.nuevo_status || currentRecord.status_original || 'Solucionado');
      setSelectedRama(currentRecord.nueva_rama_area || currentRecord.rama_area || '');
      setSelectedCategoria(currentRecord.categoria || '');
      setSelectedSubcategoria(currentRecord.subcategoria || '');
      setSelectedTipoAccion(currentRecord.tipo_accion || '');
      setInstitucionResp(currentRecord.institucion_responsable || '');
      setObservaciones(currentRecord.observaciones || '');
    }
  }, [currentRecord?.id]);

  // Opciones en cascada calculadas desde matriz
  const nivel1Options = useMemo(() => {
    const opts = uniqueCascadeOptions(schema.matriz, 0, []);
    if (selectedRama && !opts.includes(selectedRama)) opts.unshift(selectedRama);
    return opts;
  }, [schema.matriz, selectedRama]);

  const nivel2Options = useMemo(() => {
    const opts = uniqueCascadeOptions(schema.matriz, 1, [selectedRama]);
    if (selectedCategoria && !opts.includes(selectedCategoria)) opts.unshift(selectedCategoria);
    return opts;
  }, [schema.matriz, selectedRama, selectedCategoria]);

  const nivel3Options = useMemo(() => {
    const opts = uniqueCascadeOptions(schema.matriz, 2, [selectedRama, selectedCategoria]);
    if (selectedSubcategoria && !opts.includes(selectedSubcategoria)) opts.unshift(selectedSubcategoria);
    return opts;
  }, [schema.matriz, selectedRama, selectedCategoria, selectedSubcategoria]);

  const cascadeTooltip = useMemo(
    () => findCascadeNote(schema.matriz, [selectedRama, selectedCategoria, selectedSubcategoria]),
    [schema.matriz, selectedRama, selectedCategoria, selectedSubcategoria]
  );

  const handleSaveAndNext = useCallback(
    async (markStatus: 'verificado' | 'descartado' | 'pendiente' = 'verificado') => {
      if (!currentRecord) return;
      setSaving(true);
      try {
        const res = await fetch('/api/admin/reclasificacion', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: currentRecord.id,
            nuevo_status: selectedStatus,
            nueva_rama_area: selectedRama,
            categoria: selectedCategoria,
            subcategoria: selectedSubcategoria,
            tipo_accion: selectedTipoAccion,
            institucion_responsable: institucionResp,
            observaciones: observaciones.trim(),
            estado_revision: markStatus,
          }),
        });
        const data = await res.json();
        if (!data.success) {
          notify(data.error || 'Error guardando caso', 'error');
          return;
        }
        setRecords((prev) =>
          prev.map((r) =>
            r.id === currentRecord.id
              ? {
                  ...r,
                  nuevo_status: selectedStatus,
                  nueva_rama_area: selectedRama,
                  categoria: selectedCategoria,
                  subcategoria: selectedSubcategoria,
                  tipo_accion: selectedTipoAccion,
                  institucion_responsable: institucionResp,
                  observaciones,
                  estado_revision: markStatus,
                }
              : r
          )
        );
        notify(`✅ Caso ${currentRecord.correlativo || '#' + currentRecord.id} guardado`, 'success');
        if (currentIndex < filteredRecords.length - 1) {
          setCurrentIndex((i) => i + 1);
        } else {
          fetchSummary();
        }
      } catch (err: any) {
        notify(err.message || 'Error de conexión', 'error');
      } finally {
        setSaving(false);
      }
    },
    [
      currentRecord,
      selectedStatus,
      selectedRama,
      selectedCategoria,
      selectedSubcategoria,
      selectedTipoAccion,
      institucionResp,
      observaciones,
      currentIndex,
      filteredRecords.length,
      fetchSummary,
      notify,
    ]
  );

  // Atajo Ctrl + Enter para guardar rápido
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (activeTab === 'triage' && (e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        handleSaveAndNext('verificado');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeTab, handleSaveAndNext]);

  const runHubAction = async (action: string, extraBody: Record<string, any> = {}) => {
    const loteId = selectedLoteId || summary?.activeLoteId;
    if (!loteId && ['distribuir', 'corte', 'self_assign'].includes(action)) {
      notify('No hay un lote activo seleccionado.', 'error');
      return;
    }
    setActionBusy(action);
    try {
      const res = await fetch('/api/admin/reclasificacion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, lote_id: loteId, ...extraBody }),
      });
      const data = await res.json();
      if (!res.ok || data.success === false) {
        notify(data.error || data.message || 'No se pudo completar la acción', 'error');
      } else {
        notify(data.message || 'Acción ejecutada correctamente', 'success');
        await Promise.all([fetchSummary(), fetchQueue(), fetchRevisiones()]);
      }
    } catch (err: any) {
      notify(err.message || 'Error de red', 'error');
    } finally {
      setActionBusy(null);
    }
  };

  const handleExportCsv = async (onlyConsolidated: boolean) => {
    try {
      const qs = new URLSearchParams({ action: 'export', only_consolidated: String(onlyConsolidated) });
      if (selectedLoteId) qs.set('lote_id', selectedLoteId);
      const res = await fetch(`/api/admin/reclasificacion?${qs.toString()}`);
      const data = await res.json();
      if (data.success && data.rows?.length) {
        downloadRecordsCsv(
          `reclasificacion_${onlyConsolidated ? 'consolidado' : 'completo'}_${new Date().toISOString().slice(0, 10)}.csv`,
          data.rows
        );
        notify(`Descargado CSV con ${data.rows.length} registros`, 'success');
      } else {
        notify('No hay filas para exportar con ese filtro', 'error');
      }
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleApplyTsvCascade = () => {
    if (!editableSchema || !tsvCascadeText.trim()) return;
    const rows = tsvCascadeText
      .split(/\r?\n/)
      .map((line) => line.split('\t').map((c) => c.trim()))
      .filter((cols) => cols.some(Boolean));
    if (!rows.length) return;
    setEditableSchema({
      ...editableSchema,
      matriz: [...editableSchema.matriz, ...rows.map((r) => [r[0] || '', r[1] || '', r[2] || '', r[3] || ''])],
    });
    setTsvCascadeText('');
    notify(`Se agregaron ${rows.length} reglas en cascada. Pulsa "Guardar Catálogo" para persistir.`, 'success');
  };

  const handleImportLoteTsv = async () => {
    if (!importBatchName.trim() || !importTsvText.trim()) {
      notify('Indica el nombre del lote y pega las filas desde Excel/Sheets.', 'error');
      return;
    }
    const lines = importTsvText.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) {
      notify('Pega al menos fila de encabezados + 1 fila de datos.', 'error');
      return;
    }
    const headers = lines[0].split('\t').map((h) => h.trim().toLowerCase());
    const parsedRows = lines.slice(1).map((line) => {
      const vals = line.split('\t').map((v) => v.trim());
      const obj: Record<string, string> = {};
      headers.forEach((h, i) => {
        const val = vals[i] || '';
        if (h.includes('correlativo') || h === 'id' || h === 'id_registro') obj.correlativo = val;
        else if (h.includes('estado') && !h.includes('status')) obj.estado_geo = val;
        else if (h.includes('municipio')) obj.municipio = val;
        else if (h.includes('parroquia')) obj.parroquia = val;
        else if (h.includes('situr')) obj.codigo_situr = val;
        else if (h.includes('cne')) obj.codigo_cne = val;
        else if (h.includes('obpp')) obj.nombre_obpp = val;
        else if (h.includes('responsable') || h.includes('vocero')) obj.responsable_nombre = val;
        else if (h.includes('cedula') || h.includes('cédula')) obj.cedula = val;
        else if (h.includes('tel')) obj.telefono = val;
        else if (h.includes('rama') || h.includes('area')) obj.rama_area = val;
        else if (h.includes('subcat')) obj.subcategoria = val;
        else if (h.includes('cat')) obj.categoria = val;
        else if (h.includes('status') || h.includes('estatus')) obj.status_original = val;
        else if (h.includes('desc') || h.includes('problema') || h.includes('incidencia')) obj.descripcion_detallada = val;
      });
      return obj;
    });

    await runHubAction('importar_lote', { nombre_lote: importBatchName.trim(), rows: parsedRows });
    setImportBatchName('');
    setImportTsvText('');
  };

  const completedInQueue = records.filter((r) => r.estado_revision !== 'pendiente').length;
  const queuePct = records.length > 0 ? Math.round((completedInQueue / records.length) * 100) : 0;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* HEADER UNIFICADO */}
      <header className="sticky top-0 z-40 bg-slate-900/95 backdrop-blur-xl border-b border-slate-800 px-5 py-3 flex flex-wrap items-center justify-between gap-3 shadow-xl">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-all flex items-center gap-2 text-xs font-semibold"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Panel Maestro</span>
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-amber-400 animate-pulse" />
              <h1 className="text-sm sm:text-base font-black text-white tracking-tight flex items-center gap-2">
                Reclasificación & Control Hub-and-Spoke
                <span className="hidden md:inline text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                  CASCADA + CORTES + QA
                </span>
              </h1>
            </div>
            <p className="text-[11px] text-slate-400">
              Sistema unificado Nexus • Catálogo padre-hijo en vivo, cortes de consolidación e inteligencia de equipo
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {summary?.lotes && summary.lotes.length > 0 && (
            <select
              value={selectedLoteId}
              onChange={(e) => {
                setSelectedLoteId(e.target.value);
                fetchQueue(e.target.value);
                fetchSummary(e.target.value);
              }}
              className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-slate-200 font-semibold"
            >
              {summary.lotes.map((l: any) => (
                <option key={l.id} value={l.id}>
                  📦 {l.nombre_lote} ({l.total_reclasificados || 0}/{l.total_registros || 0})
                </option>
              ))}
            </select>
          )}

          <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs font-semibold">
            <button
              onClick={() => setActiveTab('triage')}
              className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-all cursor-pointer ${
                activeTab === 'triage' ? 'bg-amber-500 text-slate-950 font-black' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Mi Bandeja ({records.length})</span>
            </button>
            {canCoordinate && (
              <>
                <button
                  onClick={() => setActiveTab('hub')}
                  className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-all cursor-pointer ${
                    activeTab === 'hub' ? 'bg-amber-500 text-slate-950 font-black' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>Centro Hub</span>
                </button>
                <button
                  onClick={() => setActiveTab('desempeno')}
                  className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-all cursor-pointer ${
                    activeTab === 'desempeno' ? 'bg-amber-500 text-slate-950 font-black' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <TrendingUp className="w-3.5 h-3.5" />
                  <span>Inteligencia</span>
                </button>
                <button
                  onClick={() => setActiveTab('catalogo')}
                  className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-all cursor-pointer ${
                    activeTab === 'catalogo' ? 'bg-amber-500 text-slate-950 font-black' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <GitBranch className="w-3.5 h-3.5" />
                  <span>Cascada & Importar</span>
                </button>
              </>
            )}
          </div>

          <ModuleManualButton initialModuleId="reclasificacion" />
        </div>
      </header>

      {feedbackMsg && (
        <div
          className={`mx-auto mt-3 px-4 py-2 rounded-xl border text-xs font-semibold flex items-center gap-2 shadow-lg max-w-2xl ${
            feedbackMsg.type === 'success'
              ? 'bg-emerald-950/90 border-emerald-700 text-emerald-300'
              : 'bg-rose-950/90 border-rose-700 text-rose-300'
          }`}
        >
          {feedbackMsg.type === 'success' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          <span>{feedbackMsg.text}</span>
        </div>
      )}

      <main className="flex-1 p-4 md:p-6 max-w-7xl mx-auto w-full space-y-6">
        {/* ════════════════════ TAB 1: MI BANDEJA (ANALISTA) ════════════════════ */}
        {activeTab === 'triage' && (
          <div className="space-y-4">
            <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="px-3 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-bold">
                  Progreso Bandeja: {completedInQueue} / {records.length} ({queuePct}%)
                </div>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={queueFilter}
                    onChange={(e) => { setQueueFilter(e.target.value); setCurrentIndex(0); }}
                    placeholder="Filtrar correlativo, OBPP, teléfono..."
                    className="bg-slate-950 border border-slate-700 rounded-xl pl-8 pr-3 py-1.5 text-xs text-slate-200 w-56"
                  />
                </div>
                <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showOnlyPending}
                    onChange={(e) => { setShowOnlyPending(e.target.checked); setCurrentIndex(0); }}
                  />
                  <span>Solo pendientes</span>
                </label>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => runHubAction('self_assign', { count: 15 })}
                  disabled={actionBusy === 'self_assign'}
                  className="px-3 py-1.5 rounded-xl bg-sky-600/20 hover:bg-sky-600/30 border border-sky-500/40 text-sky-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{actionBusy === 'self_assign' ? 'Asignando...' : 'Solicitar +15 Casos'}</span>
                </button>
                <button
                  onClick={() => fetchQueue()}
                  className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                  title="Recargar bandeja"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {loading ? (
              <div className="py-20 text-center text-slate-400 text-sm">Cargando bandeja de reclasificación...</div>
            ) : !currentRecord ? (
              <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-10 text-center space-y-3">
                <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
                <h3 className="text-lg font-bold text-white">No hay casos pendientes visibles en tu bandeja</h3>
                <p className="text-xs text-slate-400 max-w-md mx-auto">
                  Puedes solicitar un nuevo bloque de 15 registros del pool general o pedirle a Coordinación que ejecute la distribución.
                </p>
                <button
                  onClick={() => runHubAction('self_assign', { count: 15 })}
                  className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs cursor-pointer"
                >
                  Tomar 15 Casos Disponibles
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* COLUMNA IZQ: EXPEDIENTE DEL CASO */}
                <div className="lg:col-span-5 space-y-4">
                  <div className="bg-slate-900/85 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-xl">
                    <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                      <div>
                        <span className="text-[10px] font-mono uppercase tracking-wider text-amber-400 font-bold">
                          Registro {currentIndex + 1} de {filteredRecords.length} • Fila #{currentRecord.n_fila || currentRecord.id}
                        </span>
                        <h2 className="text-lg font-black text-white mt-0.5 flex items-center gap-2">
                          <Hash className="w-4 h-4 text-amber-400" />
                          {currentRecord.correlativo || `CASO-${currentRecord.id}`}
                        </h2>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold uppercase ${
                          currentRecord.estado_revision === 'verificado'
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : currentRecord.estado_revision === 'descartado'
                            ? 'bg-slate-700 text-slate-300'
                            : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                        }`}
                      >
                        {currentRecord.estado_revision}
                      </span>
                    </div>

                    {currentRecord.revision_nota && (
                      <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-700/60 text-xs text-rose-200">
                        <strong>Nota QA Coordinador:</strong> {currentRecord.revision_nota}
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div className="bg-slate-950/70 p-2.5 rounded-xl border border-slate-800/80">
                        <span className="text-[10px] text-slate-500 block">Ubicación Geográfica</span>
                        <strong className="text-slate-200">
                          {currentRecord.estado_geo} / {currentRecord.municipio}
                        </strong>
                        <span className="text-[11px] text-slate-400 block">{currentRecord.parroquia}</span>
                      </div>
                      <div className="bg-slate-950/70 p-2.5 rounded-xl border border-slate-800/80">
                        <span className="text-[10px] text-slate-500 block">Códigos Electorales</span>
                        <strong className="text-slate-200 block">SITUR: {currentRecord.codigo_situr || '—'}</strong>
                        <span className="text-[11px] text-slate-400">CNE: {currentRecord.codigo_cne || '—'}</span>
                      </div>
                    </div>

                    <div className="bg-slate-950/70 p-3 rounded-xl border border-slate-800/80 space-y-1.5 text-xs">
                      <div className="flex items-center gap-2 text-slate-200 font-bold">
                        <Building2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                        <span>{currentRecord.nombre_obpp || 'OBPP no especificada'}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-4 text-slate-400 pt-1">
                        <span className="flex items-center gap-1">
                          <User className="w-3.5 h-3.5 text-slate-500" />
                          {currentRecord.responsable_nombre || 'Sin responsable'} ({currentRecord.cedula || 'S/C'})
                        </span>
                        <span className="flex items-center gap-1 text-emerald-400 font-mono font-bold">
                          <Phone className="w-3.5 h-3.5" />
                          {currentRecord.telefono || 'Sin teléfono'}
                        </span>
                      </div>
                    </div>

                    <div className="bg-slate-950/90 p-3.5 rounded-xl border border-slate-800 text-xs space-y-2">
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>Status Original: <strong className="text-white">{currentRecord.status_original || '—'}</strong></span>
                        <span>Rama Origen: <strong className="text-amber-300">{currentRecord.rama_area || '—'}</strong></span>
                      </div>
                      <p className="text-slate-200 leading-relaxed whitespace-pre-wrap">
                        {currentRecord.descripcion_detallada || 'Sin descripción detallada.'}
                      </p>
                      {(currentRecord.categoria || currentRecord.subcategoria) && (
                        <div className="text-[11px] text-slate-400 pt-1 border-t border-slate-800">
                          Origen: {currentRecord.categoria || '—'} → {currentRecord.subcategoria || '—'}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <button
                        onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                        disabled={currentIndex === 0}
                        className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" /> Anterior
                      </button>
                      <button
                        onClick={() => setCurrentIndex((i) => Math.min(filteredRecords.length - 1, i + 1))}
                        disabled={currentIndex >= filteredRecords.length - 1}
                        className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        Siguiente <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* COLUMNA DER: FORMULARIO DE CAPTURA EN CASCADA DINÁMICA */}
                <div className="lg:col-span-7 bg-slate-900/85 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-xl">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                    <h3 className="text-sm font-black text-white flex items-center gap-2">
                      <Layers className="w-4 h-4 text-amber-400" />
                      Clasificación & Captura en Cascada
                    </h3>
                    <span className="text-[11px] text-slate-400">Atajo: Ctrl + Enter para guardar y avanzar</span>
                  </div>

                  {/* Nuevo Status */}
                  <div>
                    <label className="text-[11px] font-bold uppercase text-slate-400 block mb-2">
                      1. Estado Operativo / Resolución
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {schema.estados.map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setSelectedStatus(st)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                            selectedStatus === st
                              ? 'bg-amber-500 text-slate-950 border-amber-400 shadow-md'
                              : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-600'
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Selectores Dependientes en Cascada */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-400 block mb-1">
                        {schema.niveles[0] || 'Rama / Área'}
                      </label>
                      <select
                        value={selectedRama}
                        onChange={(e) => {
                          setSelectedRama(e.target.value);
                          setSelectedCategoria('');
                          setSelectedSubcategoria('');
                        }}
                        className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                      >
                        <option value="">-- Seleccionar --</option>
                        {nivel1Options.map((o) => (
                          <option key={o} value={o}>{o}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="text-[11px] font-bold text-slate-400 block mb-1">
                        {schema.niveles[1] || 'Categoría'}
                      </label>
                      <select
                        value={selectedCategoria}
                        onChange={(e) => {
                          setSelectedCategoria(e.target.value);
                          setSelectedSubcategoria('');
                        }}
                        className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                      >
                        <option value="">-- Seleccionar --</option>
                        {nivel2Options.map((o) => (
                          <option key={o} value={o}>{o}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="text-[11px] font-bold text-slate-400 block mb-1">
                        {schema.niveles[2] || 'Subcategoría'}
                      </label>
                      <select
                        value={selectedSubcategoria}
                        onChange={(e) => setSelectedSubcategoria(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                      >
                        <option value="">-- Seleccionar --</option>
                        {nivel3Options.map((o) => (
                          <option key={o} value={o}>{o}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {cascadeTooltip && (
                    <div className="px-3 py-2 rounded-xl bg-sky-950/60 border border-sky-700/50 text-xs text-sky-200">
                      💡 <strong>Guía Técnica:</strong> {cascadeTooltip}
                    </div>
                  )}

                  {/* Campos Extra Estructurados */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-400 block mb-1">Tipo de Acción</label>
                      <select
                        value={selectedTipoAccion}
                        onChange={(e) => setSelectedTipoAccion(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                      >
                        <option value="">-- Sin definir --</option>
                        {(schema.camposNormales?.[0]?.opciones || ['Visita', 'Inspección Técnica', 'Traslado', 'Operativo', 'Vehículo Especializado', 'Desestimar']).map((op) => (
                          <option key={op} value={op}>{op}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-400 block mb-1">Institución / Ente Responsable</label>
                      <input
                        type="text"
                        value={institucionResp}
                        onChange={(e) => setInstitucionResp(e.target.value)}
                        placeholder="Ej. Hidrocapital, Corpoelec, Alcaldía..."
                        className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                      />
                    </div>
                  </div>

                  {/* Observaciones + Snippets */}
                  <div>
                    <label className="text-[11px] font-bold text-slate-400 block mb-1">Observaciones & Bitácora</label>
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {SNIPPETS_OBSERVACION.map((snip, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => setObservaciones((o) => (o ? `${o} | ${snip}` : snip))}
                          className="text-[10px] px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 cursor-pointer"
                        >
                          + {snip.slice(0, 34)}...
                        </button>
                      ))}
                    </div>
                    <textarea
                      rows={3}
                      value={observaciones}
                      onChange={(e) => setObservaciones(e.target.value)}
                      placeholder="Detalle de gestión, verificación telefónica o motivo de reclasificación..."
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
                    <button
                      type="button"
                      onClick={() => handleSaveAndNext('descartado')}
                      disabled={saving}
                      className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-rose-950 border border-slate-700 hover:border-rose-700 text-slate-300 hover:text-rose-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <XCircle className="w-4 h-4" /> Descartar / Duplicado
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSaveAndNext('verificado')}
                      disabled={saving}
                      className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-black text-xs flex items-center gap-2 shadow-lg cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{saving ? 'Guardando...' : 'Validar & Siguiente Caso'}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ════════════════════ TAB 2: CENTRO DE CONTROL HUB & SPOKE ════════════════════ */}
        {activeTab === 'hub' && canCoordinate && summary && (
          <div className="space-y-6">
            {/* Banner de Recomendación Inteligente */}
            <div className="bg-gradient-to-r from-sky-950/80 via-indigo-950/70 to-slate-900 border border-sky-700/40 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4 shadow-lg">
              <div className="flex items-center gap-3">
                <span className="text-2xl">{summary.recommendation.icon}</span>
                <div>
                  <h3 className="text-sm font-black text-white">{summary.recommendation.title}</h3>
                  <p className="text-xs text-slate-300">{summary.recommendation.detail}</p>
                </div>
              </div>
              {summary.recommendation.actionKey !== 'none' && summary.recommendation.actionKey !== 'revisiones' && (
                <button
                  onClick={() => runHubAction(summary.recommendation.actionKey)}
                  disabled={actionBusy !== null}
                  className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-black text-xs cursor-pointer"
                >
                  Ejecutar Sugerencia
                </button>
              )}
            </div>

            {/* 4 KPI Cards en Tiempo Real */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4">
                <span className="text-[11px] uppercase font-bold text-slate-400">Sin Asignar (Pool)</span>
                <div className="text-2xl font-black text-sky-400 mt-1">{summary.totals.sin_asignar}</div>
              </div>
              <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4">
                <span className="text-[11px] uppercase font-bold text-slate-400">En Bandejas (Activos)</span>
                <div className="text-2xl font-black text-amber-400 mt-1">{summary.totals.en_bandejas}</div>
              </div>
              <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4">
                <span className="text-[11px] uppercase font-bold text-slate-400">Listos p/ Corte • Consolidados</span>
                <div className="text-2xl font-black text-emerald-400 mt-1">
                  {summary.totals.listos_corte} / {summary.totals.consolidados}
                </div>
              </div>
              <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4">
                <span className="text-[11px] uppercase font-bold text-slate-400">Equipo Activo • Avance</span>
                <div className="text-2xl font-black text-white mt-1">
                  {summary.totals.activos_hoy} ops ({summary.totals.pctGlobal}%)
                </div>
              </div>
            </div>

            {/* Botonera Acciones de Jornada */}
            <div className="flex flex-wrap items-center gap-3 bg-slate-900/60 border border-slate-800 rounded-2xl p-4">
              <button
                onClick={() => runHubAction('distribuir')}
                disabled={actionBusy === 'distribuir'}
                className="px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs flex items-center gap-2 cursor-pointer"
              >
                <Zap className="w-4 h-4" />
                {actionBusy === 'distribuir' ? 'Distribuyendo...' : 'Distribuir / Recargar Bandejas'}
              </button>
              <button
                onClick={() => runHubAction('corte')}
                disabled={actionBusy === 'corte'}
                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-2 cursor-pointer"
              >
                <Scissors className="w-4 h-4" />
                {actionBusy === 'corte' ? 'Consolidando...' : `Ejecutar Corte y Consolidar (${summary.totals.listos_corte})`}
              </button>
              <button
                onClick={() => handleExportCsv(true)}
                className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs flex items-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" /> Exportar Consolidado CSV
              </button>
              <button
                onClick={() => handleExportCsv(false)}
                className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-xs flex items-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" /> Base Completa CSV
              </button>
            </div>

            {/* Equipo Hub & Spoke + Cuotas + Retiro de Pendientes */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-white flex items-center gap-2">
                    <Users className="w-4 h-4 text-amber-400" />
                    Equipo & Cuotas de Carga ({summary.equipo.length})
                  </h3>
                </div>

                {/* Alta rápida */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 bg-slate-950 p-3 rounded-xl border border-slate-800">
                  <input
                    placeholder="usuario"
                    value={newAnalyst.usuario}
                    onChange={(e) => setNewAnalyst({ ...newAnalyst, usuario: e.target.value })}
                    className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs"
                  />
                  <input
                    placeholder="Nombre"
                    value={newAnalyst.nombre}
                    onChange={(e) => setNewAnalyst({ ...newAnalyst, nombre: e.target.value })}
                    className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs"
                  />
                  <input
                    placeholder="correo@impress.com"
                    value={newAnalyst.email}
                    onChange={(e) => setNewAnalyst({ ...newAnalyst, email: e.target.value })}
                    className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs"
                  />
                  <input
                    placeholder="Célula"
                    value={newAnalyst.celula}
                    onChange={(e) => setNewAnalyst({ ...newAnalyst, celula: e.target.value })}
                    className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs"
                  />
                  <button
                    onClick={async () => {
                      await runHubAction('guardar_analista', newAnalyst);
                      setNewAnalyst({ usuario: '', nombre: '', email: '', celula: 'CELULA_1', lote_inicial: 30, lote_recarga: 15 });
                    }}
                    className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-lg text-xs px-3 py-1.5 cursor-pointer"
                  >
                    + Guardar Analista
                  </button>
                </div>

                <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                  {summary.equipo.map((m) => (
                    <div
                      key={m.id}
                      className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
                        m.activo_hoy ? 'bg-slate-950/90 border-emerald-800/50' : 'bg-slate-950/40 border-slate-800 opacity-75'
                      }`}
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={m.activo_hoy}
                            onChange={(e) => runHubAction('toggle_equipo', { id: m.id, activo_hoy: e.target.checked })}
                          />
                          <strong className="text-xs text-white">{m.nombre}</strong>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 font-mono">
                            {m.celula}
                          </span>
                        </div>
                        <span className="text-[11px] text-slate-400 block pl-6">
                          {m.email || m.usuario} • Inicial: {m.lote_inicial} / Recarga: {m.lote_recarga}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 text-[11px]">
                        <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 font-bold">
                          Pend: {m.pendientes}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 font-bold">
                          Hechos: {m.verificados}
                        </span>
                        {m.pendientes > 0 && (
                          <button
                            onClick={() =>
                              runHubAction('retirar_pendientes', {
                                analista: m.usuario,
                                email: m.email,
                                desactivar_hoy: false,
                              })
                            }
                            className="px-2 py-1 rounded-lg bg-rose-950/60 hover:bg-rose-900/60 border border-rose-800/60 text-rose-300 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                            title="Devolver pendientes al pool"
                          >
                            <Undo2 className="w-3 h-3" /> Retirar
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* COLA DE REVISIONES QA DE COORDINADOR */}
              <div className="lg:col-span-5 bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-4">
                <h3 className="text-sm font-black text-white flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  Revisiones QA de Coordinador ({revisiones.length})
                </h3>
                <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1">
                  {revisiones.length === 0 ? (
                    <p className="text-xs text-slate-400 py-8 text-center">
                      No hay registros consolidados pendientes por revisión QA. Ejecuta un corte cuando haya casos listos.
                    </p>
                  ) : (
                    revisiones.map((rev) => (
                      <div key={rev.id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2 text-xs">
                        <div className="flex items-center justify-between">
                          <strong className="text-amber-300 font-mono">{rev.correlativo || `#${rev.id}`}</strong>
                          <span className="text-[10px] text-slate-400">Por: {rev.clasificado_por}</span>
                        </div>
                        <p className="text-slate-200 font-semibold">
                          {rev.nuevo_status} • {rev.nueva_rama_area} → {rev.categoria || '—'} → {rev.subcategoria || '—'}
                        </p>
                        {rev.observaciones && <p className="text-[11px] text-slate-400">{rev.observaciones}</p>}
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          <button
                            onClick={() => runHubAction('procesar_revision', { registro_id: rev.id, decision: 'Aprobado' })}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] cursor-pointer"
                          >
                            ✓ Aprobar
                          </button>
                          <button
                            onClick={() => runHubAction('procesar_revision', { registro_id: rev.id, decision: 'Devolver al Mismo' })}
                            className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-slate-950 font-bold text-[11px] cursor-pointer"
                          >
                            ↩ Devolver
                          </button>
                          <button
                            onClick={() => runHubAction('procesar_revision', { registro_id: rev.id, decision: 'Rectificar' })}
                            className="px-2.5 py-1 rounded-lg bg-rose-700 hover:bg-rose-600 text-white font-bold text-[11px] cursor-pointer"
                          >
                            ⇄ Rectificar Cruzado
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ════════════════════ TAB 3: INTELIGENCIA & DESEMPEÑO ════════════════════ */}
        {activeTab === 'desempeno' && canCoordinate && (
          <div className="space-y-5">
            <div className="flex items-center justify-between bg-slate-900/80 border border-slate-800 rounded-2xl p-4">
              <div>
                <h3 className="text-sm font-black text-white">Inteligencia Operativa & Ranking de Calidad</h3>
                <p className="text-xs text-slate-400">
                  Métricas de productividad, devoluciones y precisión QA calculadas desde eventos reales
                </p>
              </div>
              <select
                value={diasDesempeno}
                onChange={(e) => {
                  const d = Number(e.target.value);
                  setDiasDesempeno(d);
                  fetchDesempeno(d);
                }}
                className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-white"
              >
                <option value={1}>Hoy (24h)</option>
                <option value={7}>Últimos 7 días</option>
                <option value={30}>Últimos 30 días</option>
                <option value={90}>Últimos 90 días</option>
              </select>
            </div>

            <div className="bg-slate-900/80 border border-slate-800 rounded-2xl overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-950 text-slate-400 uppercase text-[10px]">
                  <tr>
                    <th className="p-3">Analista</th>
                    <th className="p-3">Célula</th>
                    <th className="p-3">Asignados</th>
                    <th className="p-3">Analizados</th>
                    <th className="p-3">Cortes</th>
                    <th className="p-3">Aprobados QA</th>
                    <th className="p-3">Devueltos / Rectif.</th>
                    <th className="p-3">Calidad QA %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {(desempeno?.analistas || []).map((a) => (
                    <tr key={a.analista} className="hover:bg-slate-800/40">
                      <td className="p-3 font-bold text-white">{a.analista}</td>
                      <td className="p-3 text-slate-400">{a.celula}</td>
                      <td className="p-3">{a.asignados}</td>
                      <td className="p-3 text-emerald-400 font-bold">{a.analizados}</td>
                      <td className="p-3">{a.cortes}</td>
                      <td className="p-3 text-sky-400">{a.aprobados}</td>
                      <td className="p-3 text-amber-300">{a.devueltos} / {a.rectificados}</td>
                      <td className="p-3 font-black">{a.calidadPct}%</td>
                    </tr>
                  ))}
                  {(!desempeno || desempeno.analistas.length === 0) && (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-slate-400">
                        Sin eventos registrados en este rango aún.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ════════════════════ TAB 4: CATÁLOGO CASCADA & IMPORTACIÓN ════════════════════ */}
        {activeTab === 'catalogo' && canCoordinate && editableSchema && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-black text-white">Matriz de Reglas en Cascada (Padre → Hijo → Nieto)</h3>
                <div className="flex gap-2">
                  <button
                    onClick={() =>
                      setEditableSchema({
                        ...editableSchema,
                        matriz: [...editableSchema.matriz, ['', '', '', '']],
                      })
                    }
                    className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold cursor-pointer"
                  >
                    + Fila
                  </button>
                  <button
                    onClick={() => runHubAction('guardar_config', { schema: editableSchema })}
                    className="px-4 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black cursor-pointer"
                  >
                    💾 Guardar Catálogo
                  </button>
                </div>
              </div>

              <div className="max-h-96 overflow-y-auto border border-slate-800 rounded-xl">
                <table className="w-full text-xs">
                  <thead className="bg-slate-950 text-slate-400 text-[10px] sticky top-0">
                    <tr>
                      <th className="p-2">{editableSchema.niveles[0] || 'Nivel 1'}</th>
                      <th className="p-2">{editableSchema.niveles[1] || 'Nivel 2'}</th>
                      <th className="p-2">{editableSchema.niveles[2] || 'Nivel 3'}</th>
                      <th className="p-2">Nota Guía</th>
                      <th className="p-2"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {editableSchema.matriz.map((row, idx) => (
                      <tr key={idx}>
                        {[0, 1, 2, 3].map((col) => (
                          <td key={col} className="p-1">
                            <input
                              value={row[col] || ''}
                              onChange={(e) => {
                                const next = editableSchema.matriz.map((r, rIdx) =>
                                  rIdx === idx ? r.map((v, cIdx) => (cIdx === col ? e.target.value : v)) : r
                                );
                                setEditableSchema({ ...editableSchema, matriz: next });
                              }}
                              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-[11px]"
                            />
                          </td>
                        ))}
                        <td className="p-1 text-center">
                          <button
                            onClick={() =>
                              setEditableSchema({
                                ...editableSchema,
                                matriz: editableSchema.matriz.filter((_, i) => i !== idx),
                              })
                            }
                            className="text-rose-400 hover:text-rose-300 p-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 space-y-2">
                <label className="text-[11px] font-bold text-slate-300 block">
                  Pegado Masivo desde Sheets / Excel (separado por TAB: Nivel1 [TAB] Nivel2 [TAB] Nivel3 [TAB] Nota)
                </label>
                <textarea
                  rows={3}
                  value={tsvCascadeText}
                  onChange={(e) => setTsvCascadeText(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-[11px] font-mono"
                />
                <button
                  onClick={handleApplyTsvCascade}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold cursor-pointer"
                >
                  Agregar Pegado a Matriz
                </button>
              </div>
            </div>

            <div className="lg:col-span-5 bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-4">
              <h3 className="text-sm font-black text-white flex items-center gap-2">
                <Upload className="w-4 h-4 text-sky-400" />
                Importar Nuevo Lote (Excel / Google Sheets TSV)
              </h3>
              <p className="text-xs text-slate-400">
                Copia una tabla desde Excel o Google Sheets (con encabezados como correlativo, estado, municipio, parroquia, obpp, responsable, cedula, telefono, rama, categoria, descripcion) y pégala abajo.
              </p>
              <input
                type="text"
                value={importBatchName}
                onChange={(e) => setImportBatchName(e.target.value)}
                placeholder="Nombre del Lote (ej. Incidencias Dic 2026)"
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
              />
              <textarea
                rows={10}
                value={importTsvText}
                onChange={(e) => setImportTsvText(e.target.value)}
                placeholder="Pega aquí las filas separadas por tabulador (incluyendo encabezados en la fila 1)..."
                className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-[11px] font-mono text-slate-200"
              />
              <button
                onClick={handleImportLoteTsv}
                disabled={actionBusy === 'importar_lote'}
                className="w-full py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-black text-xs cursor-pointer"
              >
                {actionBusy === 'importar_lote' ? 'Importando lote...' : 'Importar Nuevo Lote en Base Maestra'}
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
