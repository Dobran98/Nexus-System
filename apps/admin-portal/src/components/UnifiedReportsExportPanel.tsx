'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CheckSquare,
  Clock,
  Download,
  FileSpreadsheet,
  FileWarning,
  Filter,
  RefreshCw,
  Square,
  Users,
} from 'lucide-react';
import { downloadXlsxWorkbook } from '@/lib/excelExport';

export type ExportSectionTab = 'nomina' | 'asistencia' | 'horas' | 'justificantes';

type RoleGroupKey =
  | 'operadores'
  | 'supervisores'
  | 'coordinadores'
  | 'coord_general'
  | 'admins'
  | 'transitorios';

const ROLE_GROUPS: Array<{ key: RoleGroupKey; label: string; desc: string; color: string }> = [
  { key: 'operadores', label: 'Operadores / Analistas', desc: 'Personal operativo en sala', color: 'emerald' },
  { key: 'supervisores', label: 'Supervisores', desc: 'Supervisión de sala', color: 'amber' },
  { key: 'coordinadores', label: 'Coordinadores', desc: 'Coordinación de área', color: 'teal' },
  { key: 'coord_general', label: 'Coord. General', desc: 'Coordinación general', color: 'indigo' },
  { key: 'admins', label: 'Administradores (Admin)', desc: 'Gestión de plataforma', color: 'blue' },
  { key: 'transitorios', label: 'Transitorios / Visitantes', desc: 'Solo nómina (sin sala)', color: 'cyan' },
];

const TURNO_OPTIONS = ['TODOS', 'Mañana', 'Tarde', 'Mixto', 'COMPLETO'] as const;

function getTodayVetYmd(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Caracas',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function classifyUserRoleGroup(u: any): RoleGroupKey | 'hidden' {
  const role = String(u.role_name || '').toLowerCase();
  const sub = String(u.sub_rol || '').toLowerCase();
  const email = String(u.email || '').toLowerCase();
  if (
    role === 'superadmin' ||
    role === 'fundador_dev' ||
    sub.includes('superadmin') ||
    sub.includes('fundador') ||
    email.includes('brando') ||
    email.includes('bralez') ||
    email.includes('dobran')
  ) {
    return 'hidden';
  }
  if (role === 'transitorio' || sub.includes('transitorio') || sub.includes('visitante') || sub.includes('transeunte')) {
    return 'transitorios';
  }
  if (role === 'admin' || role === 'module_admin') return 'admins';
  if (role === 'coordinador_general' || sub.includes('coordinador general')) return 'coord_general';
  if (role === 'coordinador' || sub.includes('coordinador')) return 'coordinadores';
  if (role === 'supervisor' || sub.includes('supervisor')) return 'supervisores';
  return 'operadores';
}

function getFriendlyRoleLabel(roleName: string): string {
  const map: Record<string, string> = {
    admin: 'Admin',
    module_admin: 'Admin',
    coordinador_general: 'Coordinador General',
    coordinador: 'Coordinador',
    supervisor: 'Supervisor',
    analista_operador: 'Analista - Operador',
    multi_operator: 'Analista - Operador',
    data_analyst: 'Analista - Operador',
    auditor: 'Auditor',
    transitorio: 'Visitante / Transitorio',
  };
  return map[String(roleName || '').toLowerCase()] || roleName || 'Analista - Operador';
}

function matchesTurnoFilter(rawTurno: any, selected: string): boolean {
  if (selected === 'TODOS') return true;
  const norm = String(rawTurno || '').trim().toLowerCase();
  const sel = selected.toLowerCase();
  if (sel === 'mañana') return norm.includes('mañ') || norm.includes('man') || norm.includes('diurn');
  if (sel === 'tarde') return norm.includes('tard');
  if (sel === 'mixto') return norm.includes('mix');
  if (sel === 'completo') return norm.includes('comp');
  return norm === sel;
}

interface UnifiedReportsExportPanelProps {
  initialTab?: ExportSectionTab;
  onFeedback?: (fb: { type: 'success' | 'error'; text: string }) => void;
}

