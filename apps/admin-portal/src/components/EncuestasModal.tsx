'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { ModalPortal } from './ModalPortal';
import {
  ClipboardList,
  X,
  Plus,
  CheckCircle2,
  AlertCircle,
  Star,
  BarChart3,
  Send,
  Lock,
  Unlock,
  Sparkles,
  MessageSquare,
  Trash2,
  Pencil,
  Download,
  History,
  RotateCcw,
  Search,
  Eye,
  EyeOff,
  Users
} from 'lucide-react';

const SURVEY_ROLE_OPTIONS = [
  { key: 'analista_operador', label: 'Analista - Operador' },
  { key: 'supervisor', label: 'Supervisor' },
  { key: 'coordinador', label: 'Coordinador' },
  { key: 'coordinador_general', label: 'Coordinador General' },
  { key: 'admin', label: 'Admin' },
  { key: 'superadmin', label: 'Superadmin' },
  { key: 'fundador_dev', label: 'Fundador Dev' },
];

function formatAudienceLabel(survey: any): string {
  const aud = String(survey?.target_audience || 'all').toLowerCase();
  if (aud === 'roles') {
    const roles: string[] = Array.isArray(survey?.target_roles) ? survey.target_roles : [];
    if (roles.length === 0) return 'Todo el personal';
    const labels = roles.map((k) => SURVEY_ROLE_OPTIONS.find((r) => r.key === k)?.label || k);
    return labels.length <= 2 ? `Roles: ${labels.join(', ')}` : `Roles: ${labels.slice(0, 2).join(', ')} +${labels.length - 2}`;
  }
  if (aud === 'analistas_supervisores') {
    return 'Roles: Analista - Operador, Supervisor';
  }
  if (aud === 'users') {
    const emails: string[] = Array.isArray(survey?.target_emails) ? survey.target_emails : [];
    return emails.length === 1 ? `Usuario: ${emails[0]}` : `${emails.length} usuario(s) específico(s)`;
  }
  return 'Todo el personal';
}

interface EncuestasModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUserEmail?: string;
  canManage?: boolean;
}

const EMPTY_CREATE_FORM = {
  title: '',
  description: '',
  category: 'Clima Laboral & Puesto',
  expires_days: 7,
  is_visible: true,
  target_audience: 'all',
  target_roles: [] as string[],
  target_emails: [] as string[],
  questions: [
    { id: 'q_1', type: 'rating', title: '¿Cómo evalúa el soporte y acompañamiento en su estación de trabajo?', required: true },
    { id: 'q_2', type: 'choice', title: '¿Las herramientas digitales responden sin demoras?', options: ['Excelente', 'Aceptable', 'Con lentitud ocasional', 'Requiere optimización'], required: true },
    { id: 'q_3', type: 'text', title: 'Comentarios adicionales o propuestas de mejora:', required: false }
  ]
};

