'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  CalendarRange,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Crosshair,
  Download,
  FileWarning,
  MapPin,
  Moon,
  RefreshCw,
  Save,
  Search,
  Settings2,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { downloadXlsxWorkbook } from '@/lib/excelExport';
import { ModalPortal } from '@/components/ModalPortal';
import { UnifiedReportsExportPanel } from '@/components/UnifiedReportsExportPanel';

interface SedeHorario {
  codigo: string;
  nombre: string;
  tipo: 'sede' | 'area';
  hora_entrada: string;
  hora_salida: string;
  tolerancia_min: number;
  gps_latitud: number | null;
  gps_longitud: number | null;
  gps_radio_metros: number | null;
  color: string;
}

interface JustificationItem {
  id: number;
  timestamp: string;
  fechaVet: string;
  userId: string;
  nombre: string;
  institucion: string;
  turno: string;
  tipo: string;
  estado: string;
  notas: string;
  justificacion_estado: string;
  justificacion_revisada_por: string;
  justificacion_revisada_at: string;
  justificacion_observacion: string;
}

interface StaffItem {
  userId: string;
  usuario: string;
  nombre: string;
  rol: string;
  subRol: string;
  turnoBase: string;
  institucionBase: string;
  assignment: {
    sede_codigo: string;
    area_nombre: string;
    hora_entrada: string;
    hora_salida: string;
    modo_asignacion: 'manual' | 'automatica';
    notas: string;
  } | null;
  prevWeek: {
    sede_codigo: string;
    hora_entrada: string;
    hora_salida: string;
    area_nombre: string;
  } | null;
  ackStatus?: 'confirmado' | 'pendiente' | 'no_enviado';
  ackAt?: string;
}

interface DraftRow {
  userId: string;
  nombre: string;
  rol: string;
  subRol: string;
  sede_codigo: string;
  area_nombre: string;
  hora_entrada: string;
  hora_salida: string;
  modo_asignacion: 'manual' | 'automatica';
  notas: string;
  prevSede: string;
  ackStatus: 'confirmado' | 'pendiente' | 'no_enviado';
  ackAt: string;
}

function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map((n) => parseInt(n, 10));
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function formatShortDate(ymd: string): string {
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
}