export function UnifiedReportsExportPanel({
  initialTab = 'nomina',
  onFeedback,
}: UnifiedReportsExportPanelProps) {
  const [section, setSection] = useState<ExportSectionTab>(initialTab);
  const [localMsg, setLocalMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Estado Nómina
  const [nominaUsers, setNominaUsers] = useState<any[]>([]);
  const [loadingNomina, setLoadingNomina] = useState(false);
  const [selectedGroups, setSelectedGroups] = useState<Record<RoleGroupKey, boolean>>({
    operadores: true,
    supervisores: true,
    coordinadores: true,
    coord_general: true,
    admins: true,
    transitorios: true,
  });
  const [nominaTurno, setNominaTurno] = useState<string>('TODOS');
  const [exportingNomina, setExportingNomina] = useState(false);

  // Estado Período compartido (Asistencia & Horas)
  const [periodMode, setPeriodMode] = useState<'day' | 'week' | 'month' | 'range'>('day');
  const [dayDate, setDayDate] = useState<string>(() => getTodayVetYmd());
  const [startDate, setStartDate] = useState<string>(() => getTodayVetYmd());
  const [endDate, setEndDate] = useState<string>(() => getTodayVetYmd());
  const [reportTurnoFilter, setReportTurnoFilter] = useState<string>('TODOS');
  const [exportingAsistencia, setExportingAsistencia] = useState(false);
  const [exportingHoras, setExportingHoras] = useState(false);
  const [exportingJustif, setExportingJustif] = useState(false);

  useEffect(() => {
    setSection(initialTab);
  }, [initialTab]);

  const notify = (type: 'success' | 'error', text: string) => {
    setLocalMsg({ type, text });
    onFeedback?.({ type, text });
  };

  const loadNominaDirectory = async () => {
    setLoadingNomina(true);
    try {
      const res = await fetch('/api/admin/users?mode=nomina&status=active');
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'No se pudo cargar el listado de nómina.');
      }
      const list = (data.users || []).filter(
        (u: any) => u.is_active !== false && classifyUserRoleGroup(u) !== 'hidden'
      );
      setNominaUsers(list);
    } catch (err: any) {
      notify('error', err?.message || 'Error cargando nómina.');
    } finally {
      setLoadingNomina(false);
    }
  };

  useEffect(() => {
    loadNominaDirectory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const groupCounts = useMemo(() => {
    const c: Record<RoleGroupKey, number> = {
      operadores: 0,
      supervisores: 0,
      coordinadores: 0,
      coord_general: 0,
      admins: 0,
      transitorios: 0,
    };
    nominaUsers.forEach((u) => {
      const g = classifyUserRoleGroup(u);
      if (g !== 'hidden') c[g]++;
    });
    return c;
  }, [nominaUsers]);

  const filteredNominaUsers = useMemo(() => {
    return nominaUsers.filter((u) => {
      const g = classifyUserRoleGroup(u);
      if (g === 'hidden' || !selectedGroups[g]) return false;
      if (!matchesTurnoFilter(u.turno, nominaTurno)) return false;
      return true;
    });
  }, [nominaUsers, selectedGroups, nominaTurno]);

  const applyNominaPreset = (preset: 'completa' | 'en_sala' | 'solo_operadores' | 'solo_transitorios') => {
    if (preset === 'completa') {
      setSelectedGroups({
        operadores: true,
        supervisores: true,
        coordinadores: true,
        coord_general: true,
        admins: true,
        transitorios: true,
      });
    } else if (preset === 'en_sala') {
      setSelectedGroups({
        operadores: true,
        supervisores: true,
        coordinadores: true,
        coord_general: true,
        admins: true,
        transitorios: false,
      });
    } else if (preset === 'solo_operadores') {
      setSelectedGroups({
        operadores: true,
        supervisores: false,
        coordinadores: false,
        coord_general: false,
        admins: false,
        transitorios: false,
      });
    } else {
      setSelectedGroups({
        operadores: false,
        supervisores: false,
        coordinadores: false,
        coord_general: false,
        admins: false,
        transitorios: true,
      });
    }
  };

  const toggleGroup = (key: RoleGroupKey) => {
    setSelectedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const resolveRange = (): { start: string; end: string; label: string } => {
    const today = getTodayVetYmd();
    if (periodMode === 'day') {
      const target = dayDate || today;
      return { start: target, end: target, label: target };
    }
    if (periodMode === 'week') {
      const base = new Date(`${today}T12:00:00Z`);
      const dow = base.getUTCDay();
      const diff = dow === 0 ? 6 : dow - 1;
      const monday = new Date(base);
      monday.setUTCDate(base.getUTCDate() - diff);
      const start = monday.toISOString().slice(0, 10);
      return { start, end: today, label: `Semana_${start}_a_${today}` };
    }
    if (periodMode === 'month') {
      const start = `${today.slice(0, 7)}-01`;
      return { start, end: today, label: `Mes_${today.slice(0, 7)}` };
    }
    const s = startDate || today;
    const e = endDate || s;
    return { start: s <= e ? s : e, end: s <= e ? e : s, label: `${s}_a_${e}` };
  };

  // 1. Descargar Nómina personalizada (.xlsx)
  const handleDownloadNomina = () => {
    if (filteredNominaUsers.length === 0) {
      notify('error', 'No hay colaboradores que coincidan con los filtros seleccionados.');
      return;
    }
    setExportingNomina(true);
    try {
      const rows = filteredNominaUsers
        .sort((a, b) => String(a.full_name || '').localeCompare(String(b.full_name || '')))
        .map((u) => {
          const areasArr = Array.isArray(u.areas_ids)
            ? u.areas_ids.join(', ')
            : typeof u.areas_ids === 'string'
              ? u.areas_ids
              : 'Todas';
          const grp = classifyUserRoleGroup(u);
          return {
            full_name: u.full_name || 'Sin nombre',
            document_id: u.document_id || 'N/A',
            email: u.email || '',
            legacy_username: u.legacy_username || '',
            role: getFriendlyRoleLabel(u.role_name),
            sub_rol: u.sub_rol || 'Analista - Operador',
            turno: u.turno || 'Mañana',
            institucion: u.institucion || 'Sede Central',
            espacio_laboral: grp === 'transitorios' ? 'Solo Nómina (Transitorio)' : (u.espacio_laboral || 'Esequibo'),
            areas: areasArr,
            extension: u.extension || 'N/A',
            phone_number: u.phone_number || 'N/A',
            address: u.address || 'N/A',
            estado: 'Activo',
            created_at: u.created_at
              ? new Date(u.created_at).toLocaleDateString('es-VE', { timeZone: 'America/Caracas' })
              : 'N/A',
          };
        });

      const today = getTodayVetYmd();
      downloadXlsxWorkbook(`Nomina_Personal_Nexus_${today}.xlsx`, [
        {
          name: 'Nómina Seleccionada',
          columns: [
            { key: 'full_name', header: 'Nombre Completo', width: 28 },
            { key: 'document_id', header: 'Cédula / Documento', width: 18 },
            { key: 'email', header: 'Correo Corporativo', width: 28 },
            { key: 'legacy_username', header: 'Usuario', width: 16 },
            { key: 'role', header: 'Rol Nexus', width: 22 },
            { key: 'sub_rol', header: 'Cargo / Sub-Rol', width: 24 },
            { key: 'turno', header: 'Turno (Mañ/Tard/Mix/Comp)', width: 22 },
            { key: 'institucion', header: 'Institución (Procedencia)', width: 28 },
            { key: 'espacio_laboral', header: 'Área de Trabajo (Esequibo / VP)', width: 28 },
            { key: 'areas', header: 'Salas / Áreas Autorizadas', width: 24 },
            { key: 'extension', header: 'Extensión', width: 12 },
            { key: 'phone_number', header: 'Teléfono', width: 16 },
            { key: 'address', header: 'Dirección', width: 26 },
            { key: 'estado', header: 'Estado', width: 12 },
            { key: 'created_at', header: 'Fecha Registro', width: 16 },
          ],
          rows,
        },
      ]);

      notify('success', `Nómina descargada (${rows.length} colaboradores activos según tu selección).`);
    } catch (err: any) {
      notify('error', err?.message || 'Error generando el archivo de nómina.');
    } finally {
      setExportingNomina(false);
    }
  };

  // 2. Descargar Asistencia Diaria / Rango (.xlsx — 3 hojas)
  const handleDownloadAsistencia = async () => {
    setExportingAsistencia(true);
    try {
      const { start, end, label } = resolveRange();
      const res = await fetch('/api/asys/getCompleteAttendanceReport', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify([start, end]),
      });
      const rawRows = await res.json();
      if (!res.ok || !Array.isArray(rawRows)) {
        throw new Error(rawRows?.error || 'No se pudo obtener el reporte de asistencia.');
      }

      const reportRows = rawRows.filter((r: any) => matchesTurnoFilter(r.turno, reportTurnoFilter));
      if (reportRows.length === 0) {
        notify('error', `No se encontraron registros de asistencia entre ${start} y ${end} para ese filtro.`);
        return;
      }

      const summaryMap: Record<
        string,
        {
          name: string;
          institucion: string;
          turno: string;
          presentes: number;
          ausentes: number;
          retardos: number;
          sinSalida: number;
          enTurno: number;
          totalDias: number;
          horasTrabajadas: number;
          horasHabiles: number;
          weeklyVenues: Map<string, string>;
        }
      > = {};

      const weeklyMatrixMap: Record<
        string,
        {
          semanaInicio: string;
          semana: string;
          name: string;
          institucion: string;
          turno: string;
          sedeSemanal: string;
          horarioSemanal: string;
          presentes: number;
          ausentes: number;
          retardos: number;
          sinSalida: number;
        }
      > = {};

      reportRows.forEach((r: any) => {
        const key = String(r.name || 'Operador');
        const semKey = String(r.semanaInicio || r.date || '');
        const semLabel = String(r.semana || semKey);
        const sedeLbl = String(r.sedeSemanal || 'Esequibo');
        const horLbl = String(r.horarioSemanal || '09:00 - 16:00');
        const instLbl = String(r.institucion || 'Sede Central');
        const turnoLbl = String(r.turno || 'Mañana');

        if (!summaryMap[key]) {
          summaryMap[key] = {
            name: key,
            institucion: instLbl,
            turno: turnoLbl,
            presentes: 0,
            ausentes: 0,
            retardos: 0,
            sinSalida: 0,
            enTurno: 0,
            totalDias: 0,
            horasTrabajadas: 0,
            horasHabiles: 0,
            weeklyVenues: new Map<string, string>(),
          };
        }
        summaryMap[key].totalDias++;
        summaryMap[key].horasTrabajadas += Number(r.horasTrabajadasDia || 0);
        summaryMap[key].horasHabiles += Number(r.horasHabilesDia || 7);
        if (semLabel) summaryMap[key].weeklyVenues.set(semLabel, sedeLbl);

        const wmKey = `${semKey}__${key}`;
        if (!weeklyMatrixMap[wmKey]) {
          weeklyMatrixMap[wmKey] = {
            semanaInicio: semKey,
            semana: semLabel,
            name: key,
            institucion: instLbl,
            turno: turnoLbl,
            sedeSemanal: sedeLbl,
            horarioSemanal: horLbl,
            presentes: 0,
            ausentes: 0,
            retardos: 0,
            sinSalida: 0,
          };
        }

        const st = String(r.status || '');
        const com = String(r.comentarios || '').toLowerCase();
        if (com.includes('retardo')) {
          summaryMap[key].retardos++;
          weeklyMatrixMap[wmKey].retardos++;
        }
        if (st.startsWith('Sin Salida')) {
          summaryMap[key].presentes++;
          summaryMap[key].sinSalida++;
          weeklyMatrixMap[wmKey].presentes++;
          weeklyMatrixMap[wmKey].sinSalida++;
        } else if (st.startsWith('Presente')) {
          summaryMap[key].presentes++;
          weeklyMatrixMap[wmKey].presentes++;
          if (st.includes('En turno') || (r.horaEntrada && !r.horaSalida)) {
            summaryMap[key].enTurno++;
          }
        } else if (st === 'Ausente') {
          summaryMap[key].ausentes++;
          weeklyMatrixMap[wmKey].ausentes++;
        }
      });

      const summaryRows = Object.values(summaryMap)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((s) => ({
          name: s.name,
          institucion: s.institucion,
          turno: s.turno,
          sedesPorSemana: Array.from(s.weeklyVenues.entries())
            .map(([sem, sede]) => `${sem}: ${sede}`)
            .join(' | '),
          presentes: s.presentes,
          ausentes: s.ausentes,
          retardos: s.retardos,
          sinSalida: s.sinSalida,
          horasTrabajadas: Number(s.horasTrabajadas.toFixed(2)),
          horasHabiles: Number(s.horasHabiles.toFixed(2)),
          efectividad:
            s.horasHabiles > 0
              ? `${Math.min(100, Math.round((s.horasTrabajadas / s.horasHabiles) * 100))}%`
              : '0%',
          pct: s.totalDias > 0 ? `${Math.round((s.presentes / s.totalDias) * 100)}%` : '0%',
        }));

      const weeklyMatrixRows = Object.values(weeklyMatrixMap).sort(
        (a, b) => a.semanaInicio.localeCompare(b.semanaInicio) || a.name.localeCompare(b.name)
      );

      downloadXlsxWorkbook(`Asistencia_ASYS_${label}.xlsx`, [
        {
          name: 'Asistencia Detallada',
          columns: [
            { key: 'date', header: 'Fecha', width: 13 },
            { key: 'horaEntrada', header: 'Hora Entrada (24h)', width: 18 },
            { key: 'horaSalida', header: 'Hora Salida (24h)', width: 18 },
            { key: 'semana', header: 'Semana', width: 25 },
            { key: 'name', header: 'Operador / Analista', width: 28 },
            { key: 'institucion', header: 'Institución (Procedencia)', width: 28 },
            { key: 'turno', header: 'Turno', width: 14 },
            { key: 'sedeSemanal', header: 'Área de Trabajo (Esequibo / VP)', width: 24 },
            { key: 'horarioSemanal', header: 'Horario Oficial', width: 15 },
            { key: 'horasTrabajadasDia', header: 'Horas Reg.', width: 12 },
            { key: 'horasHabilesDia', header: 'Horas Hábiles', width: 14 },
            { key: 'efectividadDia', header: 'Efectividad', width: 13 },
            { key: 'status', header: 'Estado', width: 22 },
            { key: 'comentarios', header: 'Observación / Área / Incidencias', width: 42 },
          ],
          rows: reportRows,
        },
        {
          name: 'Ubicación por Semana',
          columns: [
            { key: 'semana', header: 'Semana', width: 26 },
            { key: 'name', header: 'Operador / Analista', width: 28 },
            { key: 'institucion', header: 'Institución (Procedencia)', width: 28 },
            { key: 'turno', header: 'Turno', width: 14 },
            { key: 'sedeSemanal', header: 'Área de Trabajo (Esequibo / VP)', width: 26 },
            { key: 'horarioSemanal', header: 'Horario Oficial', width: 16 },
            { key: 'presentes', header: 'Días Presente', width: 14 },
            { key: 'ausentes', header: 'Días Ausente', width: 14 },
            { key: 'retardos', header: 'Retardos', width: 12 },
            { key: 'sinSalida', header: 'Sin Salida', width: 14 },
          ],
          rows: weeklyMatrixRows,
        },
        {
          name: 'Resumen por Operador',
          columns: [
            { key: 'name', header: 'Operador / Analista', width: 28 },
            { key: 'institucion', header: 'Institución (Procedencia)', width: 28 },
            { key: 'turno', header: 'Turno', width: 14 },
            { key: 'sedesPorSemana', header: 'Área por Semana (Esequibo / VP)', width: 44 },
            { key: 'presentes', header: 'Días Presente', width: 14 },
            { key: 'ausentes', header: 'Días Ausente', width: 14 },
            { key: 'retardos', header: 'Retardos', width: 12 },
            { key: 'sinSalida', header: 'Sin Salida', width: 13 },
            { key: 'horasTrabajadas', header: 'Horas Trabajadas', width: 16 },
            { key: 'horasHabiles', header: 'Horas Hábiles', width: 15 },
            { key: 'efectividad', header: '% Efectividad Horaria', width: 20 },
            { key: 'pct', header: '% Asistencia', width: 14 },
          ],
          rows: summaryRows,
        },
      ]);

      notify('success', `Asistencia descargada (${start} al ${end} · ${reportRows.length} registros · 3 hojas).`);
    } catch (err: any) {
      notify('error', err?.message || 'Error exportando asistencia.');
    } finally {
      setExportingAsistencia(false);
    }
  };

  // 3. Descargar Reporte de Horas y Efectividad (.xlsx)
  const handleDownloadHoras = async () => {
    setExportingHoras(true);
    try {
      const { start, end, label } = resolveRange();
      const res = await fetch('/api/asys/calculateHoursWorkedReport', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify([start, end]),
      });
      const rawRows = await res.json();
      if (!res.ok || !Array.isArray(rawRows)) {
        throw new Error(rawRows?.error || 'No se pudo calcular el reporte de horas.');
      }

      const filtered = rawRows
        .filter((r: any) => matchesTurnoFilter(r.turno, reportTurnoFilter))
        .sort((a: any, b: any) => String(a.name || '').localeCompare(String(b.name || '')));

      if (filtered.length === 0) {
        notify('error', `No hay registros de horas trabajadas entre ${start} y ${end} para ese filtro.`);
        return;
      }

      downloadXlsxWorkbook(`Horas_y_Efectividad_ASYS_${label}.xlsx`, [
        {
          name: 'Horas y Efectividad',
          columns: [
            { key: 'name', header: 'Operador / Analista', width: 28 },
            { key: 'institucion', header: 'Institución (Procedencia)', width: 28 },
            { key: 'turno', header: 'Turno (Mañ/Tard/Mix/Comp)', width: 22 },
            { key: 'areaTrabajo', header: 'Área de Trabajo (Esequibo / VP)', width: 28 },
            { key: 'daysWorked', header: 'Días Trabajados', width: 16 },
            { key: 'absentDaysCount', header: 'Días Ausente', width: 14 },
            { key: 'retardosCount', header: 'Retardos', width: 12 },
            { key: 'sinSalidaCount', header: 'Sin Salida', width: 13 },
            { key: 'totalHours', header: 'Horas Trabajadas', width: 18 },
            { key: 'horasHabilesEsperadas', header: 'Horas Hábiles Esperadas', width: 22 },
            { key: 'efectividadPct', header: '% Efectividad Horaria', width: 20 },
          ],
          rows: filtered,
        },
      ]);

      notify('success', `Reporte de horas y efectividad descargado (${start} al ${end} · ${filtered.length} operadores).`);
    } catch (err: any) {
      notify('error', err?.message || 'Error exportando reporte de horas.');
    } finally {
      setExportingHoras(false);
    }
  };

  // 4. Descargar Justificantes & Cierres Nocturnos (.xlsx)
  const handleDownloadJustificantes = async () => {
    setExportingJustif(true);
    try {
      const res = await fetch('/api/asys/weekly-schedule');
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'No se pudieron obtener los justificantes.');
      }
      const rows = Array.isArray(data.justifications) ? data.justifications : [];
      if (rows.length === 0) {
        notify('error', 'No hay salidas anticipadas ni cierres nocturnos en los últimos 30 días.');
        return;
      }
      const today = getTodayVetYmd();
      downloadXlsxWorkbook(`Justificantes_y_Cierres_ASYS_${today}.xlsx`, [
        {
          name: 'Salidas Anticipadas y Cierres',
          columns: [
            { key: 'fecha', header: 'Fecha', width: 13 },
            { key: 'hora', header: 'Hora (24h)', width: 14 },
            { key: 'nombre', header: 'Colaborador', width: 28 },
            { key: 'institucion', header: 'Institución (Procedencia)', width: 28 },
            { key: 'turno', header: 'Turno', width: 14 },
            { key: 'tipo', header: 'Tipo Registro', width: 18 },
            { key: 'estado', header: 'Estado Marcaje', width: 28 },
            { key: 'justificacion_estado', header: 'Estado Revisión', width: 18 },
            { key: 'notas', header: 'Motivo / Justificante', width: 45 },
            { key: 'justificacion_revisada_por', header: 'Revisado Por', width: 22 },
            { key: 'justificacion_observacion', header: 'Observación Coord.', width: 32 },
          ],
          rows,
        },
      ]);
      notify('success', `Justificantes y cierres descargados (${rows.length} registros).`);
    } catch (err: any) {
      notify('error', err?.message || 'Error exportando justificantes.');
    } finally {
      setExportingJustif(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Sub-navegación de los 4 reportes idénticos en Nexus /users y ASYS */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {(
          [
            { id: 'nomina', label: 'Nómina de Personal', icon: Users, activeCls: 'bg-emerald-600 text-white border-emerald-400' },
            { id: 'asistencia', label: 'Asistencia Diaria', icon: Calendar, activeCls: 'bg-sky-600 text-white border-sky-400' },
            { id: 'horas', label: 'Horas y Efectividad', icon: Clock, activeCls: 'bg-violet-600 text-white border-violet-400' },
            { id: 'justificantes', label: 'Justificantes / Cierres', icon: FileWarning, activeCls: 'bg-amber-600 text-white border-amber-400' },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setSection(item.id);
                setLocalMsg(null);
              }}
              className={`px-3 py-2.5 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                active
                  ? `${item.activeCls} shadow-lg`
                  : 'bg-slate-950/70 border-slate-800 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </div>

      {localMsg && (
        <div
          className={`px-4 py-2.5 rounded-xl text-xs font-medium border ${
            localMsg.type === 'success'
              ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-200'
              : 'bg-rose-950/60 border-rose-700/60 text-rose-200'
          }`}
        >
          {localMsg.text}
        </div>
      )}

      {/* ── 1. NÓMINA CON BOTONES DE INCLUSIÓN / EXCLUSIÓN POR ROL Y TURNO ── */}
      {section === 'nomina' && (
        <div className="p-4 sm:p-5 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                Descargar Nómina Configurable (.xlsx)
              </h4>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Elige exactamente qué roles y turnos incluir o excluir (Superadmin, Fundador y suspendidos se excluyen siempre).
              </p>
            </div>
            <button
              type="button"
              onClick={loadNominaDirectory}
              disabled={loadingNomina}
              className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 hover:text-white text-[11px] flex items-center gap-1"
            >
              <RefreshCw className={`w-3 h-3 ${loadingNomina ? 'animate-spin' : ''}`} />
              Actualizar
            </button>
          </div>

          {/* Presets rápidos de 1 clic */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-slate-400 font-semibold flex items-center gap-1">
              <Filter className="w-3.5 h-3.5" /> Presets:
            </span>
            <button
              type="button"
              onClick={() => applyNominaPreset('completa')}
              className="px-2.5 py-1 rounded-lg bg-emerald-950/80 border border-emerald-700/60 hover:bg-emerald-900 text-emerald-200 text-[11px] font-semibold"
            >
              Nómina Completa (Incl. Transitorios)
            </button>
            <button
              type="button"
              onClick={() => applyNominaPreset('en_sala')}
              className="px-2.5 py-1 rounded-lg bg-sky-950/80 border border-sky-700/60 hover:bg-sky-900 text-sky-200 text-[11px] font-semibold"
            >
              Solo Personal en Sala (Sin Transitorios)
            </button>
            <button
              type="button"
              onClick={() => applyNominaPreset('solo_operadores')}
              className="px-2.5 py-1 rounded-lg bg-violet-950/80 border border-violet-700/60 hover:bg-violet-900 text-violet-200 text-[11px] font-semibold"
            >
              Solo Operadores / Analistas
            </button>
            <button
              type="button"
              onClick={() => applyNominaPreset('solo_transitorios')}
              className="px-2.5 py-1 rounded-lg bg-cyan-950/80 border border-cyan-700/60 hover:bg-cyan-900 text-cyan-200 text-[11px] font-semibold"
            >
              Solo Transitorios / Visitantes
            </button>
          </div>

          {/* Botones toggle incluir / excluir por grupo de rol */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {ROLE_GROUPS.map((g) => {
              const checked = selectedGroups[g.key];
              return (
                <button
                  key={g.key}
                  type="button"
                  onClick={() => toggleGroup(g.key)}
                  className={`p-3 rounded-xl border text-left flex items-center justify-between gap-2 transition-all cursor-pointer ${
                    checked
                      ? 'bg-emerald-950/40 border-emerald-500/70 text-white shadow'
                      : 'bg-slate-900/60 border-slate-800 text-slate-400 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    {checked ? (
                      <CheckSquare className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <Square className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-bold truncate">{g.label}</div>
                      <div className="text-[10px] text-slate-400 truncate">{g.desc}</div>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-mono font-bold bg-slate-950 border border-slate-800 text-slate-200">
                    {groupCounts[g.key]}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Filtro por Turno */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-400 font-semibold mr-1">Turno:</span>
              {TURNO_OPTIONS.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setNominaTurno(t)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all ${
                    nominaTurno === t
                      ? 'bg-sky-600 border-sky-400 text-white'
                      : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {t === 'TODOS' ? 'Todos los turnos' : t}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={exportingNomina || loadingNomina || filteredNominaUsers.length === 0}
              onClick={handleDownloadNomina}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-lg disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              {exportingNomina
                ? 'Generando...'
                : `Descargar Nómina (${filteredNominaUsers.length} registros)`}
            </button>
          </div>
        </div>
      )}

      {/* ── 2 y 3. ASISTENCIA DIARIA / REPORTE DE HORAS Y EFECTIVIDAD ── */}
      {(section === 'asistencia' || section === 'horas') && (
        <div className="p-4 sm:p-5 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-4">
          <div>
            <h4 className="text-sm font-bold text-white flex items-center gap-2">
              {section === 'asistencia' ? (
                <>
                  <Calendar className="w-4 h-4 text-sky-400" />
                  Descargar Asistencia Diaria / Rango (.xlsx · 3 Hojas)
                </>
              ) : (
                <>
                  <Clock className="w-4 h-4 text-violet-400" />
                  Descargar Reporte de Horas y Efectividad por Espacio Laboral (.xlsx)
                </>
              )}
            </h4>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {section === 'asistencia'
                ? 'Incluye exclusivamente Operadores/Analistas en sala (sin Transitorios ni Coordinadores), preservando Institución de procedencia, Turno (Mañana/Tarde/Mixto/Completo), Área de Trabajo semanal (Esequibo / VP) y Efectividad.'
                : 'Calcula Horas Trabajadas vs. Horas Hábiles Esperadas según el espacio laboral asignado cada semana (Esequibo 7h/día · VP 10h/día) preservando Institución y Turno.'}
            </p>
          </div>

          {/* Selector de modo de período */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(
              [
                { id: 'day', label: 'Un Día' },
                { id: 'week', label: 'Semana Actual' },
                { id: 'month', label: 'Mes Actual' },
                { id: 'range', label: 'Rango Fechas' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriodMode(opt.id)}
                className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all ${
                  periodMode === opt.id
                    ? 'bg-sky-600 border-sky-400 text-white'
                    : 'bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {periodMode === 'day' && (
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Fecha específica</label>
              <input
                type="date"
                value={dayDate}
                onChange={(e) => setDayDate(e.target.value)}
                className="w-full sm:w-64 px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
              />
            </div>
          )}

          {periodMode === 'range' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Desde</label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Hasta</label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                />
              </div>
            </div>
          )}

          {/* Filtro por turno + Botón descargar */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-400 font-semibold mr-1">Filtrar Turno:</span>
              {TURNO_OPTIONS.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setReportTurnoFilter(t)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all ${
                    reportTurnoFilter === t
                      ? 'bg-violet-600 border-violet-400 text-white'
                      : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {t === 'TODOS' ? 'Todos' : t}
                </button>
              ))}
            </div>

            {section === 'asistencia' ? (
              <button
                type="button"
                disabled={exportingAsistencia}
                onClick={handleDownloadAsistencia}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold shadow-lg disabled:opacity-50 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                {exportingAsistencia ? 'Generando...' : 'Descargar Asistencia (.xlsx)'}
              </button>
            ) : (
              <button
                type="button"
                disabled={exportingHoras}
                onClick={handleDownloadHoras}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold shadow-lg disabled:opacity-50 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                {exportingHoras ? 'Calculando...' : 'Descargar Horas y Efectividad (.xlsx)'}
              </button>
            )}
          </div>
        </div>
      )}

      {/* ── 4. JUSTIFICANTES & CIERRES NOCTURNOS ── */}
      {section === 'justificantes' && (
        <div className="p-4 sm:p-5 rounded-2xl bg-slate-950/70 border border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h4 className="text-sm font-bold text-white flex items-center gap-2">
              <FileWarning className="w-4 h-4 text-amber-400" />
              Descargar Justificantes de Salida Anticipada y Cierres Nocturnos (.xlsx)
            </h4>
            <p className="text-[11px] text-slate-400 mt-1 max-w-2xl">
              Exporta todas las salidas anticipadas (con estado de revisión, revisor y observación de coordinación) y las jornadas cerradas por cierre nocturno sin salida de los últimos 30 días.
            </p>
          </div>
          <button
            type="button"
            disabled={exportingJustif}
            onClick={handleDownloadJustificantes}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold shadow-lg disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            {exportingJustif ? 'Descargando...' : 'Descargar Justificantes (.xlsx)'}
          </button>
        </div>
      )}
    </div>
  );
}