export function EncuestasModal({ isOpen, onClose, canManage = false }: EncuestasModalProps) {
  const [activeTab, setActiveTab] = useState<'available' | 'results' | 'create' | 'history'>('available');
  const [surveys, setSurveys] = useState<any[]>([]);
  const [historySurveys, setHistorySurveys] = useState<any[]>([]);
  const [historyEvents, setHistoryEvents] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedSurvey, setSelectedSurvey] = useState<any | null>(null);
  const [answersState, setAnswersState] = useState<Record<string, any>>({});
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  // Constructor unificado (Crear / Editar)
  const [editingSurveyId, setEditingSurveyId] = useState<string | null>(null);
  const [surveyForm, setSurveyForm] = useState<any>(EMPTY_CREATE_FORM);
  const [directoryUsers, setDirectoryUsers] = useState<Array<{ email: string; full_name: string; role_name: string }>>([]);
  const [userSearch, setUserSearch] = useState('');

  // Filtros del Historial
  const [historyMode, setHistoryMode] = useState<'archive' | 'timeline'>('archive');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'all' | 'active' | 'closed' | 'deleted'>('all');
  const [historySearch, setHistorySearch] = useState('');

  const loadSurveys = async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/encuestas');
      const data = await res.json();
      if (data.success && data.surveys) {
        setSurveys(data.surveys);
        setHistorySurveys(data.history_surveys || []);
        setHistoryEvents(data.history_events || []);

        if (!selectedSurvey && data.surveys.length > 0) {
          setSelectedSurvey(data.surveys[0]);
        } else if (selectedSurvey) {
          const allCandidates = [...data.surveys, ...(data.history_surveys || [])];
          const updated = allCandidates.find((s: any) => s.id === selectedSurvey.id);
          setSelectedSurvey(updated || data.surveys[0] || null);
        }
      }
    } catch (err) {
      console.error('Error cargando encuestas:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setFeedback(null);
      loadSurveys();
      if (canManage && directoryUsers.length === 0) {
        fetch('/api/admin/users?mode=directory')
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => {
            if (d?.users && Array.isArray(d.users)) {
              setDirectoryUsers(
                d.users
                  .filter((u: any) => u.email)
                  .map((u: any) => ({
                    email: String(u.email).toLowerCase(),
                    full_name: u.full_name || u.email,
                    role_name: u.role_name || 'Operador',
                  }))
              );
            }
          })
          .catch(() => {});
      }
    }
  }, [isOpen, canManage]);

  const handleSubmitResponse = async (surveyId: string) => {
    try {
      setSubmitting(true);
      setFeedback(null);
      const res = await fetch('/api/encuestas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'submit_response', survey_id: surveyId, answers: answersState }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setFeedback({ text: data.message || 'Evaluación registrada con éxito', type: 'success' });
        setAnswersState({});
        loadSurveys();
      } else {
        setFeedback({ text: data.error || 'Error al guardar respuesta', type: 'error' });
      }
    } catch (err: any) {
      setFeedback({ text: err.message || 'Error de conexión', type: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const startCreateSurvey = () => {
    setEditingSurveyId(null);
    setUserSearch('');
    setSurveyForm({
      ...EMPTY_CREATE_FORM,
      target_roles: [],
      target_emails: [],
      questions: EMPTY_CREATE_FORM.questions.map((q) => ({ ...q })),
    });
    setFeedback(null);
    setActiveTab('create');
  };

  const startEditSurvey = (survey: any) => {
    const remainingDays = survey.expires_at
      ? Math.max(1, Math.ceil((new Date(survey.expires_at).getTime() - Date.now()) / 86400000))
      : 7;
    setEditingSurveyId(survey.id);
    setUserSearch('');
    const rawAud = String(survey.target_audience || 'all').toLowerCase();
    const normAud = rawAud === 'analistas_supervisores' ? 'roles' : rawAud;
    const normRoles =
      Array.isArray(survey.target_roles) && survey.target_roles.length > 0
        ? [...survey.target_roles]
        : rawAud === 'analistas_supervisores'
          ? ['analista_operador', 'supervisor']
          : [];
    setSurveyForm({
      title: survey.title || '',
      description: survey.description || '',
      category: survey.category || 'Clima Laboral & Puesto',
      expires_days: remainingDays,
      is_visible: survey.is_visible !== false,
      target_audience: normAud,
      target_roles: normRoles,
      target_emails: Array.isArray(survey.target_emails) ? [...survey.target_emails] : [],
      questions: (survey.questions || []).map((q: any) => ({
        ...q,
        options: Array.isArray(q.options) ? [...q.options] : [],
      })),
    });
    setFeedback(null);
    setActiveTab('create');
  };

  const handleSaveSurveyForm = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      setFeedback(null);

      const isEditing = Boolean(editingSurveyId);
      const res = await fetch('/api/encuestas', {
        method: isEditing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          isEditing
            ? { survey_id: editingSurveyId, ...surveyForm }
            : { action: 'create_survey', ...surveyForm }
        ),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setFeedback({
          text: isEditing ? 'Encuesta actualizada correctamente.' : 'Encuesta creada y publicada exitosamente.',
          type: 'success',
        });
        setEditingSurveyId(null);
        setActiveTab(isEditing ? 'results' : 'available');
        await loadSurveys();
      } else {
        setFeedback({ text: data.error || 'Error guardando encuesta', type: 'error' });
      }
    } catch (err: any) {
      setFeedback({ text: err.message || 'Error al guardar', type: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (surveyId: string) => {
    try {
      const res = await fetch('/api/encuestas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'toggle_status', survey_id: surveyId }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setFeedback({ text: data.message, type: 'success' });
        loadSurveys();
      } else {
        setFeedback({ text: data.error || 'No se pudo cambiar el estado', type: 'error' });
      }
    } catch (err: any) {
      setFeedback({ text: err.message || 'Error de conexión', type: 'error' });
    }
  };

  const handleToggleVisibility = async (surveyId: string) => {
    try {
      const res = await fetch('/api/encuestas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'toggle_visibility', survey_id: surveyId }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setFeedback({ text: data.message, type: 'success' });
        loadSurveys();
      } else {
        setFeedback({ text: data.error || 'No se pudo cambiar la visibilidad', type: 'error' });
      }
    } catch (err: any) {
      setFeedback({ text: err.message || 'Error de conexión', type: 'error' });
    }
  };

  const toggleTargetRole = (roleKey: string) => {
    const current: string[] = Array.isArray(surveyForm.target_roles) ? surveyForm.target_roles : [];
    const next = current.includes(roleKey) ? current.filter((r) => r !== roleKey) : [...current, roleKey];
    setSurveyForm({ ...surveyForm, target_roles: next });
  };

  const toggleTargetEmail = (email: string) => {
    const norm = email.toLowerCase().trim();
    const current: string[] = Array.isArray(surveyForm.target_emails) ? surveyForm.target_emails : [];
    const next = current.includes(norm) ? current.filter((e) => e !== norm) : [...current, norm];
    setSurveyForm({ ...surveyForm, target_emails: next });
  };

  const handleDeleteSurvey = async (survey: any, permanent = false) => {
    const msg = permanent
      ? `¿Eliminar DEFINITIVAMENTE "${survey.title}" y todas sus ${survey.total_responses} respuestas? Esta acción no se puede deshacer.`
      : `¿Borrar "${survey.title}"? Se retirará de las encuestas activas y quedará respaldada con sus respuestas en el Historial.`;
    if (!window.confirm(msg)) return;

    try {
      const res = await fetch(
        `/api/encuestas?survey_id=${encodeURIComponent(survey.id)}${permanent ? '&permanent=true' : ''}`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (res.ok && data.success) {
        setFeedback({ text: data.message, type: 'success' });
        if (selectedSurvey?.id === survey.id && permanent) setSelectedSurvey(null);
        loadSurveys();
      } else {
        setFeedback({ text: data.error || 'No se pudo borrar la encuesta', type: 'error' });
      }
    } catch (err: any) {
      setFeedback({ text: err.message || 'Error eliminando encuesta', type: 'error' });
    }
  };

  const handleRestoreSurvey = async (surveyId: string) => {
    try {
      const res = await fetch('/api/encuestas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'restore_survey', survey_id: surveyId, target_status: 'closed' }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setFeedback({ text: data.message, type: 'success' });
        loadSurveys();
      } else {
        setFeedback({ text: data.error || 'No se pudo restaurar', type: 'error' });
      }
    } catch (err: any) {
      setFeedback({ text: err.message || 'Error al restaurar', type: 'error' });
    }
  };

  const handleDownloadCsv = (surveyId: string) => {
    window.open(`/api/encuestas?action=export_csv&survey_id=${encodeURIComponent(surveyId)}`, '_blank', 'noopener');
  };

  const addQuestion = (type: 'rating' | 'choice' | 'text') => {
    const nextIdx = surveyForm.questions.length + 1;
    const newQ: any = {
      id: `q_${Date.now()}_${nextIdx}`,
      type,
      title: type === 'rating' ? `Pregunta de Escala ${nextIdx}` : type === 'choice' ? `Pregunta de Selección ${nextIdx}` : `Pregunta Abierta ${nextIdx}`,
      required: true,
      options: type === 'choice' ? ['Opción A', 'Opción B', 'Opción C'] : [],
    };
    setSurveyForm({ ...surveyForm, questions: [...surveyForm.questions, newQ] });
  };

  const removeQuestion = (idx: number) => {
    const updated = surveyForm.questions.filter((_: any, i: number) => i !== idx);
    setSurveyForm({ ...surveyForm, questions: updated });
  };

  const filteredHistorySurveys = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return historySurveys.filter((s) => {
      if (historyStatusFilter !== 'all' && s.status !== historyStatusFilter) return false;
      if (!q) return true;
      return (
        String(s.title || '').toLowerCase().includes(q) ||
        String(s.category || '').toLowerCase().includes(q) ||
        String(s.created_by_name || '').toLowerCase().includes(q)
      );
    });
  }, [historySurveys, historyStatusFilter, historySearch]);

  if (!isOpen) return null;

  return (
    <ModalPortal>
      <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200 overflow-y-auto">
        <div className="relative w-full max-w-5xl max-h-[92vh] bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl flex flex-col overflow-hidden my-auto">
          {/* Cabecera */}
          <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/60 shrink-0">
            <div className="flex items-center space-x-3">
              <div className="h-10 w-10 rounded-2xl bg-gradient-to-tr from-cyan-600 to-blue-600 flex items-center justify-center text-white shadow-lg shadow-cyan-900/30">
                <ClipboardList className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-white tracking-tight flex items-center gap-2">
                  Sondeos & Encuestas Operativas
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-cyan-950 text-cyan-300 border border-cyan-800/80">
                    Nexus Surveys
                  </span>
                </h3>
                <p className="text-xs text-slate-400">
                  Evaluación continua, analítica descargable en CSV y archivo histórico institucional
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

          {/* Barra de Navegación de Pestañas */}
          <div className="px-6 py-2.5 bg-slate-950/40 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
              <button
                onClick={() => { setActiveTab('available'); setFeedback(null); }}
                className={`px-3.5 py-1.5 rounded-xl transition-all flex items-center gap-2 cursor-pointer ${
                  activeTab === 'available'
                    ? 'bg-blue-600 text-white shadow-md font-bold'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                }`}
              >
                <ClipboardList className="w-3.5 h-3.5" />
                <span>Disponibles ({surveys.filter((s) => s.status === 'active').length})</span>
              </button>

              {canManage && (
                <>
                  <button
                    onClick={() => { setActiveTab('results'); setFeedback(null); }}
                    className={`px-3.5 py-1.5 rounded-xl transition-all flex items-center gap-2 cursor-pointer ${
                      activeTab === 'results'
                        ? 'bg-blue-600 text-white shadow-md font-bold'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                    }`}
                  >
                    <BarChart3 className="w-3.5 h-3.5" />
                    <span>Resultados & Exportación</span>
                  </button>

                  <button
                    onClick={() => { setActiveTab('history'); setFeedback(null); }}
                    className={`px-3.5 py-1.5 rounded-xl transition-all flex items-center gap-2 cursor-pointer ${
                      activeTab === 'history'
                        ? 'bg-amber-500 text-slate-950 shadow-md font-black'
                        : 'text-slate-400 hover:text-amber-300 hover:bg-slate-800/60'
                    }`}
                  >
                    <History className="w-3.5 h-3.5" />
                    <span>Historial ({historySurveys.length})</span>
                  </button>

                  <button
                    onClick={startCreateSurvey}
                    className={`px-3.5 py-1.5 rounded-xl transition-all flex items-center gap-2 cursor-pointer ${
                      activeTab === 'create'
                        ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-md font-bold'
                        : 'text-slate-400 hover:text-emerald-300 hover:bg-slate-800/60'
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{editingSurveyId ? 'Editando Encuesta' : 'Nueva Encuesta'}</span>
                  </button>
                </>
              )}
            </div>

            <div className="text-[11px] font-mono text-slate-500 hidden sm:block">
              {surveys.filter((s) => s.status === 'active' && !s.has_responded).length} pendiente(s) por responder
            </div>
          </div>

          {/* Feedback Alert */}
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
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              )}
              <span className="font-medium">{feedback.text}</span>
            </div>
          )}

          {/* Cuerpo Scrollable */}
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {/* ══════════ TAB 1: ENCUESTAS DISPONIBLES ══════════ */}
            {activeTab === 'available' && (
              <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
                <div className="md:col-span-5 space-y-3">
                  <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">
                    Listado de Sondeos
                  </div>

                  {loading && surveys.length === 0 ? (
                    <div className="p-8 text-center text-slate-500 text-xs">Cargando encuestas...</div>
                  ) : surveys.length === 0 ? (
                    <div className="p-8 text-center text-slate-500 bg-slate-950/40 rounded-2xl border border-slate-800">
                      No hay encuestas activas en este momento.
                    </div>
                  ) : (
                    surveys.map((s) => {
                      const isSelected = selectedSurvey?.id === s.id;
                      return (
                        <div
                          key={s.id}
                          onClick={() => { setSelectedSurvey(s); setFeedback(null); }}
                          className={`p-4 rounded-2xl border transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-blue-950/40 border-blue-600/80 shadow-lg shadow-blue-950/50'
                              : 'bg-slate-950/40 border-slate-800 hover:border-slate-700 hover:bg-slate-800/30'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2 mb-1.5 flex-wrap">
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                              {s.category}
                            </span>
                            <div className="flex items-center gap-1">
                              {s.is_visible === false && (
                                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border bg-purple-950/90 text-purple-300 border-purple-700/80">
                                  ● OCULTA
                                </span>
                              )}
                              <span
                                className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border ${
                                  s.status !== 'active'
                                    ? 'bg-slate-800 text-slate-400 border-slate-700'
                                    : s.has_responded
                                    ? 'bg-emerald-950/80 text-emerald-400 border-emerald-800/80'
                                    : 'bg-amber-950/80 text-amber-300 border-amber-800/80 animate-pulse'
                                }`}
                              >
                                {s.status !== 'active' ? '● CERRADA' : s.has_responded ? '● RESPONDIDA' : '● PENDIENTE'}
                              </span>
                            </div>
                          </div>

                          <h4 className="text-sm font-bold text-white line-clamp-2">{s.title}</h4>
                          <p className="text-xs text-slate-400 line-clamp-2 mt-1">{s.description}</p>
                          <div className="mt-2 inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-lg bg-slate-900/90 border border-slate-800 text-cyan-300">
                            <Users className="w-3 h-3 shrink-0" />
                            <span className="truncate max-w-[220px]">{formatAudienceLabel(s)}</span>
                          </div>

                          <div className="flex items-center justify-between text-[11px] text-slate-500 mt-3 pt-2 border-t border-slate-800/60">
                            <span>{s.questions.length} preguntas · {s.total_responses} resp.</span>
                            {canManage && (
                              <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                                <button
                                  onClick={() => handleToggleVisibility(s.id)}
                                  className={`p-1 rounded-lg hover:bg-slate-800 cursor-pointer ${
                                    s.is_visible === false ? 'text-purple-300' : 'text-emerald-400'
                                  }`}
                                  title={s.is_visible === false ? 'Activar / Mostrar a usuarios' : 'Desactivar / Ocultar a usuarios'}
                                >
                                  {s.is_visible === false ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                </button>
                                <button
                                  onClick={() => startEditSurvey(s)}
                                  className="p-1 rounded-lg hover:bg-slate-800 text-sky-400 cursor-pointer"
                                  title="Editar encuesta"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => handleDownloadCsv(s.id)}
                                  className="p-1 rounded-lg hover:bg-slate-800 text-emerald-400 cursor-pointer"
                                  title="Descargar respuestas CSV"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => handleDeleteSurvey(s, false)}
                                  className="p-1 rounded-lg hover:bg-slate-800 text-rose-400 cursor-pointer"
                                  title="Borrar encuesta"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Formulario de Respuesta */}
                <div className="md:col-span-7">
                  {selectedSurvey ? (
                    <div className="p-6 rounded-3xl bg-slate-950/60 border border-slate-800 space-y-6">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2 mb-1">
                            <span className="text-xs font-semibold text-cyan-400 font-mono uppercase tracking-wider">
                              {selectedSurvey.category}
                            </span>
                            <span className="text-slate-600">·</span>
                            <span className="text-xs text-slate-500">Por {selectedSurvey.created_by_name}</span>
                          </div>
                          <h3 className="text-lg font-extrabold text-white">{selectedSurvey.title}</h3>
                          <p className="text-xs text-slate-400 mt-1">{selectedSurvey.description}</p>
                        </div>
                        {canManage && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleToggleVisibility(selectedSurvey.id)}
                              className={`px-2.5 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1 cursor-pointer ${
                                selectedSurvey.is_visible === false
                                  ? 'bg-emerald-950/60 hover:bg-emerald-900/70 border-emerald-700/70 text-emerald-300'
                                  : 'bg-purple-950/60 hover:bg-purple-900/70 border-purple-700/70 text-purple-200'
                              }`}
                            >
                              {selectedSurvey.is_visible === false ? (
                                <>
                                  <Eye className="w-3.5 h-3.5" /> Mostrar
                                </>
                              ) : (
                                <>
                                  <EyeOff className="w-3.5 h-3.5" /> Ocultar
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => startEditSurvey(selectedSurvey)}
                              className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-sky-300 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" /> Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSurvey(selectedSurvey, false)}
                              className="px-2.5 py-1.5 rounded-xl bg-rose-950/50 hover:bg-rose-900/60 border border-rose-800/60 text-rose-300 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Borrar
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-slate-900 border border-slate-800 text-cyan-300 font-semibold">
                          <Users className="w-3.5 h-3.5" />
                          Dirigida a: {formatAudienceLabel(selectedSurvey)}
                        </span>
                        {selectedSurvey.is_visible === false && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-purple-950/70 border border-purple-700/70 text-purple-200 font-semibold">
                            <EyeOff className="w-3.5 h-3.5" />
                            Oculta para usuarios (solo gestores la ven)
                          </span>
                        )}
                      </div>

                      {selectedSurvey.has_responded && (
                        <div className="p-3.5 rounded-2xl bg-emerald-950/50 border border-emerald-800/60 flex items-center gap-3 text-xs text-emerald-300">
                          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                          <div>
                            <strong>Ya completaste esta encuesta.</strong> Puedes actualizar tus respuestas si lo necesitas.
                          </div>
                        </div>
                      )}

                      <div className="space-y-5 pt-2">
                        {selectedSurvey.questions.map((q: any, qIdx: number) => {
                          const currentVal = answersState[q.id] ?? (selectedSurvey.user_response?.answers?.[q.id] || '');
                          return (
                            <div key={q.id} className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800/80 space-y-3">
                              <label className="block text-xs font-bold text-slate-200">
                                <span className="text-cyan-400 font-mono mr-2">{qIdx + 1}.</span>
                                {q.title}
                                {q.required && <span className="text-rose-400 ml-1">*</span>}
                              </label>

                              {q.type === 'rating' && (
                                <div className="flex items-center gap-2 pt-1">
                                  {[1, 2, 3, 4, 5].map((starVal) => {
                                    const isSel = Number(currentVal) === starVal;
                                    return (
                                      <button
                                        key={starVal}
                                        type="button"
                                        onClick={() => setAnswersState({ ...answersState, [q.id]: starVal })}
                                        className={`h-10 w-11 rounded-xl flex flex-col items-center justify-center font-bold text-xs transition-all cursor-pointer ${
                                          isSel
                                            ? 'bg-amber-500 text-slate-950 font-black shadow-lg scale-105'
                                            : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                                        }`}
                                      >
                                        <Star className={`w-3.5 h-3.5 ${isSel ? 'fill-slate-950' : 'text-slate-400'}`} />
                                        <span className="text-[10px] mt-0.5">{starVal}</span>
                                      </button>
                                    );
                                  })}
                                  <span className="text-[11px] text-slate-500 ml-2">
                                    {currentVal ? `Puntaje: ${currentVal}/5` : 'Seleccione de 1 a 5'}
                                  </span>
                                </div>
                              )}

                              {q.type === 'choice' && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                                  {(q.options || []).map((opt: string) => {
                                    const isSel = currentVal === opt;
                                    return (
                                      <button
                                        key={opt}
                                        type="button"
                                        onClick={() => setAnswersState({ ...answersState, [q.id]: opt })}
                                        className={`p-3 rounded-xl text-left text-xs transition-all border cursor-pointer ${
                                          isSel
                                            ? 'bg-blue-600/20 border-blue-500 text-white font-bold shadow-md'
                                            : 'bg-slate-950/40 border-slate-800 text-slate-300 hover:bg-slate-800/40'
                                        }`}
                                      >
                                        <div className="flex items-center justify-between">
                                          <span>{opt}</span>
                                          {isSel && <CheckCircle2 className="w-3.5 h-3.5 text-blue-400" />}
                                        </div>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}

                              {q.type === 'text' && (
                                <textarea
                                  rows={3}
                                  value={currentVal}
                                  onChange={(e) => setAnswersState({ ...answersState, [q.id]: e.target.value })}
                                  placeholder="Escriba aquí su retroalimentación, ideas o sugerencias..."
                                  className="w-full p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                                />
                              )}
                            </div>
                          );
                        })}
                      </div>

                      <div className="pt-2 flex items-center justify-end">
                        <button
                          type="button"
                          onClick={() => handleSubmitResponse(selectedSurvey.id)}
                          disabled={submitting || selectedSurvey.status !== 'active'}
                          className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-500 hover:to-cyan-500 text-white font-bold text-xs shadow-lg flex items-center gap-2 transition-all disabled:opacity-50 cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>
                            {submitting ? 'Enviando...' : selectedSurvey.has_responded ? 'Actualizar mi Respuesta' : 'Registrar mi Evaluación'}
                          </span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="p-12 text-center text-slate-500 bg-slate-950/40 rounded-3xl border border-slate-800">
                      Seleccione una encuesta del panel lateral para responderla.
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ══════════ TAB 2: RESULTADOS, EDICIÓN, BORRADO Y DESCARGA CSV ══════════ */}
            {activeTab === 'results' && canManage && (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-slate-950/60 border border-slate-800">
                  <div className="flex items-center gap-3 flex-wrap">
                    <BarChart3 className="w-5 h-5 text-blue-400" />
                    <span className="text-xs font-bold text-white">Encuesta:</span>
                    <select
                      value={selectedSurvey?.id || ''}
                      onChange={(e) => {
                        const found = historySurveys.find((s) => s.id === e.target.value) || surveys.find((s) => s.id === e.target.value);
                        if (found) setSelectedSurvey(found);
                      }}
                      className="px-3 py-1.5 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white max-w-xs"
                    >
                      {surveys.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.title} ({s.total_responses} resp.)
                        </option>
                      ))}
                    </select>
                  </div>

                  {selectedSurvey && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => handleDownloadCsv(selectedSurvey.id)}
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Descargar Data (CSV)</span>
                      </button>
                      <button
                        onClick={() => startEditSurvey(selectedSurvey)}
                        className="px-3 py-1.5 rounded-xl bg-sky-950/60 hover:bg-sky-900/70 border border-sky-700 text-sky-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Editar</span>
                      </button>
                      {selectedSurvey.status !== 'deleted' && (
                        <>
                          <button
                            onClick={() => handleToggleVisibility(selectedSurvey.id)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border cursor-pointer ${
                              selectedSurvey.is_visible === false
                                ? 'bg-emerald-950/60 border-emerald-700 text-emerald-300 hover:bg-emerald-900/60'
                                : 'bg-purple-950/60 border-purple-700 text-purple-200 hover:bg-purple-900/60'
                            }`}
                          >
                            {selectedSurvey.is_visible === false ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                            <span>{selectedSurvey.is_visible === false ? 'Mostrar (Activar)' : 'Ocultar (Desactivar)'}</span>
                          </button>
                          <button
                            onClick={() => handleToggleStatus(selectedSurvey.id)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border cursor-pointer ${
                              selectedSurvey.status === 'active'
                                ? 'bg-amber-950/40 border-amber-800 text-amber-300 hover:bg-amber-900/40'
                                : 'bg-emerald-950/40 border-emerald-800 text-emerald-300 hover:bg-emerald-900/40'
                            }`}
                          >
                            {selectedSurvey.status === 'active' ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                            <span>{selectedSurvey.status === 'active' ? 'Cerrar' : 'Reabrir'}</span>
                          </button>
                        </>
                      )}
                      <button
                        onClick={() => handleDeleteSurvey(selectedSurvey, selectedSurvey.status === 'deleted')}
                        className="px-3 py-1.5 rounded-xl bg-rose-950/50 hover:bg-rose-900/70 border border-rose-800 text-rose-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{selectedSurvey.status === 'deleted' ? 'Eliminar Definitivo' : 'Borrar'}</span>
                      </button>
                    </div>
                  )}
                </div>

                {selectedSurvey ? (
                  <div className="space-y-6">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800">
                        <span className="text-[10px] font-mono uppercase text-slate-400">Total de Respuestas</span>
                        <div className="text-2xl font-black text-white mt-1">{selectedSurvey.total_responses}</div>
                        <span className="text-[11px] text-emerald-400 font-medium">Personal verificado</span>
                      </div>

                      <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800">
                        <span className="text-[10px] font-mono uppercase text-slate-400">Estado del Sondeo</span>
                        <div className="text-2xl font-black text-white mt-1 flex items-center gap-2">
                          <span className={`inline-block w-3 h-3 rounded-full ${selectedSurvey.status === 'active' ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'}`} />
                          {selectedSurvey.status === 'active' ? 'Abierta' : selectedSurvey.status === 'deleted' ? 'Eliminada (Archivo)' : 'Concluida'}
                        </div>
                        <span className="text-[11px] text-slate-400">
                          Expira: {selectedSurvey.expires_at ? new Date(selectedSurvey.expires_at).toLocaleDateString() : '—'}
                        </span>
                      </div>

                      <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800">
                        <span className="text-[10px] font-mono uppercase text-slate-400">Visibilidad & Destinatarios</span>
                        <div className="text-sm font-bold text-cyan-300 mt-1 flex items-center gap-1.5">
                          {selectedSurvey.is_visible === false ? (
                            <span className="text-purple-300">Oculta (Desactivada)</span>
                          ) : (
                            <span className="text-emerald-300">Visible (Activada)</span>
                          )}
                        </div>
                        <span className="text-[11px] text-slate-400 block mt-0.5">
                          Dirigida a: {formatAudienceLabel(selectedSurvey)}
                        </span>
                      </div>
                    </div>

                    {/* Estadísticas */}
                    <div className="space-y-4">
                      <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider">Desglose Estadístico por Pregunta</h4>
                      {selectedSurvey.questions.map((q: any, idx: number) => {
                        const avg = selectedSurvey.analytics?.avg_ratings?.[q.id];
                        const breakdown = selectedSurvey.analytics?.choice_breakdown?.[q.id];
                        return (
                          <div key={q.id} className="p-4 rounded-2xl bg-slate-950/40 border border-slate-800 space-y-3">
                            <div className="flex items-center justify-between gap-4">
                              <span className="text-xs font-bold text-white">
                                <span className="text-blue-400 font-mono mr-2">{idx + 1}.</span>
                                {q.title}
                              </span>
                              {avg !== undefined && (
                                <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-xl bg-amber-950/80 text-amber-300 border border-amber-800/80 flex items-center gap-1 shrink-0">
                                  <Star className="w-3.5 h-3.5 fill-amber-300 text-amber-300" />
                                  {avg} / 5.0
                                </span>
                              )}
                            </div>

                            {breakdown && (
                              <div className="space-y-2 pt-1">
                                {Object.entries(breakdown).map(([opt, count]: [string, any]) => {
                                  const total = selectedSurvey.total_responses || 1;
                                  const pct = Math.round((count / total) * 100);
                                  return (
                                    <div key={opt} className="space-y-1">
                                      <div className="flex justify-between text-xs text-slate-300">
                                        <span>{opt}</span>
                                        <span className="font-mono text-slate-400">{count} ({pct}%)</span>
                                      </div>
                                      <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                                        <div className="h-full bg-gradient-to-r from-blue-500 to-cyan-500 rounded-full" style={{ width: `${pct}%` }} />
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Tabla individual de respuestas recibidas */}
                    {selectedSurvey.analytics?.responses_list && selectedSurvey.analytics.responses_list.length > 0 && (
                      <div className="space-y-3">
                        <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                          Detalle Individual de Respuestas ({selectedSurvey.analytics.responses_list.length})
                        </h4>
                        <div className="overflow-x-auto border border-slate-800 rounded-2xl">
                          <table className="w-full text-xs text-left">
                            <thead className="bg-slate-950 text-slate-400 text-[10px] uppercase">
                              <tr>
                                <th className="p-2.5">Colaborador</th>
                                <th className="p-2.5">Rol</th>
                                <th className="p-2.5">Fecha</th>
                                {selectedSurvey.questions.map((q: any, i: number) => (
                                  <th key={q.id} className="p-2.5 max-w-[180px] truncate" title={q.title}>
                                    P{i + 1}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800">
                              {selectedSurvey.analytics.responses_list.map((resp: any, rIdx: number) => (
                                <tr key={rIdx} className="hover:bg-slate-800/30">
                                  <td className="p-2.5 font-semibold text-white">
                                    {resp.user_name}
                                    <span className="block text-[10px] text-slate-500">{resp.user_email}</span>
                                  </td>
                                  <td className="p-2.5 text-slate-400">{resp.user_role}</td>
                                  <td className="p-2.5 text-slate-400 font-mono text-[11px]">
                                    {new Date(resp.submitted_at).toLocaleString('es-VE')}
                                  </td>
                                  {selectedSurvey.questions.map((q: any) => (
                                    <td key={q.id} className="p-2.5 text-slate-200 max-w-[180px] truncate" title={String(resp.answers?.[q.id] ?? '')}>
                                      {resp.answers?.[q.id] ?? '—'}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="p-8 text-center text-slate-500 bg-slate-950/40 rounded-2xl border border-slate-800">
                    No hay encuestas seleccionadas.
                  </div>
                )}
              </div>
            )}

            {/* ══════════ TAB 3: HISTORIAL DE ENCUESTAS Y BITÁCORA ══════════ */}
            {activeTab === 'history' && canManage && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-slate-950/60 border border-slate-800">
                  <div className="flex items-center gap-2 text-xs font-bold">
                    <button
                      onClick={() => setHistoryMode('archive')}
                      className={`px-3 py-1.5 rounded-xl cursor-pointer ${
                        historyMode === 'archive' ? 'bg-amber-500 text-slate-950 font-black' : 'bg-slate-900 text-slate-300'
                      }`}
                    >
                      Archivo de Encuestas ({historySurveys.length})
                    </button>
                    <button
                      onClick={() => setHistoryMode('timeline')}
                      className={`px-3 py-1.5 rounded-xl cursor-pointer ${
                        historyMode === 'timeline' ? 'bg-amber-500 text-slate-950 font-black' : 'bg-slate-900 text-slate-300'
                      }`}
                    >
                      Bitácora de Eventos ({historyEvents.length})
                    </button>
                  </div>

                  {historyMode === 'archive' && (
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2" />
                        <input
                          value={historySearch}
                          onChange={(e) => setHistorySearch(e.target.value)}
                          placeholder="Buscar título o categoría..."
                          className="pl-8 pr-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white w-48"
                        />
                      </div>
                      <select
                        value={historyStatusFilter}
                        onChange={(e) => setHistoryStatusFilter(e.target.value as any)}
                        className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                      >
                        <option value="all">Todos los estados</option>
                        <option value="active">Activas</option>
                        <option value="closed">Cerradas</option>
                        <option value="deleted">Eliminadas</option>
                      </select>
                    </div>
                  )}
                </div>

                {historyMode === 'archive' ? (
                  <div className="space-y-3">
                    {filteredHistorySurveys.length === 0 ? (
                      <div className="p-8 text-center text-slate-500 text-xs border border-slate-800 rounded-2xl">
                        Sin encuestas que coincidan con este filtro.
                      </div>
                    ) : (
                      filteredHistorySurveys.map((s) => (
                        <div
                          key={s.id}
                          className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800 flex flex-wrap items-center justify-between gap-4"
                        >
                          <div className="space-y-1 max-w-xl">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span
                                className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border ${
                                  s.status === 'active'
                                    ? 'bg-emerald-950 text-emerald-300 border-emerald-700'
                                    : s.status === 'deleted'
                                    ? 'bg-rose-950 text-rose-300 border-rose-700'
                                    : 'bg-slate-800 text-slate-300 border-slate-700'
                                }`}
                              >
                                {s.status === 'active' ? 'ABIERTA' : s.status === 'deleted' ? 'ELIMINADA' : 'CERRADA'}
                              </span>
                              {s.status !== 'deleted' && (
                                <span
                                  className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border ${
                                    s.is_visible === false
                                      ? 'bg-purple-950 text-purple-300 border-purple-700'
                                      : 'bg-cyan-950 text-cyan-300 border-cyan-800'
                                  }`}
                                >
                                  {s.is_visible === false ? 'OCULTA' : 'VISIBLE'}
                                </span>
                              )}
                              <span className="text-[11px] text-cyan-400 font-mono">{s.category}</span>
                              <span className="text-[11px] text-slate-500">
                                Creada: {new Date(s.created_at).toLocaleDateString('es-VE')}
                              </span>
                            </div>
                            <h4 className="text-sm font-bold text-white">{s.title}</h4>
                            <p className="text-[11px] text-slate-400">
                              Autor: {s.created_by_name} · Dirigida a: <strong className="text-cyan-300">{formatAudienceLabel(s)}</strong> · {s.questions.length} preguntas ·{' '}
                              <strong className="text-emerald-300">{s.total_responses} respuestas</strong>
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            {s.status !== 'deleted' && (
                              <button
                                onClick={() => handleToggleVisibility(s.id)}
                                className={`px-2.5 py-1.5 rounded-xl border font-semibold flex items-center gap-1 cursor-pointer ${
                                  s.is_visible === false
                                    ? 'bg-emerald-950/60 hover:bg-emerald-900/70 border-emerald-700 text-emerald-300'
                                    : 'bg-purple-950/60 hover:bg-purple-900/70 border-purple-700 text-purple-200'
                                }`}
                              >
                                {s.is_visible === false ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                                {s.is_visible === false ? 'Mostrar' : 'Ocultar'}
                              </button>
                            )}
                            <button
                              onClick={() => handleDownloadCsv(s.id)}
                              className="px-2.5 py-1.5 rounded-xl bg-emerald-700/80 hover:bg-emerald-600 text-white font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" /> CSV
                            </button>
                            <button
                              onClick={() => { setSelectedSurvey(s); setActiveTab('results'); }}
                              className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold flex items-center gap-1 cursor-pointer"
                            >
                              <BarChart3 className="w-3.5 h-3.5" /> Ver
                            </button>
                            <button
                              onClick={() => startEditSurvey(s)}
                              className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-sky-300 font-semibold flex items-center gap-1 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" /> Editar
                            </button>
                            {s.status === 'deleted' ? (
                              <>
                                <button
                                  onClick={() => handleRestoreSurvey(s.id)}
                                  className="px-2.5 py-1.5 rounded-xl bg-amber-600/20 hover:bg-amber-600/30 border border-amber-600/50 text-amber-300 font-semibold flex items-center gap-1 cursor-pointer"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" /> Restaurar
                                </button>
                                <button
                                  onClick={() => handleDeleteSurvey(s, true)}
                                  className="px-2.5 py-1.5 rounded-xl bg-rose-950 hover:bg-rose-900 border border-rose-700 text-rose-200 font-semibold flex items-center gap-1 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" /> Purgar
                                </button>
                              </>
                            ) : (
                              <button
                                onClick={() => handleDeleteSurvey(s, false)}
                                className="px-2.5 py-1.5 rounded-xl bg-rose-950/60 hover:bg-rose-900/70 border border-rose-800 text-rose-300 font-semibold flex items-center gap-1 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" /> Borrar
                              </button>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                ) : (
                  <div className="border border-slate-800 rounded-2xl overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-950 text-slate-400 text-[10px] uppercase">
                        <tr>
                          <th className="p-3">Fecha y Hora</th>
                          <th className="p-3">Evento</th>
                          <th className="p-3">Encuesta</th>
                          <th className="p-3">Responsable</th>
                          <th className="p-3">Detalle</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800">
                        {historyEvents.map((ev) => (
                          <tr key={ev.id} className="hover:bg-slate-800/30">
                            <td className="p-3 font-mono text-[11px] text-slate-400">
                              {new Date(ev.created_at).toLocaleString('es-VE')}
                            </td>
                            <td className="p-3">
                              <span className="px-2 py-0.5 rounded-full bg-slate-800 text-cyan-300 font-mono text-[10px] uppercase">
                                {ev.evento}
                              </span>
                            </td>
                            <td className="p-3 font-bold text-white">{ev.survey_title}</td>
                            <td className="p-3 text-slate-300">{ev.actor_name || ev.actor_email}</td>
                            <td className="p-3 text-slate-400">{ev.detalle}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* ══════════ TAB 4: CREAR / EDITAR ENCUESTA ══════════ */}
            {activeTab === 'create' && canManage && (
              <form onSubmit={handleSaveSurveyForm} className="max-w-2xl mx-auto space-y-5">
                <div className="p-4 rounded-2xl bg-cyan-950/30 border border-cyan-800/60 flex items-center justify-between gap-3 text-xs text-cyan-300">
                  <div className="flex items-center gap-3">
                    <Sparkles className="w-5 h-5 text-cyan-400 shrink-0" />
                    <span>
                      {editingSurveyId
                        ? 'Modo edición: actualiza el título, vigencia o preguntas de esta encuesta manteniendo sus respuestas previas.'
                        : 'Las encuestas creadas se publican en Supabase y emiten notificación institucional al personal.'}
                    </span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1">
                    Título de la Encuesta *
                  </label>
                  <input
                    type="text"
                    required
                    value={surveyForm.title}
                    onChange={(e) => setSurveyForm({ ...surveyForm, title: e.target.value })}
                    placeholder="Ej. Sondeo de Satisfacción con Terminales Telefónicos — Turno Tarde"
                    className="w-full px-4 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1">Categoría</label>
                    <select
                      value={surveyForm.category}
                      onChange={(e) => setSurveyForm({ ...surveyForm, category: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white"
                    >
                      <option value="Clima Laboral & Puesto">Clima Laboral & Puesto</option>
                      <option value="Telefonía & Discador">Telefonía & Discador Briana</option>
                      <option value="Asistencia & Seguridad">Asistencia & Seguridad Asys</option>
                      <option value="Gestión & Analítica">Gestión & Analítica Oriana</option>
                      <option value="Capacitación & Rendición">Capacitación & JADE Planificación</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1">
                      Días de Vigencia
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={180}
                      value={surveyForm.expires_days}
                      onChange={(e) => setSurveyForm({ ...surveyForm, expires_days: Number(e.target.value) })}
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1">
                    Descripción / Instrucciones
                  </label>
                  <textarea
                    rows={2}
                    value={surveyForm.description}
                    onChange={(e) => setSurveyForm({ ...surveyForm, description: e.target.value })}
                    placeholder="Explique el objetivo del sondeo..."
                    className="w-full p-3 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500"
                  />
                </div>

                {/* Visibilidad y Segmentación de Destinatarios */}
                <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5">
                        {surveyForm.is_visible ? <Eye className="w-4 h-4 text-emerald-400" /> : <EyeOff className="w-4 h-4 text-purple-400" />}
                        Visibilidad para el personal
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Controla si los destinatarios ven la encuesta ahora mismo o queda oculta hasta que decidas mostrarla.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSurveyForm({ ...surveyForm, is_visible: !surveyForm.is_visible })}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold border flex items-center gap-2 transition-all cursor-pointer ${
                        surveyForm.is_visible
                          ? 'bg-emerald-950/70 border-emerald-600/80 text-emerald-300'
                          : 'bg-purple-950/70 border-purple-600/80 text-purple-200'
                      }`}
                    >
                      {surveyForm.is_visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      <span>{surveyForm.is_visible ? 'Visible (Activada)' : 'Oculta (Desactivada)'}</span>
                    </button>
                  </div>

                  <div className="pt-3 border-t border-slate-800/80 space-y-3">
                    <label className="block text-xs font-bold text-slate-200 uppercase tracking-wider">
                      ¿A quién va dirigida esta encuesta?
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {[
                        { key: 'all', label: 'Todo el personal' },
                        { key: 'roles', label: 'Roles específicos' },
                        { key: 'users', label: 'Usuarios específicos' },
                      ].map((opt) => (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => setSurveyForm({ ...surveyForm, target_audience: opt.key })}
                          className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                            surveyForm.target_audience === opt.key
                              ? 'bg-cyan-600/20 border-cyan-500 text-cyan-200'
                              : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    {surveyForm.target_audience === 'roles' && (
                      <div className="space-y-2 pt-1">
                        <p className="text-[11px] text-slate-400">
                          Selecciona los roles que podrán ver y responder esta encuesta:
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {SURVEY_ROLE_OPTIONS.map((role) => {
                            const active = (surveyForm.target_roles || []).includes(role.key);
                            return (
                              <button
                                key={role.key}
                                type="button"
                                onClick={() => toggleTargetRole(role.key)}
                                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                                  active
                                    ? 'bg-blue-600 border-blue-500 text-white shadow-sm'
                                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
                                }`}
                              >
                                {active ? '✓ ' : ''}
                                {role.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {surveyForm.target_audience === 'users' && (
                      <div className="space-y-2 pt-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[11px] text-slate-400">
                            Seleccionados: <strong className="text-cyan-300">{(surveyForm.target_emails || []).length}</strong> usuario(s)
                          </p>
                          <input
                            type="text"
                            value={userSearch}
                            onChange={(e) => setUserSearch(e.target.value)}
                            placeholder="Filtrar nombre o correo..."
                            className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-[11px] text-white w-52"
                          />
                        </div>

                        {(surveyForm.target_emails || []).length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {(surveyForm.target_emails || []).map((em: string) => (
                              <span
                                key={em}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-cyan-950 border border-cyan-700/70 text-[11px] text-cyan-200"
                              >
                                {em}
                                <button
                                  type="button"
                                  onClick={() => toggleTargetEmail(em)}
                                  className="hover:text-rose-300 cursor-pointer"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </span>
                            ))}
                          </div>
                        )}

                        <div className="max-h-40 overflow-y-auto rounded-xl bg-slate-900 border border-slate-800 divide-y divide-slate-800/70">
                          {directoryUsers
                            .filter((u) => {
                              const q = userSearch.trim().toLowerCase();
                              if (!q) return true;
                              return (
                                u.full_name.toLowerCase().includes(q) ||
                                u.email.toLowerCase().includes(q) ||
                                u.role_name.toLowerCase().includes(q)
                              );
                            })
                            .map((u) => {
                              const checked = (surveyForm.target_emails || []).includes(u.email);
                              return (
                                <label
                                  key={u.email}
                                  className="flex items-center justify-between px-3 py-2 text-xs hover:bg-slate-800/50 cursor-pointer"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => toggleTargetEmail(u.email)}
                                      className="rounded border-slate-600"
                                    />
                                    <span className="text-slate-200 font-medium truncate">{u.full_name}</span>
                                    <span className="text-[11px] text-slate-500 truncate">({u.email})</span>
                                  </div>
                                  <span className="text-[10px] font-mono text-slate-400 shrink-0 ml-2">{u.role_name}</span>
                                </label>
                              );
                            })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-3 pt-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                      Preguntas del Sondeo ({surveyForm.questions.length})
                    </label>
                    <div className="flex items-center gap-1.5 text-xs">
                      <button
                        type="button"
                        onClick={() => addQuestion('rating')}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Star className="w-3 h-3" /> + Escala (1-5)
                      </button>
                      <button
                        type="button"
                        onClick={() => addQuestion('choice')}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-blue-300 font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <ClipboardList className="w-3 h-3" /> + Opciones
                      </button>
                      <button
                        type="button"
                        onClick={() => addQuestion('text')}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <MessageSquare className="w-3 h-3" /> + Abierta
                      </button>
                    </div>
                  </div>

                  <div className="space-y-3">
                    {surveyForm.questions.map((q: any, idx: number) => (
                      <div key={q.id || idx} className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-mono text-cyan-400 font-bold">
                            #{idx + 1} [{q.type === 'rating' ? 'Escala 1-5' : q.type === 'choice' ? 'Selección Múltiple' : 'Texto Libre'}]
                          </span>
                          {surveyForm.questions.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeQuestion(idx)}
                              className="p-1 text-slate-500 hover:text-rose-400 rounded-lg cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <input
                          type="text"
                          required
                          value={q.title}
                          onChange={(e) => {
                            const updated = [...surveyForm.questions];
                            updated[idx] = { ...updated[idx], title: e.target.value };
                            setSurveyForm({ ...surveyForm, questions: updated });
                          }}
                          placeholder="Redacte la pregunta..."
                          className="w-full px-3 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white"
                        />

                        {q.type === 'choice' && (
                          <div className="space-y-1.5 pl-2 pt-1">
                            <span className="text-[10px] text-slate-400 font-mono">Opciones separadas por coma:</span>
                            <input
                              type="text"
                              value={(q.options || []).join(', ')}
                              onChange={(e) => {
                                const updated = [...surveyForm.questions];
                                updated[idx] = {
                                  ...updated[idx],
                                  options: e.target.value.split(',').map((s) => s.trim()).filter(Boolean),
                                };
                                setSurveyForm({ ...surveyForm, questions: updated });
                              }}
                              className="w-full px-3 py-1 bg-slate-900 border border-slate-700 rounded-lg text-[11px] text-slate-300"
                            />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="pt-3 flex items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => { setEditingSurveyId(null); setActiveTab('available'); }}
                    className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-bold shadow-md disabled:opacity-50 cursor-pointer"
                  >
                    {submitting ? 'Guardando...' : editingSurveyId ? 'Guardar Cambios de Encuesta' : 'Publicar Encuesta para el Personal'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