export function AsysWeeklyScheduleButton() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'distribucion' | 'horarios' | 'justificantes' | 'descargas'>('distribucion');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [weekMonday, setWeekMonday] = useState('');
  const [weekFriday, setWeekFriday] = useState('');
  const [isCurrentWeek, setIsCurrentWeek] = useState(true);
  const [syncToActiveWeek, setSyncToActiveWeek] = useState(true);
  const [notifyUsers, setNotifyUsers] = useState(true);

  const [sedes, setSedes] = useState<SedeHorario[]>([]);
  const [areas, setAreas] = useState<Array<{ id_area: string; nombre_area: string }>>([]);
  const [drafts, setDrafts] = useState<DraftRow[]>([]);
  const [justifications, setJustifications] = useState<JustificationItem[]>([]);
  const [pendingJustCount, setPendingJustCount] = useState(0);

  const [search, setSearch] = useState('');
  const [filterSede, setFilterSede] = useState('TODAS');
  const [autoEsequiboPct, setAutoEsequiboPct] = useState(50);

  // Justificantes & cierre nocturno
  const [justFilter, setJustFilter] = useState<'PENDIENTES' | 'TODAS' | 'JUSTIFICADA' | 'NO_JUSTIFICADA' | 'SIN_SALIDA'>('PENDIENTES');
  const [justObsById, setJustObsById] = useState<Record<number, string>>({});
  const [issueWarnById, setIssueWarnById] = useState<Record<number, boolean>>({});
  const [regExitTimeById, setRegExitTimeById] = useState<Record<number, string>>({});
  const [reviewingId, setReviewingId] = useState<number | null>(null);
  const [runningNightClose, setRunningNightClose] = useState(false);

  // Formulario de nuevo horario de área
  const [newAreaName, setNewAreaName] = useState('');
  const [newAreaIn, setNewAreaIn] = useState('08:30');
  const [newAreaOut, setNewAreaOut] = useState('17:00');
  const [newAreaTol, setNewAreaTol] = useState(0);
  const [newAreaLat, setNewAreaLat] = useState('10.507816');
  const [newAreaLng, setNewAreaLng] = useState('-66.9135998');
  const [newAreaRadio, setNewAreaRadio] = useState('2000');
  const [savingSede, setSavingSede] = useState<string | null>(null);
  const [locatingTarget, setLocatingTarget] = useState<string | null>(null);

  const sedesMap = useMemo(() => {
    const m = new Map<string, SedeHorario>();
    sedes.forEach((s) => m.set(s.codigo, s));
    return m;
  }, [sedes]);

  const fetchWeek = async (targetWeek?: string) => {
    setLoading(true);
    setFeedback(null);
    try {
      const qs = targetWeek ? `?week=${encodeURIComponent(targetWeek)}` : '';
      const res = await fetch(`/api/asys/weekly-schedule${qs}`);
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'No se pudo cargar la planificación semanal.');
      }

      setWeekMonday(data.weekMonday);
      setWeekFriday(data.weekFriday);
      setIsCurrentWeek(Boolean(data.isCurrentWeek));
      setSyncToActiveWeek(Boolean(data.isCurrentWeek));
      setSedes(data.sedes || []);
      setAreas(data.areas || []);
      setJustifications(data.justifications || []);
      setPendingJustCount(Number(data.pendingJustificationsCount) || 0);

      const rows: DraftRow[] = (data.staff || []).map((st: StaffItem) => ({
        userId: st.userId,
        nombre: st.nombre,
        rol: st.rol,
        subRol: st.subRol,
        sede_codigo: st.assignment?.sede_codigo || '',
        area_nombre: st.assignment?.area_nombre || '',
        hora_entrada: st.assignment?.hora_entrada || '',
        hora_salida: st.assignment?.hora_salida || '',
        modo_asignacion: st.assignment?.modo_asignacion || 'manual',
        notas: st.assignment?.notas || '',
        prevSede: st.prevWeek?.sede_codigo || '',
        ackStatus: st.ackStatus || 'no_enviado',
        ackAt: st.ackAt || '',
      }));
      setDrafts(rows);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Error cargando planificación.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      fetchWeek(weekMonday || undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const getSedeTimes = (code: string): { entrada: string; salida: string } => {
    const s = sedesMap.get(code);
    if (s) return { entrada: s.hora_entrada, salida: s.hora_salida };
    if (code === 'VICEPRESIDENCIA') return { entrada: '08:00', salida: '18:00' };
    return { entrada: '09:00', salida: '16:00' };
  };

  const assignSingle = (userId: string, sedeCode: string) => {
    const { entrada, salida } = getSedeTimes(sedeCode);
    const sedeObj = sedesMap.get(sedeCode);
    setDrafts((prev) =>
      prev.map((r) =>
        r.userId === userId
          ? {
              ...r,
              sede_codigo: sedeCode,
              area_nombre: sedeObj?.tipo === 'area' ? sedeObj.nombre : r.area_nombre,
              hora_entrada: entrada,
              hora_salida: salida,
              modo_asignacion: 'manual',
            }
          : r
      )
    );
  };

  const updateRowTime = (userId: string, field: 'hora_entrada' | 'hora_salida', value: string) => {
    setDrafts((prev) =>
      prev.map((r) =>
        r.userId === userId ? { ...r, [field]: value, modo_asignacion: 'manual' } : r
      )
    );
  };

  // Distribución automática equilibrada por porcentaje (Esequibo vs Vicepresidencia)
  const runAutoBalanced = () => {
    const eseq = getSedeTimes('ESEQUIBO');
    const vp = getSedeTimes('VICEPRESIDENCIA');
    const total = drafts.length;
    const targetEseq = Math.round((total * autoEsequiboPct) / 100);

    // Orden estable por nombre intercalando para equilibrio limpio
    const indices = drafts.map((_, idx) => idx);
    const eseqSet = new Set<number>();
    if (targetEseq >= total) {
      indices.forEach((i) => eseqSet.add(i));
    } else if (targetEseq > 0) {
      const step = total / targetEseq;
      for (let k = 0; k < targetEseq; k++) {
        eseqSet.add(Math.min(total - 1, Math.floor(k * step)));
      }
      // Ajustar si hubo redondeos
      for (let i = 0; eseqSet.size < targetEseq && i < total; i++) {
        eseqSet.add(i);
      }
    }

    setDrafts((prev) =>
      prev.map((r, idx) => {
        const isEseq = eseqSet.has(idx);
        return {
          ...r,
          sede_codigo: isEseq ? 'ESEQUIBO' : 'VICEPRESIDENCIA',
          hora_entrada: isEseq ? eseq.entrada : vp.entrada,
          hora_salida: isEseq ? eseq.salida : vp.salida,
          modo_asignacion: 'automatica',
        };
      })
    );
    setFeedback({
      type: 'success',
      text: `Borrador automático generado (${autoEsequiboPct}% Esequibo / ${100 - autoEsequiboPct}% Vicepresidencia). Puedes ajustar manualmente a cualquier persona antes de guardar.`,
    });
  };

  // Rotación inteligente respecto a la semana anterior
  const runAutoRotateFromPrev = () => {
    const eseq = getSedeTimes('ESEQUIBO');
    const vp = getSedeTimes('VICEPRESIDENCIA');
    let nextNewToggle = true;

    setDrafts((prev) =>
      prev.map((r) => {
        let target: 'ESEQUIBO' | 'VICEPRESIDENCIA';
        if (r.prevSede === 'ESEQUIBO') target = 'VICEPRESIDENCIA';
        else if (r.prevSede === 'VICEPRESIDENCIA') target = 'ESEQUIBO';
        else {
          target = nextNewToggle ? 'ESEQUIBO' : 'VICEPRESIDENCIA';
          nextNewToggle = !nextNewToggle;
        }
        return {
          ...r,
          sede_codigo: target,
          hora_entrada: target === 'ESEQUIBO' ? eseq.entrada : vp.entrada,
          hora_salida: target === 'ESEQUIBO' ? eseq.salida : vp.salida,
          modo_asignacion: 'automatica',
        };
      })
    );
    setFeedback({
      type: 'success',
      text: 'Rotación automática aplicada respecto a la semana anterior (quienes estuvieron en Vicepresidencia pasan a Esequibo y viceversa). Revisa y guarda.',
    });
  };

  const handleSaveDistribution = async () => {
    const ready = drafts.filter((d) => d.sede_codigo);
    if (ready.length === 0) {
      setFeedback({ type: 'error', text: 'Asigne al menos un colaborador antes de guardar.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/asys/weekly-schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_distribution',
          weekMonday,
          syncToActiveWeek,
          notifyUsers,
          assignments: ready,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Error guardando distribución semanal.');
      }
      setFeedback({ type: 'success', text: data.message });
      await fetchWeek(weekMonday);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Error al guardar distribución.' });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSedeHorario = async (sede: SedeHorario) => {
    setSavingSede(sede.codigo);
    setFeedback(null);
    try {
      const res = await fetch('/api/asys/weekly-schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_sede_horario',
          ...sede,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Error guardando horario.');
      setFeedback({ type: 'success', text: data.message });
      await fetchWeek(weekMonday);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Error guardando horario.' });
    } finally {
      setSavingSede(null);
    }
  };

  const handleAddAreaSchedule = async () => {
    const cleanName = newAreaName.trim();
    if (!cleanName) {
      setFeedback({ type: 'error', text: 'Seleccione o escriba el nombre del área.' });
      return;
    }
    const code = 'AREA_' + cleanName.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]+/g, '_').slice(0, 24);
    await handleSaveSedeHorario({
      codigo: code,
      nombre: cleanName,
      tipo: 'area',
      hora_entrada: newAreaIn,
      hora_salida: newAreaOut,
      tolerancia_min: Number.isFinite(Number(newAreaTol)) ? Number(newAreaTol) : 0,
      gps_latitud: Number.isFinite(Number(newAreaLat)) ? Number(newAreaLat) : 10.507816,
      gps_longitud: Number.isFinite(Number(newAreaLng)) ? Number(newAreaLng) : -66.9135998,
      gps_radio_metros: Number.isFinite(Number(newAreaRadio)) ? Number(newAreaRadio) : 2000,
      color: '#10b981',
    });
    setNewAreaName('');
  };

  const captureCurrentGps = (target: 'NEW' | number) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setFeedback({ type: 'error', text: 'Tu navegador no soporta geolocalización GPS.' });
      return;
    }
    setLocatingTarget(String(target));
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(7));
        const lng = Number(pos.coords.longitude.toFixed(7));
        if (target === 'NEW') {
          setNewAreaLat(String(lat));
          setNewAreaLng(String(lng));
        } else {
          setSedes((prev) =>
            prev.map((it, i) => (i === target ? { ...it, gps_latitud: lat, gps_longitud: lng } : it))
          );
        }
        setFeedback({
          type: 'success',
          text: `Coordenadas GPS capturadas (${lat}, ${lng} · precisión ±${Math.round(pos.coords.accuracy)}m). Recuerda pulsar "Guardar".`,
        });
        setLocatingTarget(null);
      },
      (err) => {
        setFeedback({ type: 'error', text: `No se pudo obtener tu GPS actual: ${err.message}` });
        setLocatingTarget(null);
      },
      { enableHighAccuracy: true, timeout: 12000 }
    );
  };

  const handleRegularizeNoExit = async (item: JustificationItem) => {
    const exitTime = regExitTimeById[item.id] || '16:00';
    setReviewingId(item.id);
    setFeedback(null);
    try {
      const res = await fetch('/api/asys/weekly-schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'regularize_no_exit',
          attendanceId: item.id,
          exitTime,
          observacion: justObsById[item.id] ?? '',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Error regularizando salida.');
      setFeedback({ type: 'success', text: data.message });
      await fetchWeek(weekMonday || undefined);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Error al regularizar salida.' });
    } finally {
      setReviewingId(null);
    }
  };

  const handleReviewJustification = async (item: JustificationItem, decision: 'Justificada' | 'No Justificada') => {
    setReviewingId(item.id);
    setFeedback(null);
    try {
      const res = await fetch('/api/asys/weekly-schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'review_justification',
          attendanceId: item.id,
          decision,
          observacion: justObsById[item.id] ?? item.justificacion_observacion ?? '',
          issueWarning: decision === 'No Justificada' && Boolean(issueWarnById[item.id]),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Error revisando justificante.');
      setFeedback({ type: 'success', text: data.message });
      await fetchWeek(weekMonday || undefined);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Error al revisar justificante.' });
    } finally {
      setReviewingId(null);
    }
  };

  const handleRunNightClose = async () => {
    if (!confirm('¿Ejecutar ahora el Cierre Nocturno ASYS? Cerrará TODAS las sesiones abiertas de hoy y días anteriores sin marcar salida (sin inventar hora falsa) y alertará a Coordinación.')) return;
    setRunningNightClose(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/asys/cron/night-close', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lookbackDays: 14, includeToday: true }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Error ejecutando cierre nocturno.');
      setFeedback({ type: 'success', text: data.message });
      await fetchWeek(weekMonday || undefined);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Error ejecutando cierre nocturno.' });
    } finally {
      setRunningNightClose(false);
    }
  };

  const handleExportJustificationsExcel = () => {
    downloadXlsxWorkbook(`Justificantes_y_Cierres_ASYS_${weekMonday || 'hoy'}.xlsx`, [
      {
        name: 'Salidas Anticipadas y Cierres',
        columns: [
          { key: 'fecha', header: 'Fecha', width: 13 },
          { key: 'hora', header: 'Hora (24h)', width: 14 },
          { key: 'nombre', header: 'Colaborador', width: 28 },
          { key: 'institucion', header: 'Institución (Procedencia)', width: 28 },
          { key: 'tipo', header: 'Tipo Registro', width: 18 },
          { key: 'estado', header: 'Estado Marcaje', width: 28 },
          { key: 'justificacion_estado', header: 'Estado Revisión', width: 18 },
          { key: 'notas', header: 'Motivo / Justificante', width: 45 },
          { key: 'justificacion_revisada_por', header: 'Revisado Por', width: 22 },
          { key: 'justificacion_observacion', header: 'Observación Coord.', width: 32 },
        ],
        rows: justifications,
      },
    ]);
  };

  const handleDeleteAreaSchedule = async (codigo: string) => {
    if (!confirm(`¿Desactivar el horario personalizado "${codigo}"?`)) return;
    try {
      const res = await fetch('/api/asys/weekly-schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete_sede_horario', codigo }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error);
      setFeedback({ type: 'success', text: data.message });
      await fetchWeek(weekMonday);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'No se pudo eliminar.' });
    }
  };

  const handleExportExcel = () => {
    downloadXlsxWorkbook(`Distribucion_Semanal_ASYS_${weekMonday}.xlsx`, [
      {
        name: 'Planificación Semanal',
        columns: [
          { key: 'semana', header: 'Semana', width: 24 },
          { key: 'nombre', header: 'Colaborador', width: 28 },
          { key: 'subRol', header: 'Cargo / Sub-Rol', width: 22 },
          { key: 'sede', header: 'Sede / Área Asignada', width: 26 },
          { key: 'entrada', header: 'Hora Entrada', width: 14 },
          { key: 'salida', header: 'Hora Salida', width: 14 },
          { key: 'modo', header: 'Asignación', width: 14 },
          { key: 'prevSede', header: 'Semana Anterior', width: 20 },
        ],
        rows: drafts.map((d) => ({
          semana: `${formatShortDate(weekMonday)} al ${formatShortDate(weekFriday)}`,
          nombre: d.nombre,
          subRol: d.subRol,
          sede: sedesMap.get(d.sede_codigo)?.nombre || d.sede_codigo || 'Sin Asignar',
          entrada: d.hora_entrada || '—',
          salida: d.hora_salida || '—',
          modo: d.sede_codigo ? (d.modo_asignacion === 'automatica' ? 'Automática' : 'Manual') : 'Pendiente',
          prevSede: d.prevSede || '—',
        })),
      },
    ]);
  };

  const counts = useMemo(() => {
    const eseq = drafts.filter((d) => d.sede_codigo === 'ESEQUIBO').length;
    const vp = drafts.filter((d) => d.sede_codigo === 'VICEPRESIDENCIA').length;
    const other = drafts.filter((d) => d.sede_codigo && d.sede_codigo !== 'ESEQUIBO' && d.sede_codigo !== 'VICEPRESIDENCIA').length;
    const unassigned = drafts.filter((d) => !d.sede_codigo).length;
    const confirmed = drafts.filter((d) => d.ackStatus === 'confirmado').length;
    const notified = drafts.filter((d) => d.ackStatus !== 'no_enviado').length;
    return { total: drafts.length, eseq, vp, other, unassigned, confirmed, notified };
  }, [drafts]);

  const filteredDrafts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return drafts.filter((d) => {
      if (filterSede === 'SIN_ASIGNAR' && d.sede_codigo) return false;
      if (filterSede !== 'TODAS' && filterSede !== 'SIN_ASIGNAR' && d.sede_codigo !== filterSede) return false;
      if (q && !`${d.nombre} ${d.subRol} ${d.sede_codigo}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [drafts, search, filterSede]);

  const filteredJustifications = useMemo(() => {
    return justifications.filter((j) => {
      const isNoExit =
        j.tipo.toLowerCase().includes('cierre autom') || j.estado.toLowerCase().includes('sin salida');
      if (justFilter === 'SIN_SALIDA') return isNoExit;
      if (justFilter === 'PENDIENTES') return !isNoExit && j.justificacion_estado === 'Pendiente';
      if (justFilter === 'JUSTIFICADA') return !isNoExit && j.justificacion_estado === 'Justificada';
      if (justFilter === 'NO_JUSTIFICADA') return !isNoExit && j.justificacion_estado === 'No Justificada';
      return true;
    });
  }, [justifications, justFilter]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold text-sky-200 bg-sky-950/90 border border-sky-700/70 hover:bg-sky-900/80 hover:text-white transition-all shadow-sm"
        title="Gestión ASYS: Distribución Esequibo/VP, GPS por sede, Tolerancia y Justificantes"
      >
        <CalendarRange className="w-3.5 h-3.5 text-sky-400" />
        <span className="hidden md:inline">Gestión ASYS (Sedes, GPS y Justificantes)</span>
        <span className="md:hidden">Gestión ASYS</span>
      </button>

      {open && (
        <ModalPortal>
          <div
            className="fixed inset-0 z-[9999] bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200 overflow-y-auto"
            onClick={() => setOpen(false)}
          >
            <div
              className="relative w-full max-w-6xl max-h-[88vh] bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl flex flex-col overflow-hidden text-slate-100 my-auto"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between gap-3 bg-slate-950/70 shrink-0">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                  <CalendarRange className="w-5 h-5 text-sky-400" />
                  Planificador Semanal de Sedes y Horarios (ASYS)
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Asigna automática o manualmente al personal entre <b className="text-sky-300">Esequibo (9:00 AM – 4:00 PM)</b> y <b className="text-violet-300">Vicepresidencia (8:00 AM – 6:00 PM)</b> o ajusta horarios por área.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Tabs + Selector de Semana */}
            <div className="px-6 py-3 border-b border-slate-800/80 bg-slate-900/90 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTab('distribucion')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                    tab === 'distribucion'
                      ? 'bg-sky-600 text-white shadow'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  Distribución Semanal
                </button>
                <button
                  type="button"
                  onClick={() => setTab('horarios')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                    tab === 'horarios'
                      ? 'bg-emerald-600 text-white shadow'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  <MapPin className="w-3.5 h-3.5" />
                  Horarios, Tolerancia y GPS
                </button>
                <button
                  type="button"
                  onClick={() => setTab('justificantes')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                    tab === 'justificantes'
                      ? 'bg-amber-600 text-white shadow'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  <FileWarning className="w-3.5 h-3.5" />
                  Justificantes & Cierres
                  {pendingJustCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[10px] font-black">
                      {pendingJustCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setTab('descargas')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                    tab === 'descargas'
                      ? 'bg-teal-600 text-white shadow'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  <Download className="w-3.5 h-3.5" />
                  Reportes & Descargas
                </button>
              </div>

              {tab === 'distribucion' && (
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => weekMonday && fetchWeek(addDaysYmd(weekMonday, -7))}
                    className="p-1.5 rounded-lg bg-slate-800 border border-slate-700 hover:bg-slate-700 text-slate-200"
                    title="Semana anterior"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <div className="flex items-center gap-2 px-3 py-1 rounded-lg bg-slate-950 border border-slate-700 text-xs">
                    <span className="text-slate-400">Semana:</span>
                    <input
                      type="date"
                      value={weekMonday}
                      onChange={(e) => e.target.value && fetchWeek(e.target.value)}
                      className="bg-transparent text-white font-semibold outline-none text-xs"
                    />
                    {weekFriday && (
                      <span className="text-slate-400 hidden sm:inline">
                        al <b className="text-slate-200">{formatShortDate(weekFriday)}</b>
                      </span>
                    )}
                    {isCurrentWeek && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                        ACTIVA
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => weekMonday && fetchWeek(addDaysYmd(weekMonday, 7))}
                    className="p-1.5 rounded-lg bg-slate-800 border border-slate-700 hover:bg-slate-700 text-slate-200"
                    title="Semana siguiente"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleExportExcel}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700/80 hover:bg-emerald-600 text-white text-xs font-semibold"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Excel
                  </button>
                </div>
              )}
            </div>

            {/* Feedback Banner */}
            {feedback && (
              <div
                className={`mx-5 mt-3 px-4 py-2.5 rounded-xl text-xs font-medium border flex items-center justify-between ${
                  feedback.type === 'success'
                    ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-200'
                    : 'bg-red-950/60 border-red-700/60 text-red-200'
                }`}
              >
                <span>{feedback.text}</span>
                <button type="button" onClick={() => setFeedback(null)} className="ml-3 opacity-70 hover:opacity-100">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Body */}
            <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
              {loading ? (
                <div className="py-16 text-center text-slate-400 text-sm flex items-center justify-center gap-2">
                  <RefreshCw className="w-4 h-4 animate-spin text-sky-400" />
                  Cargando personal y horarios de la semana...
                </div>
              ) : tab === 'distribucion' ? (
                <>
                  {/* KPI Resumen */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800">
                      <div className="text-[11px] text-slate-400">Personal Activo</div>
                      <div className="text-xl font-extrabold text-white">{counts.total}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-sky-950/40 border border-sky-800/50">
                      <div className="text-[11px] text-sky-300">Sede Esequibo (9am–4pm)</div>
                      <div className="text-xl font-extrabold text-sky-300">{counts.eseq}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-violet-950/40 border border-violet-800/50">
                      <div className="text-[11px] text-violet-300">Vicepresidencia (8am–6pm)</div>
                      <div className="text-xl font-extrabold text-violet-300">{counts.vp}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-amber-950/30 border border-amber-800/40">
                      <div className="text-[11px] text-amber-300">Confirmados / Notificados</div>
                      <div className="text-xl font-extrabold text-emerald-300">
                        {counts.confirmed} <span className="text-slate-400 text-sm">/ {counts.notified}</span>
                      </div>
                    </div>
                  </div>

                  {/* Controles de Distribución Automática */}
                  <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 flex-wrap">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                        <SlidersHorizontal className="w-4 h-4 text-sky-400" />
                        Proporción Auto:
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={autoEsequiboPct}
                        onChange={(e) => setAutoEsequiboPct(Number(e.target.value))}
                        className="w-28 accent-sky-500"
                      />
                      <span className="text-xs font-mono text-sky-300 font-bold">
                        {autoEsequiboPct}% Esequibo · {100 - autoEsequiboPct}% VP
                      </span>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={runAutoBalanced}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600/90 hover:bg-sky-500 text-white text-xs font-semibold transition-colors"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        Distribución Automática
                      </button>
                      <button
                        type="button"
                        onClick={runAutoRotateFromPrev}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-600/90 hover:bg-violet-500 text-white text-xs font-semibold transition-colors"
                        title="Quienes estuvieron en Esequibo la semana pasada pasan a VP y viceversa"
                      >
                        <Shuffle className="w-3.5 h-3.5" />
                        Rotar vs. Semana Anterior
                      </button>
                    </div>
                  </div>

                  {/* Buscador y filtro */}
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="relative flex-1 min-w-[200px]">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Buscar operador o analista..."
                        className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white outline-none focus:border-sky-500"
                      />
                    </div>
                    <select
                      value={filterSede}
                      onChange={(e) => setFilterSede(e.target.value)}
                      className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white outline-none"
                    >
                      <option value="TODAS">Todas las sedes ({counts.total})</option>
                      <option value="ESEQUIBO">Solo Esequibo ({counts.eseq})</option>
                      <option value="VICEPRESIDENCIA">Solo Vicepresidencia ({counts.vp})</option>
                      <option value="SIN_ASIGNAR">Sin asignar ({counts.unassigned})</option>
                      {sedes
                        .filter((s) => s.tipo === 'area')
                        .map((s) => (
                          <option key={s.codigo} value={s.codigo}>
                            Área: {s.nombre}
                          </option>
                        ))}
                    </select>
                  </div>

                  {/* Tabla de asignación manual + revisión */}
                  <div className="border border-slate-800 rounded-xl overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-950/90 text-slate-400 uppercase text-[10px]">
                          <tr>
                            <th className="px-3 py-2.5">Colaborador</th>
                            <th className="px-3 py-2.5">Sem. Anterior</th>
                            <th className="px-3 py-2.5">Asignación Rápida (Sede / Área)</th>
                            <th className="px-3 py-2.5">Entrada</th>
                            <th className="px-3 py-2.5">Salida</th>
                            <th className="px-3 py-2.5">Origen</th>
                            <th className="px-3 py-2.5">Lectura</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/80">
                          {filteredDrafts.map((row) => (
                            <tr key={row.userId} className="hover:bg-slate-800/40 transition-colors">
                              <td className="px-3 py-2">
                                <div className="font-semibold text-white">{row.nombre}</div>
                                <div className="text-[10px] text-slate-400">{row.subRol}</div>
                              </td>
                              <td className="px-3 py-2">
                                {row.prevSede ? (
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                      row.prevSede === 'ESEQUIBO'
                                        ? 'bg-sky-950 text-sky-300 border border-sky-800'
                                        : row.prevSede === 'VICEPRESIDENCIA'
                                          ? 'bg-violet-950 text-violet-300 border border-violet-800'
                                          : 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                                    }`}
                                  >
                                    {row.prevSede}
                                  </span>
                                ) : (
                                  <span className="text-slate-600 text-[10px]">—</span>
                                )}
                              </td>
                              <td className="px-3 py-2">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <button
                                    type="button"
                                    onClick={() => assignSingle(row.userId, 'ESEQUIBO')}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all ${
                                      row.sede_codigo === 'ESEQUIBO'
                                        ? 'bg-sky-600 border-sky-400 text-white shadow'
                                        : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-sky-600'
                                    }`}
                                  >
                                    Esequibo
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => assignSingle(row.userId, 'VICEPRESIDENCIA')}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all ${
                                      row.sede_codigo === 'VICEPRESIDENCIA'
                                        ? 'bg-violet-600 border-violet-400 text-white shadow'
                                        : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-violet-600'
                                    }`}
                                  >
                                    Vicepresidencia
                                  </button>
                                  {sedes.some((s) => s.tipo === 'area') && (
                                    <select
                                      value={
                                        row.sede_codigo &&
                                        row.sede_codigo !== 'ESEQUIBO' &&
                                        row.sede_codigo !== 'VICEPRESIDENCIA'
                                          ? row.sede_codigo
                                          : ''
                                      }
                                      onChange={(e) => e.target.value && assignSingle(row.userId, e.target.value)}
                                      className="px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-[11px] text-emerald-300 outline-none"
                                    >
                                      <option value="">Por área...</option>
                                      {sedes
                                        .filter((s) => s.tipo === 'area')
                                        .map((s) => (
                                          <option key={s.codigo} value={s.codigo}>
                                            {s.nombre} ({s.hora_entrada}-{s.hora_salida})
                                          </option>
                                        ))}
                                    </select>
                                  )}
                                </div>
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  type="time"
                                  value={row.hora_entrada}
                                  disabled={!row.sede_codigo}
                                  onChange={(e) => updateRowTime(row.userId, 'hora_entrada', e.target.value)}
                                  className="px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white disabled:opacity-40"
                                />
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  type="time"
                                  value={row.hora_salida}
                                  disabled={!row.sede_codigo}
                                  onChange={(e) => updateRowTime(row.userId, 'hora_salida', e.target.value)}
                                  className="px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white disabled:opacity-40"
                                />
                              </td>
                              <td className="px-3 py-2">
                                {row.sede_codigo ? (
                                  <span
                                    className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                                      row.modo_asignacion === 'automatica'
                                        ? 'bg-sky-500/20 text-sky-300'
                                        : 'bg-amber-500/20 text-amber-300'
                                    }`}
                                  >
                                    {row.modo_asignacion === 'automatica' ? 'Auto' : 'Manual'}
                                  </span>
                                ) : (
                                  <span className="text-slate-500 text-[10px]">Pendiente</span>
                                )}
                              </td>
                              <td className="px-3 py-2">
                                {row.ackStatus === 'confirmado' ? (
                                  <span
                                    title={row.ackAt ? `Confirmado el ${row.ackAt}` : 'Confirmado'}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-950/80 text-emerald-300 border border-emerald-700/70"
                                  >
                                    ✓ Visto
                                  </span>
                                ) : row.ackStatus === 'pendiente' ? (
                                  <span
                                    title={row.ackAt ? `Enviado el ${row.ackAt} · Sin confirmar` : 'Sin confirmar aún'}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-950/80 text-amber-300 border border-amber-700/70"
                                  >
                                    ⏳ Pend.
                                  </span>
                                ) : (
                                  <span className="text-slate-600 text-[10px]">—</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              ) : tab === 'horarios' ? (
                /* TAB 2: AJUSTE DE HORARIOS, TOLERANCIA Y PUNTO GPS POR SEDE Y ÁREA */
                <div className="space-y-4">
                  <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-3">
                    <h3 className="text-sm font-bold text-white flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-sky-400" />
                      Horarios, Tolerancia de Retardo y Geocerca GPS por Sede / Área
                    </h3>
                    <p className="text-xs text-slate-400">
                      Configura la hora oficial de entrada/salida, la tolerancia de retardo (actualmente <b className="text-rose-300">0 min</b> = puntualidad estricta) y el <b>punto GPS + radio</b> para cada ubicación. ASYS validará automáticamente contra la sede asignada al colaborador.
                    </p>
                    <div className="space-y-3">
                      {sedes.map((s, idx) => (
                        <div
                          key={s.codigo}
                          className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 space-y-2.5"
                        >
                          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
                            <div className="md:col-span-4">
                              <div className="text-[10px] font-mono text-slate-400">
                                {s.tipo === 'sede' ? 'SEDE OFICIAL' : 'ÁREA PERSONALIZADA'} · {s.codigo}
                              </div>
                              <input
                                type="text"
                                value={s.nombre}
                                onChange={(e) =>
                                  setSedes((prev) =>
                                    prev.map((it, i) => (i === idx ? { ...it, nombre: e.target.value } : it))
                                  )
                                }
                                className="w-full mt-1 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                              />
                            </div>
                            <div className="md:col-span-2">
                              <label className="text-[10px] text-slate-400 block">Entrada</label>
                              <input
                                type="time"
                                value={s.hora_entrada}
                                onChange={(e) =>
                                  setSedes((prev) =>
                                    prev.map((it, i) => (i === idx ? { ...it, hora_entrada: e.target.value } : it))
                                  )
                                }
                                className="w-full mt-1 px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                              />
                            </div>
                            <div className="md:col-span-2">
                              <label className="text-[10px] text-slate-400 block">Salida</label>
                              <input
                                type="time"
                                value={s.hora_salida}
                                onChange={(e) =>
                                  setSedes((prev) =>
                                    prev.map((it, i) => (i === idx ? { ...it, hora_salida: e.target.value } : it))
                                  )
                                }
                                className="w-full mt-1 px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                              />
                            </div>
                            <div className="md:col-span-2">
                              <label className="text-[10px] text-slate-400 block">Tolerancia (min)</label>
                              <input
                                type="number"
                                min={0}
                                max={180}
                                value={s.tolerancia_min ?? 0}
                                onChange={(e) =>
                                  setSedes((prev) =>
                                    prev.map((it, i) =>
                                      i === idx ? { ...it, tolerancia_min: Math.max(0, Number(e.target.value) || 0) } : it
                                    )
                                  )
                                }
                                className="w-full mt-1 px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                              />
                            </div>
                            <div className="md:col-span-2 flex items-end justify-end gap-1.5 pt-3 md:pt-4">
                              <button
                                type="button"
                                disabled={savingSede === s.codigo}
                                onClick={() => handleSaveSedeHorario(s)}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold disabled:opacity-50"
                              >
                                {savingSede === s.codigo ? '...' : 'Guardar'}
                              </button>
                              {s.tipo === 'area' && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteAreaSchedule(s.codigo)}
                                  className="p-1.5 rounded-lg bg-red-950/60 border border-red-800/60 text-red-300 hover:bg-red-900"
                                  title="Eliminar horario de área"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Fila de punto GPS por sede */}
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end pt-2 border-t border-slate-800/80">
                            <div className="sm:col-span-4">
                              <label className="text-[10px] text-sky-300/90 block">GPS Latitud</label>
                              <input
                                type="number"
                                step="0.000001"
                                value={s.gps_latitud ?? 10.507816}
                                onChange={(e) =>
                                  setSedes((prev) =>
                                    prev.map((it, i) =>
                                      i === idx ? { ...it, gps_latitud: Number(e.target.value) } : it
                                    )
                                  )
                                }
                                className="w-full mt-1 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-sky-200 font-mono"
                              />
                            </div>
                            <div className="sm:col-span-4">
                              <label className="text-[10px] text-sky-300/90 block">GPS Longitud</label>
                              <input
                                type="number"
                                step="0.000001"
                                value={s.gps_longitud ?? -66.9135998}
                                onChange={(e) =>
                                  setSedes((prev) =>
                                    prev.map((it, i) =>
                                      i === idx ? { ...it, gps_longitud: Number(e.target.value) } : it
                                    )
                                  )
                                }
                                className="w-full mt-1 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-sky-200 font-mono"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label className="text-[10px] text-sky-300/90 block">Radio (m)</label>
                              <input
                                type="number"
                                min={30}
                                max={20000}
                                value={s.gps_radio_metros ?? 2000}
                                onChange={(e) =>
                                  setSedes((prev) =>
                                    prev.map((it, i) =>
                                      i === idx ? { ...it, gps_radio_metros: Number(e.target.value) || 2000 } : it
                                    )
                                  )
                                }
                                className="w-full mt-1 px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white font-mono"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <button
                                type="button"
                                disabled={locatingTarget === String(idx)}
                                onClick={() => captureCurrentGps(idx)}
                                className="w-full px-2.5 py-1.5 rounded-lg bg-sky-950/80 border border-sky-700/70 hover:bg-sky-900 text-sky-200 text-[11px] font-semibold flex items-center justify-center gap-1"
                                title="Usar mi ubicación GPS actual para esta sede"
                              >
                                <Crosshair className="w-3.5 h-3.5" />
                                {locatingTarget === String(idx) ? 'GPS...' : 'Mi GPS'}
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Añadir nuevo horario por Área */}
                  <div className="p-4 rounded-xl bg-emerald-950/20 border border-emerald-800/40 space-y-3">
                    <h4 className="text-xs font-bold text-emerald-300 uppercase tracking-wider">
                      + Ajustar Horario y GPS Específico para un Área
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                      <div className="sm:col-span-4">
                        <label className="text-[11px] text-slate-300 block mb-1">Área de Trabajo</label>
                        <input
                          list="asys-areas-datalist"
                          value={newAreaName}
                          onChange={(e) => setNewAreaName(e.target.value)}
                          placeholder="Ej: SALA VP o SALA 2 - P5..."
                          className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white"
                        />
                        <datalist id="asys-areas-datalist">
                          {areas.map((a) => (
                            <option key={a.id_area} value={a.nombre_area} />
                          ))}
                        </datalist>
                      </div>
                      <div className="sm:col-span-2">
                        <label className="text-[11px] text-slate-300 block mb-1">Entrada</label>
                        <input
                          type="time"
                          value={newAreaIn}
                          onChange={(e) => setNewAreaIn(e.target.value)}
                          className="w-full px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="text-[11px] text-slate-300 block mb-1">Salida</label>
                        <input
                          type="time"
                          value={newAreaOut}
                          onChange={(e) => setNewAreaOut(e.target.value)}
                          className="w-full px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="text-[11px] text-slate-300 block mb-1">Tol. (min)</label>
                        <input
                          type="number"
                          min={0}
                          max={180}
                          value={newAreaTol}
                          onChange={(e) => setNewAreaTol(Math.max(0, Number(e.target.value) || 0))}
                          className="w-full px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <button
                          type="button"
                          onClick={() => captureCurrentGps('NEW')}
                          className="w-full px-2.5 py-2 rounded-xl bg-sky-950 border border-sky-700 text-sky-200 text-xs font-semibold flex items-center justify-center gap-1"
                        >
                          <Crosshair className="w-3.5 h-3.5" />
                          Mi GPS
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                      <div className="sm:col-span-4">
                        <label className="text-[11px] text-slate-400 block mb-1">Latitud GPS</label>
                        <input
                          type="number"
                          step="0.000001"
                          value={newAreaLat}
                          onChange={(e) => setNewAreaLat(e.target.value)}
                          className="w-full px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-sky-200 font-mono"
                        />
                      </div>
                      <div className="sm:col-span-4">
                        <label className="text-[11px] text-slate-400 block mb-1">Longitud GPS</label>
                        <input
                          type="number"
                          step="0.000001"
                          value={newAreaLng}
                          onChange={(e) => setNewAreaLng(e.target.value)}
                          className="w-full px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-sky-200 font-mono"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="text-[11px] text-slate-400 block mb-1">Radio (m)</label>
                        <input
                          type="number"
                          min={30}
                          max={20000}
                          value={newAreaRadio}
                          onChange={(e) => setNewAreaRadio(e.target.value)}
                          className="w-full px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white font-mono"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <button
                          type="button"
                          onClick={handleAddAreaSchedule}
                          className="w-full px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
                        >
                          + Agregar
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ) : tab === 'descargas' ? (
                /* TAB 4: CENTRO UNIFICADO DE DESCARGAS (IDÉNTICO A NEXUS /users) */
                <UnifiedReportsExportPanel
                  initialTab="asistencia"
                  onFeedback={(fb) => setFeedback(fb)}
                />
              ) : (
                /* TAB 3: PANEL VISUAL DE JUSTIFICANTES DE SALIDA ANTICIPADA & CIERRE NOCTURNO */
                <div className="space-y-4">
                  <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 flex-wrap">
                      {(
                        [
                          { id: 'PENDIENTES', label: `Pendientes (${pendingJustCount})` },
                          { id: 'TODAS', label: `Todas (${justifications.length})` },
                          { id: 'JUSTIFICADA', label: 'Justificadas' },
                          { id: 'NO_JUSTIFICADA', label: 'No Justificadas' },
                          { id: 'SIN_SALIDA', label: 'Cierres Sin Salida' },
                        ] as const
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setJustFilter(f.id)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                            justFilter === f.id
                              ? 'bg-amber-600 text-white shadow'
                              : 'bg-slate-900 border border-slate-700 text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        disabled={runningNightClose}
                        onClick={handleRunNightClose}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600/90 hover:bg-indigo-500 text-white text-xs font-semibold disabled:opacity-50"
                        title="Cierra sesiones de días anteriores que quedaron sin salida sin inventar hora falsa y notifica a Coordinación"
                      >
                        <Moon className="w-3.5 h-3.5" />
                        {runningNightClose ? 'Ejecutando...' : 'Ejecutar Cierre Nocturno Ahora'}
                      </button>
                      <button
                        type="button"
                        onClick={handleExportJustificationsExcel}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700/80 hover:bg-emerald-600 text-white text-xs font-semibold"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Excel
                      </button>
                    </div>
                  </div>

                  {filteredJustifications.length === 0 ? (
                    <div className="py-14 text-center text-slate-400 text-xs border border-slate-800 rounded-xl bg-slate-950/40">
                      No hay registros en esta categoría para los últimos 30 días.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {filteredJustifications.map((j) => {
                        const isNoExit =
                          j.tipo.toLowerCase().includes('cierre autom') ||
                          j.estado.toLowerCase().includes('sin salida');
                        const badgeClass = isNoExit
                          ? 'bg-indigo-950 text-indigo-200 border-indigo-700'
                          : j.justificacion_estado === 'Justificada'
                            ? 'bg-emerald-950 text-emerald-300 border-emerald-700'
                            : j.justificacion_estado === 'No Justificada'
                              ? 'bg-rose-950 text-rose-300 border-rose-700'
                              : 'bg-amber-950 text-amber-300 border-amber-700';

                        return (
                          <div
                            key={j.id}
                            className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2.5"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-bold text-white text-sm">{j.nombre}</span>
                                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${badgeClass}`}>
                                    {isNoExit ? '🌙 Sin Salida · Pend. Regularización' : j.justificacion_estado}
                                  </span>
                                  <span className="text-[11px] text-slate-400 font-mono">{j.fechaVet}</span>
                                </div>
                                <div className="text-[11px] text-slate-400 mt-0.5">
                                  {j.institucion} · Turno {j.turno}
                                </div>
                              </div>
                              {j.justificacion_revisada_por && (
                                <div className="text-[10px] text-slate-400 text-right font-mono">
                                  Revisado por: <b className="text-slate-200">{j.justificacion_revisada_por}</b>
                                  {j.justificacion_revisada_at && <div>{j.justificacion_revisada_at}</div>}
                                </div>
                              )}
                            </div>

                            <div className="p-3 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-200">
                              {j.notas || 'Sin motivo registrado'}
                            </div>

                            {isNoExit ? (
                              j.justificacion_estado === 'Regularizada' ? (
                                <div className="text-xs text-emerald-300 font-semibold flex items-center gap-1.5">
                                  <CheckCircle2 className="w-4 h-4" />
                                  <span>{j.justificacion_observacion || 'Salida ya regularizada'}</span>
                                </div>
                              ) : (
                                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                                  <div className="flex items-center gap-1.5">
                                    <label className="text-[11px] text-slate-300 font-semibold">Hora real salida:</label>
                                    <input
                                      type="time"
                                      value={regExitTimeById[j.id] || '16:00'}
                                      onChange={(e) =>
                                        setRegExitTimeById((prev) => ({ ...prev, [j.id]: e.target.value }))
                                      }
                                      className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-indigo-700/70 text-xs text-white"
                                    />
                                  </div>
                                  <input
                                    type="text"
                                    value={justObsById[j.id] ?? ''}
                                    onChange={(e) =>
                                      setJustObsById((prev) => ({ ...prev, [j.id]: e.target.value }))
                                    }
                                    placeholder="Motivo / nota de regularización (opcional)..."
                                    className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white outline-none focus:border-indigo-500"
                                  />
                                  <button
                                    type="button"
                                    disabled={reviewingId === j.id}
                                    onClick={() => handleRegularizeNoExit(j)}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold disabled:opacity-50"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    {reviewingId === j.id ? 'Guardando...' : 'Regularizar Salida'}
                                  </button>
                                </div>
                              )
                            ) : (
                              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                                <input
                                  type="text"
                                  value={justObsById[j.id] ?? j.justificacion_observacion ?? ''}
                                  onChange={(e) =>
                                    setJustObsById((prev) => ({ ...prev, [j.id]: e.target.value }))
                                  }
                                  placeholder="Observación de Coordinación (opcional)..."
                                  className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white outline-none focus:border-amber-500"
                                />
                                <label className="flex items-center gap-1.5 text-[11px] text-rose-300 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(issueWarnById[j.id])}
                                    onChange={(e) =>
                                      setIssueWarnById((prev) => ({ ...prev, [j.id]: e.target.checked }))
                                    }
                                    className="accent-rose-500"
                                  />
                                  <span>Emitir amonestación si No Justificada</span>
                                </label>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={reviewingId === j.id}
                                    onClick={() => handleReviewJustification(j, 'Justificada')}
                                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold disabled:opacity-50"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    Justificada
                                  </button>
                                  <button
                                    type="button"
                                    disabled={reviewingId === j.id}
                                    onClick={() => handleReviewJustification(j, 'No Justificada')}
                                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold disabled:opacity-50"
                                  >
                                    <XCircle className="w-3.5 h-3.5" />
                                    No Justificada
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Footer (solo en tab distribución) */}
            {tab === 'distribucion' && (
              <div className="px-6 py-3.5 border-t border-slate-800 bg-slate-950/80 flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div className="flex flex-col gap-1.5">
                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={syncToActiveWeek}
                      disabled={!isCurrentWeek}
                      onChange={(e) => setSyncToActiveWeek(e.target.checked)}
                      className="accent-sky-500"
                    />
                    <span>
                      {isCurrentWeek
                        ? 'Sincronizar sede y horario activo en ASYS para esta semana en curso'
                        : 'Planificación futura (se aplicará automáticamente al llegar esa semana)'}
                    </span>
                  </label>
                  <label className="flex items-center gap-2 text-xs text-amber-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={notifyUsers}
                      onChange={(e) => setNotifyUsers(e.target.checked)}
                      className="accent-amber-500"
                    />
                    <Bell className="w-3.5 h-3.5 text-amber-400" />
                    <span>Notificar visualmente en pantalla en Nexus a cada colaborador asignado</span>
                  </label>
                </div>

                <button
                  type="button"
                  disabled={saving || loading}
                  onClick={handleSaveDistribution}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-lg disabled:opacity-50 transition-colors"
                >
                  <Save className="w-4 h-4" />
                  {saving ? 'Guardando...' : `Guardar y Publicar (${counts.total - counts.unassigned} asignados)`}
                </button>
              </div>
            )}
            </div>
          </div>
        </ModalPortal>
      )}
    </>
  );
}
