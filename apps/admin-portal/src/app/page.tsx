import React from 'react';
import Link from 'next/link';
import {
  ShieldCheck,
  QrCode,
  ArrowRight,
  Sparkles,
  PhoneCall,
  FileSpreadsheet,
  Users,
  LineChart,
  UserCheck,
  Construction,
  Tags,
  Vote,
  Laptop,
  Phone,
  MapPin,
  Clock,
  Compass,
} from 'lucide-react';
import { SignOutButton } from '../components/SignOutButton';
import { NotificationCenter } from '../components/NotificationCenter';
import { AdminHeaderActions } from '@/components/AdminHeaderActions';
import { EncuestasHeaderButton } from '@/components/EncuestasHeaderButton';
import { ModuleGovernanceButton } from '@/components/ModuleGovernanceButton';
import { ErrorLogsButton } from '@/components/ErrorLogsButton';
import { ModuleManualButton } from '@/components/ModuleManualButton';
import { WorkstationQuickActions } from '@/components/WorkstationQuickActions';
import { DevCommandCenterButton, DevImpersonationBanner } from '@/components/DevCommandCenterButton';
import { ALL_NEXUS_ROLES, getGovernanceConfigAsync, NexusRoleKey } from '@/lib/moduleFlags';
import {
  canAccessModal,
  checkModuleAccess,
  getUserRbacContext,
  isFounderEmail,
  UserRbacContext,
} from '@/lib/rbac';
import { createSupabaseServerClient } from '@intranet/auth/server';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

export default async function AdminHomePage() {
  const supabase = createSupabaseServerClient();
  let user: any = null;
  let profile: any = null;
  let roles: string[] = [];

  try {
    const { data, error } = await supabase.auth.getUser();
    if (!error && data?.user) {
      user = data.user;
    }
  } catch {
    user = null;
  }

  if (!user) {
    redirect('/login');
  }

  try {
    const { data: profileData } = await (supabase
      .from('profiles') as any)
      .select('full_name, is_active')
      .eq('id', user.id)
      .maybeSingle();
    profile = profileData;
  } catch {
    profile = null;
  }

  try {
    const { data: rolesData } = await (supabase
      .from('user_roles') as any)
      .select('roles!inner(name)')
      .eq('user_id', user.id);

    roles = (rolesData ?? []).map((r: any) => r.roles?.name as string).filter(Boolean);
  } catch {
    roles = [];
  }

  // Traer sub-rol y configuración de usuarios para distinguir coordinadores y salas
  let legacyUser: any = null;
  try {
    const { data: legacyData } = await (supabase
      .from('usuarios') as any)
      .select('usuario, rol, sub_rol, cedula, turno, areas_ids, dispositivo_vinculado_id')
      .or(`email.eq.${user.email},usuario.ilike.%${user.email?.split('@')[0]}%`)
      .maybeSingle();
    legacyUser = legacyData;
  } catch {
    legacyUser = null;
  }

  // 1. Obtener extensión telefónica (Briana)
  let userExtension = '';
  try {
    const { data: extData } = await (supabase
      .from('briana_extensiones') as any)
      .select('extension')
      .eq('usuario', legacyUser?.usuario || user.email?.split('@')[0])
      .maybeSingle();
    userExtension = extData?.extension || legacyUser?.dispositivo_vinculado_id || '';
  } catch {
    userExtension = '';
  }

  // Nombre de usuario técnico registrado en auditoría y actividades
  const currentUsername = legacyUser?.usuario || user.email?.split('@')[0] || 'operador';

  // 2. Obtener Asistencia de Hoy (Asys) con estado DENTRO / FUERA en hora oficial de Venezuela (UTC-4)
  const todayDateStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Caracas',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  let todayAttendance: any = null;
  let attendanceState = {
    isDentro: false,
    hasEntrada: false,
    hasSalida: false,
    lastTipo: null as string | null,
    lastTime: null as string | null,
    statusBadgeText: '● FUERA · EN ESPERA DE ENTRADA',
    statusBadgeClass: 'bg-amber-950/80 text-amber-300 border-amber-800/60 animate-pulse'
  };

  try {
    const { data: attList } = await (supabase
      .from('asistencias') as any)
      .select('timestamp, tipo, estado')
      .gte('timestamp', `${todayDateStr}T00:00:00-04:00`)
      .or(`id_usuario.eq.${currentUsername},id_usuario.eq.${user.email?.split('@')[0]},nombre_completo.ilike.%${profile?.full_name || ''}%`)
      .order('timestamp', { ascending: false });

    if (attList && attList.length > 0) {
      todayAttendance = attList[0];
      const latest = attList[0];
      const isLatestEntrada = String(latest.tipo || '').toLowerCase() === 'entrada';
      const timeStr = new Date(latest.timestamp).toLocaleTimeString('es-VE', {
        timeZone: 'America/Caracas',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      });

      const latestTipoLower = String(latest.tipo || '').toLowerCase();
      const isLatestAutoClose =
        latestTipoLower.includes('cierre autom') ||
        String(latest.estado || '').toLowerCase().includes('sin salida');

      if (isLatestEntrada) {
        attendanceState = {
          isDentro: true,
          hasEntrada: true,
          hasSalida: false,
          lastTipo: 'Entrada',
          lastTime: timeStr,
          statusBadgeText: `● DENTRO (Entrada ${timeStr})`,
          statusBadgeClass: 'bg-emerald-950/80 text-emerald-400 border-emerald-800/60 font-bold'
        };
      } else if (isLatestAutoClose) {
        attendanceState = {
          isDentro: false,
          hasEntrada: true,
          hasSalida: true,
          lastTipo: 'Cierre Automático',
          lastTime: null,
          statusBadgeText: '● SIN SALIDA (Cierre Nocturno)',
          statusBadgeClass: 'bg-indigo-950/80 text-indigo-300 border-indigo-700/70 font-bold'
        };
      } else {
        attendanceState = {
          isDentro: false,
          hasEntrada: true,
          hasSalida: true,
          lastTipo: 'Salida',
          lastTime: timeStr,
          statusBadgeText: `● FUERA (Salida ${timeStr})`,
          statusBadgeClass: 'bg-slate-800 text-slate-300 border-slate-700 font-bold'
        };
      }
    }
  } catch {
    todayAttendance = null;
  }

  // 2.5 Obtener asignación semanal activa en ASYS (Sede Esequibo / Vicepresidencia / Área)
  let activeWeeklySchedule: {
    sedeCodigo: string;
    sedeNombre: string;
    horaEntrada12: string;
    horaSalida12: string;
    toleranciaMin: number;
    semanaLabel: string;
  } | null = null;
  try {
    const [ty, tm, td] = todayDateStr.split('-').map((n) => parseInt(n, 10));
    const dtUtc = new Date(Date.UTC(ty, (tm || 1) - 1, td || 1, 12, 0, 0));
    const dow = dtUtc.getUTCDay();
    dtUtc.setUTCDate(dtUtc.getUTCDate() + (dow === 0 ? -6 : 1 - dow));
    const currentMondayYmd = dtUtc.toISOString().slice(0, 10);
    const friUtc = new Date(dtUtc);
    friUtc.setUTCDate(friUtc.getUTCDate() + 4);
    const currentFridayYmd = friUtc.toISOString().slice(0, 10);

    const { data: wkRow } = await (supabase.from('asys_distribucion_semanal') as any)
      .select('sede_codigo, area_nombre, hora_entrada, hora_salida')
      .eq('semana_inicio', currentMondayYmd)
      .eq('user_id', user.id)
      .maybeSingle();

    if (wkRow?.sede_codigo) {
      const { data: sedeInfo } = await (supabase.from('asys_sedes_horarios') as any)
        .select('nombre, tolerancia_min')
        .eq('codigo', wkRow.sede_codigo)
        .maybeSingle();

      const fmt12 = (hhmm: string) => {
        const [hS, mS] = String(hhmm || '09:00').split(':');
        const h24 = parseInt(hS, 10) || 0;
        const mm = parseInt(mS, 10) || 0;
        const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
        return `${String(h12).padStart(2, '0')}:${String(mm).padStart(2, '0')} ${h24 >= 12 ? 'p. m.' : 'a. m.'}`;
      };
      const fmtShort = (ymd: string) => {
        const [, m, d] = ymd.split('-');
        return `${d}/${m}`;
      };

      activeWeeklySchedule = {
        sedeCodigo: String(wkRow.sede_codigo).toUpperCase(),
        sedeNombre:
          wkRow.sede_codigo === 'ESEQUIBO'
            ? 'Sede Esequibo'
            : wkRow.sede_codigo === 'VICEPRESIDENCIA'
              ? 'Sede Vicepresidencia'
              : sedeInfo?.nombre || wkRow.area_nombre || wkRow.sede_codigo,
        horaEntrada12: fmt12(wkRow.hora_entrada),
        horaSalida12: fmt12(wkRow.hora_salida),
        toleranciaMin:
          sedeInfo?.tolerancia_min !== null && sedeInfo?.tolerancia_min !== undefined
            ? Number(sedeInfo.tolerancia_min)
            : 0,
        semanaLabel: `Lun ${fmtShort(currentMondayYmd)} al Vie ${fmtShort(currentFridayYmd)}`,
      };
    }
  } catch {
    activeWeeklySchedule = null;
  }

  // 3. Obtener áreas autorizadas
  const userAreas: string[] = Array.isArray(legacyUser?.areas_ids)
    ? legacyUser.areas_ids
    : (legacyUser?.areas_ids ? [legacyUser.areas_ids] : ['SALA DE CONFERENCIAS - P6']);

  // 4. Conteo de tareas asignadas en Briana (cola SIM + asignaciones clásicas)
  let brianaTasksCount = 0;
  try {
    const [{ count: legacyCount }, { count: simQueueCount }] = await Promise.all([
      (supabase.from('call_assignments') as any)
        .select('id', { count: 'exact', head: true })
        .eq('operator_id', user.id),
      (supabase.from('contacts_queue') as any)
        .select('id', { count: 'exact', head: true })
        .eq('assigned_operator_id', user.id)
        .in('status', ['pending', 'assigned', 'rescheduled']),
    ]);
    brianaTasksCount = (legacyCount || 0) + (simQueueCount || 0);
  } catch {
    brianaTasksCount = 0;
  }

  // 5. Conteo de tareas asignadas en Reclasificación
  let reclasifTasksCount = 0;
  try {
    const userEmailExact = user?.email || '';
    const legacyUsername = legacyUser?.usuario || '';
    const { count } = await (supabase
      .from('reclasificacion_registros') as any)
      .select('id', { count: 'exact', head: true })
      .or(`asignado_a_usuario.eq.${userEmailExact},asignado_a_usuario.eq.${legacyUsername}`)
      .eq('estado_revision', 'pendiente');
    reclasifTasksCount = count || 0;
  } catch {
    reclasifTasksCount = 0;
  }

  // Contexto RBAC oficial y Gobernanza persistente en Supabase
  const [realRbac, governance] = await Promise.all([
    getUserRbacContext(supabase, user),
    getGovernanceConfigAsync(supabase),
  ]);

  const userEmail = (user?.email || '').toLowerCase();
  const realIsFundadorDev = isFounderEmail(userEmail) || realRbac.isFundadorDev;

  // Simulador "Ver como otro rol" (ESTRICTAMENTE exclusivo para Fundador Dev real)
  let simulatedRole: NexusRoleKey | null = null;
  if (realIsFundadorDev) {
    const rawSim = cookies().get('nexus_dev_impersonate_role')?.value || '';
    const validSim = ALL_NEXUS_ROLES.some((r) => r.key === rawSim && r.key !== 'fundador_dev');
    if (validSim) {
      simulatedRole = rawSim as NexusRoleKey;
    }
  }

  const rbac: UserRbacContext = simulatedRole
    ? {
        userId: realRbac.userId,
        email: realRbac.email,
        roleNames: [simulatedRole],
        normalizedRoles: [simulatedRole],
        isFundadorDev: false,
        isSuperAdmin: simulatedRole === 'superadmin',
        isAdminOrCoord: ['superadmin', 'admin', 'coordinador_general', 'coordinador'].includes(simulatedRole),
        isSupervisorOrAbove: ['superadmin', 'admin', 'coordinador_general', 'coordinador', 'supervisor'].includes(simulatedRole),
      }
    : realRbac;

  const isBrando = simulatedRole ? false : realIsFundadorDev;
  const isFundadorDev = rbac.isFundadorDev;
  const isSuperAdmin = rbac.isSuperAdmin;
  const normRoles = rbac.normalizedRoles;
  const isModuleAdmin = normRoles.includes('admin') || rbac.roleNames.includes('module_admin') || isSuperAdmin;
  const isCoordinadorGeneral =
    normRoles.includes('coordinador_general') ||
    (!simulatedRole && legacyUser?.sub_rol?.toLowerCase().includes('coordinador general')) ||
    isSuperAdmin;
  const isCoordinador = normRoles.includes('coordinador') || isCoordinadorGeneral || isModuleAdmin;
  const isSupervisor = normRoles.includes('supervisor') || isCoordinador;
  const isTransitorio = normRoles.includes('transitorio');

  const canManageUsers = isSuperAdmin || isModuleAdmin || isCoordinadorGeneral;
  const moduleFlags = governance.modules;

  // Permisos efectivos por Módulo (respetando Solo Dev/Fundador, Testing, Mantenimiento y matriz de Roles)
  const canAsys = checkModuleAccess('asys', rbac, governance).allowed;
  const canBriana = checkModuleAccess('briana', rbac, governance).allowed;
  const canOriana = checkModuleAccess('oriana', rbac, governance).allowed;
  const canReclas = checkModuleAccess('reclasificacion', rbac, governance).allowed;
  const canElec = checkModuleAccess('elecciones', rbac, governance).allowed;
  const canJade = checkModuleAccess('jade', rbac, governance).allowed;
  const canIngest = checkModuleAccess('ingest', rbac, governance).allowed;
  const canUsersMod = checkModuleAccess('users', rbac, governance).allowed;
  const canProfileMod = checkModuleAccess('profile', rbac, governance).allowed;

  // Permisos efectivos por Modal (configurables desde Gobernanza Fundador Dev)
  const canManualesModal = canAccessModal('manuales_modal', rbac, governance);
  const canEncuestasModal = canAccessModal('encuestas_modal', rbac, governance);
  const canGovModal = canAccessModal('module_governance_modal', rbac, governance);
  const canErrorLogsModal = canAccessModal('error_logs_modal', rbac, governance);
  const canAvisoModal = canAccessModal('emitir_aviso_modal', rbac, governance);
  const canNotifModal = canAccessModal('notificaciones_modal', rbac, governance);
  const canWorkstationModal = canAccessModal('workstation_quick_actions', rbac, governance);

  function renderModuleBadge(flag?: any, defaultText: string = '● Activo Ahora') {
    if (flag?.status === 'maintenance') {
      return (
        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-950/90 text-rose-300 border border-rose-800 uppercase tracking-wide">
          ● En Mantenimiento
        </span>
      );
    }
    if (flag?.onlyFounderDev) {
      return (
        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-950/90 text-amber-300 border border-amber-700 uppercase tracking-wide">
          ● Solo Dev / Fundador
        </span>
      );
    }
    if (!flag || flag.status === 'public') {
      return (
        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-950 text-emerald-300 border border-emerald-800 uppercase tracking-wide">
          {defaultText}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-950/90 text-amber-300 border border-amber-800 uppercase tracking-wide">
        ● Solo Pruebas Dev
      </span>
    );
  }

  const displayName = profile?.full_name ?? user?.email?.split('@')[0] ?? 'Operador';
  const roleLabel = isFundadorDev
    ? 'Fundador Dev'
    : (isSuperAdmin
      ? 'Superadmin'
      : (isModuleAdmin
        ? 'Admin'
        : (isCoordinadorGeneral
          ? 'Coordinador General'
          : (isCoordinador
            ? 'Coordinador'
            : (isSupervisor
              ? 'Supervisor'
              : (isTransitorio ? 'Visitante / Transitorio' : 'Analista - Operador'))))));
  const initials = displayName
    .split(' ')
    .map((w: string) => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 2) || 'NX';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col selection:bg-blue-600/30 selection:text-blue-200">
      {/* Banner superior persistente cuando Fundador Dev simula otro rol */}
      {realIsFundadorDev && simulatedRole && (
        <DevImpersonationBanner simulatedRole={simulatedRole} />
      )}

      {/* ── 1. NAVBAR ────────────────────────────────────────────── */}
      <header className="sticky top-0 z-50 w-full border-b border-slate-800/80 bg-slate-950/80 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="h-10 w-10 rounded-xl bg-gradient-to-tr from-blue-600 via-indigo-600 to-cyan-500 p-0.5 shadow-lg shadow-blue-900/30 ring-1 ring-white/10 flex items-center justify-center">
              <div className="h-full w-full bg-slate-950/80 rounded-[10px] flex items-center justify-center">
                <ShieldCheck className="h-5 w-5 text-blue-400" />
              </div>
            </div>
            <div className="flex items-center space-x-2.5">
              <span className="text-xl font-bold tracking-tight text-white font-mono">
                NEXUS
              </span>
              <span className="text-slate-700">|</span>
              <span className="text-sm font-semibold tracking-wide text-slate-300 uppercase">
                Intranet Corporativa
              </span>
            </div>
            <span className="hidden sm:inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-emerald-950/80 text-emerald-400 border border-emerald-800/60 ml-2">
              ● Sistema Conectado
            </span>
          </div>

          <div className="flex items-center space-x-3">
            {/* 📖 Manuales Operativos Contextuales */}
            {canManualesModal && <ModuleManualButton />}

            {/* 📋 Sondeos & Encuestas Operativas (según permisos de modales configurados) */}
            {canEncuestasModal && (
              <EncuestasHeaderButton
                canManage={isCoordinador || isCoordinadorGeneral || isModuleAdmin || isSuperAdmin || isFundadorDev}
                currentUserEmail={user?.email || ''}
              />
            )}

            {/* 🎛️ Consola de Gobernanza Dev (Solo Fundador Dev & roles autorizados) */}
            <ModuleGovernanceButton
              isSuperAdmin={isSuperAdmin}
              isFundadorDev={isFundadorDev}
              canOpen={canGovModal}
            />

            {/* 🩺 Dev Command Center: Monitor de Salud + Ver como otro rol (Solo Fundador Dev) */}
            {realIsFundadorDev && (
              <DevCommandCenterButton
                isRealFounderDev={realIsFundadorDev}
                simulatedRole={simulatedRole}
              />
            )}

            {/* 🐞 Registro Deduplicado de Errores (Solo Fundador Dev & roles autorizados) */}
            <ErrorLogsButton canOpen={canErrorLogsModal} />

            {/* 📢 Botón Rápido de Aviso para roles autorizados */}
            <AdminHeaderActions canEmitAviso={canAvisoModal} currentUserEmail={user?.email || ''} />

            {/* 🔔 Centro de Notificaciones y Tareas */}
            {canNotifModal && <NotificationCenter />}

            <div className="flex items-center space-x-3 pl-2 border-l border-slate-800">
              <div className="text-right hidden sm:block">
                <p className="text-xs font-bold text-slate-200">{displayName}</p>
                <p className="text-[11px] text-slate-400 font-mono">
                  <span className="text-blue-400 font-semibold">@{currentUsername}</span> · {roleLabel}
                </p>
              </div>
              <div className="h-9 w-9 rounded-full bg-gradient-to-br from-slate-700 to-slate-800 border border-slate-700 flex items-center justify-center text-xs font-bold text-slate-200 shadow-sm overflow-hidden">
                {legacyUser?.foto_url ? (
                  <img src={legacyUser.foto_url} alt={displayName} className="h-full w-full object-cover" />
                ) : (
                  initials
                )}
              </div>
              <SignOutButton />
            </div>
          </div>
        </div>
      </header>

      {/* ── 2. CONTENIDO PRINCIPAL ─────────────────────────────────── */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-8">
        {/* ── SECCIÓN: ESTACIÓN DE TRABAJO & PUESTO ASIGNADO ── */}
        <section className="p-6 sm:p-7 rounded-3xl bg-slate-900/90 border border-slate-800 shadow-2xl relative overflow-hidden space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
            <div className="flex items-center gap-3.5">
              <div className="h-12 w-12 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 p-0.5 shadow-lg shadow-blue-900/30 flex items-center justify-center">
                <div className="h-full w-full bg-slate-950 rounded-[14px] flex items-center justify-center text-blue-400">
                  <Laptop className="w-6 h-6" />
                </div>
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-bold text-white tracking-tight">
                    Mi Estación de Trabajo & Puesto Operativo
                  </h2>
                  <span className="text-xs font-mono px-2.5 py-0.5 rounded-lg bg-blue-950/80 text-blue-300 border border-blue-800/60 font-bold flex items-center gap-1">
                    <UserCheck className="w-3.5 h-3.5 text-blue-400" />
                    @{currentUsername}
                  </span>
                  <span className={`text-[10px] font-mono px-2.5 py-0.5 rounded-full border ${attendanceState.statusBadgeClass}`}>
                    {attendanceState.statusBadgeText}
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  Verificación de identidad, terminal telefónico y despacho de carga diaria
                </p>
              </div>
            </div>

            {/* Datos Técnicos de la Estación y Botón Iniciar Estación */}
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
              {canWorkstationModal && (
                <WorkstationQuickActions
                  todayAttendance={todayAttendance}
                  attendanceState={attendanceState}
                  currentUsername={currentUsername}
                  userExtension={userExtension}
                  userArea={userAreas[0] || 'Sede Central'}
                  turno={legacyUser?.turno || 'Mañana'}
                  brianaTasksCount={brianaTasksCount}
                  reclasifTasksCount={reclasifTasksCount}
                  isBrando={isBrando}
                  allowedModules={{
                    asys: canAsys,
                    briana: canBriana,
                    oriana: canOriana,
                    reclasificacion: canReclas,
                  }}
                />
              )}
              {canBriana && (
                <span className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-sky-300 flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-sky-400" />
                  <span>{userExtension ? `Ext: ${userExtension}` : 'Sin PBX'}</span>
                </span>
              )}
              <span className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-slate-300 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-indigo-400" />
                <span>{userAreas[0] || 'Sede Central'}</span>
              </span>
            </div>
          </div>

          {/* Banner visual permanente de Sede y Horario Semanal ASYS */}
          {canAsys && activeWeeklySchedule && (
            <div
              className={`rounded-2xl p-4 sm:p-5 border-2 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-lg ${
                activeWeeklySchedule.sedeCodigo === 'VICEPRESIDENCIA'
                  ? 'bg-gradient-to-r from-violet-950/90 via-indigo-950/80 to-slate-950 border-violet-500/70'
                  : activeWeeklySchedule.sedeCodigo === 'ESEQUIBO'
                    ? 'bg-gradient-to-r from-sky-950/90 via-blue-950/80 to-slate-950 border-sky-500/70'
                    : 'bg-gradient-to-r from-emerald-950/90 via-teal-950/80 to-slate-950 border-emerald-500/70'
              }`}
            >
              <div className="flex items-start sm:items-center gap-3.5">
                <div
                  className={`h-12 w-12 rounded-2xl flex items-center justify-center text-2xl shrink-0 border ${
                    activeWeeklySchedule.sedeCodigo === 'VICEPRESIDENCIA'
                      ? 'bg-violet-500/20 border-violet-400/50'
                      : activeWeeklySchedule.sedeCodigo === 'ESEQUIBO'
                        ? 'bg-sky-500/20 border-sky-400/50'
                        : 'bg-emerald-500/20 border-emerald-400/50'
                  }`}
                >
                  {activeWeeklySchedule.sedeCodigo === 'VICEPRESIDENCIA'
                    ? '🏛️'
                    : activeWeeklySchedule.sedeCodigo === 'ESEQUIBO'
                      ? '🏢'
                      : '📍'}
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-full bg-white/10 text-white font-bold">
                      TU SEDE ESTA SEMANA · {activeWeeklySchedule.semanaLabel}
                    </span>
                    <span
                      className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                        activeWeeklySchedule.toleranciaMin === 0
                          ? 'bg-rose-950/80 text-rose-200 border-rose-600/60 font-bold'
                          : 'bg-amber-950/80 text-amber-200 border-amber-600/60'
                      }`}
                    >
                      Tolerancia: {activeWeeklySchedule.toleranciaMin} min
                    </span>
                  </div>
                  <div className="text-lg sm:text-xl font-black text-white mt-1">
                    {activeWeeklySchedule.sedeNombre}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-3 sm:gap-4 bg-slate-950/70 px-4 py-2.5 rounded-xl border border-white/10 self-start sm:self-center">
                <div className="text-center">
                  <div className="text-[10px] font-mono uppercase text-slate-400">Entrada</div>
                  <div className="text-base sm:text-lg font-black text-emerald-300 tabular-nums">
                    {activeWeeklySchedule.horaEntrada12}
                  </div>
                </div>
                <div className="text-slate-600 font-bold">→</div>
                <div className="text-center">
                  <div className="text-[10px] font-mono uppercase text-slate-400">Salida</div>
                  <div className="text-base sm:text-lg font-black text-amber-300 tabular-nums">
                    {activeWeeklySchedule.horaSalida12}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Despacho del Día (filtrado dinámicamente según permisos y módulos visibles) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {/* 1. Asys Check-in */}
            {canAsys && (
            <div className="p-3.5 rounded-2xl bg-slate-950/60 border border-slate-800/80 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-mono uppercase text-slate-400 font-bold block">Asistencia Asys</span>
                <span className={`text-xs font-semibold block mt-0.5 ${attendanceState.isDentro
                  ? 'text-emerald-400 font-bold'
                  : (attendanceState.hasSalida ? 'text-slate-400 font-bold' : 'text-amber-400 font-bold')
                  }`}>
                  {attendanceState.isDentro
                    ? `🟢 DENTRO (${attendanceState.lastTime})`
                    : (attendanceState.hasSalida ? `🔴 Fuera / Salida (${attendanceState.lastTime})` : '⚠️ Entrada Pendiente')}
                </span>
                <span className="text-[10px] text-slate-500 block">
                  {attendanceState.isDentro
                    ? 'Jornada activa en sede'
                    : (attendanceState.hasSalida ? 'Jornada concluida hoy' : 'Escanea tu QR en Asys')}
                </span>
              </div>
              <Link
                href="/asistencia"
                className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition-all ${attendanceState.isDentro
                  ? 'bg-rose-950/40 text-rose-300 border-rose-800/60 hover:bg-rose-900/60'
                  : (attendanceState.hasSalida
                    ? 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
                    : 'bg-amber-600 hover:bg-amber-500 text-slate-950 font-black shadow-md')
                  }`}
              >
                {attendanceState.isDentro ? 'Marcar Salida' : (attendanceState.hasSalida ? 'Ver Registro' : 'Marcar Ahora')}
              </Link>
            </div>
            )}

            {/* 2. Telefonía Briana */}
            {canBriana && (
            <div className="p-3.5 rounded-2xl bg-slate-950/60 border border-slate-800/80 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-mono uppercase text-sky-400 font-bold block">Telefonía Briana</span>
                <span className="text-xs font-semibold text-white block mt-0.5">
                  {brianaTasksCount > 0 ? `${brianaTasksCount} llamadas asignadas` : 'Terminal Listo'}
                </span>
                <span className="text-[10px] text-slate-500 block">
                  {userExtension ? `Ext. ${userExtension} conectada` : 'Sin PBX'}
                </span>
              </div>
              <Link
                href="/llamadas"
                className="px-3 py-1.5 rounded-xl bg-sky-950/60 text-sky-300 border border-sky-800/60 hover:bg-sky-900/60 text-xs font-semibold transition-all"
              >
                Abrir Discador
              </Link>
            </div>
            )}

            {/* 3. Oriana Auditoría */}
            {canOriana && (
            <div className="p-3.5 rounded-2xl bg-slate-950/60 border border-slate-800/80 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-mono uppercase text-indigo-400 font-bold block">Analítica Oriana</span>
                <span className="text-xs font-semibold text-white block mt-0.5">
                  Validación Habilitada
                </span>
                <span className="text-[10px] text-slate-500 block">
                  Carga comunal disponible
                </span>
              </div>
              <Link
                href="/oriana"
                className="px-3 py-1.5 rounded-xl bg-indigo-950/60 text-indigo-300 border border-indigo-800/60 hover:bg-indigo-900/60 text-xs font-semibold transition-all"
              >
                Ver Lotes
              </Link>
            </div>
            )}

            {/* 4. Reclasificación & Especiales */}
            {canReclas && (
            <div className={`p-3.5 rounded-2xl bg-slate-950/60 border flex items-center justify-between transition-all ${reclasifTasksCount > 0 ? 'border-amber-500/60 shadow-lg shadow-amber-950/30' : 'border-slate-800/80'
              }`}>
              <div>
                <span className="text-[10px] font-mono uppercase text-amber-400 font-bold block">Reclasificación</span>
                <span className="text-xs font-semibold text-white block mt-0.5">
                  {reclasifTasksCount > 0 ? `${reclasifTasksCount} casos asignados` : 'Triage Activo'}
                </span>
                <span className="text-[10px] text-slate-500 block">
                  Triage de incidencias
                </span>
              </div>
              <Link
                href="/reclasificacion"
                className="px-3 py-1.5 rounded-xl bg-amber-950/60 text-amber-300 border border-amber-800/60 hover:bg-amber-900/60 text-xs font-semibold transition-all"
              >
                Abrir Triage
              </Link>
            </div>
            )}
          </div>
        </section>

        {/* ── 3. SECCIÓN: MÓDULOS DE TRABAJO ────────────────────────── */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold text-white tracking-tight">
                Módulos de Trabajo
              </h2>
              <p className="text-xs text-slate-400">
                Seleccione el módulo operativo correspondiente a sus funciones autorizadas
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">

            {/* 🟢 MÓDULO 1: ASISTENCIA (ASYS) */}
            {canAsys && (
            <Link
              href="/asistencia"
              className="group relative flex flex-col justify-between p-7 rounded-2xl bg-slate-900 border-2 border-emerald-500/60 hover:border-emerald-400 hover:-translate-y-1 hover:shadow-2xl hover:shadow-emerald-950/40 transition-all duration-300"
            >
              <div>
                <div className="flex items-start justify-between mb-5">
                  <div className="h-14 w-14 rounded-2xl bg-emerald-950/80 border border-emerald-800/50 flex items-center justify-center text-emerald-400 group-hover:scale-105 transition-all shadow-md">
                    <QrCode className="h-7 w-7" />
                  </div>
                  <div className="flex items-center gap-2">
                    {renderModuleBadge(moduleFlags?.asys, '● Activo Ahora')}
                    {!todayAttendance && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-950/90 text-amber-300 border border-amber-800 animate-pulse font-mono">
                        ⚠️ Entrada Pendiente
                      </span>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="text-xs font-mono font-medium uppercase tracking-wider text-emerald-400">
                    Control de Presencia & Turno
                  </span>
                  <h3 className="text-xl font-bold text-white tracking-tight group-hover:text-emerald-300 transition-colors">
                    Módulo Asys
                  </h3>
                  <p className="text-sm text-slate-400 leading-relaxed">
                    Marcado de entrada (Clock-In), descansos y salida (Clock-Out) con registro de hora oficial y geolocalización, sincronizado con su ficha de personal.
                  </p>
                </div>
              </div>

              <div className="mt-6 flex items-center justify-between text-sm font-semibold text-emerald-400 group-hover:text-emerald-300 pt-4 border-t border-slate-800">
                <span>Ingresar a Asys</span>
                <span className="h-8 w-8 rounded-full bg-emerald-950 border border-emerald-800 flex items-center justify-center text-emerald-300 group-hover:bg-emerald-600 group-hover:text-white transition-all">
                  <ArrowRight className="h-4 w-4" />
                </span>
              </div>
            </Link>
            )}

            {/* 🟢 MÓDULO 2: LLAMADAS Y BRIANA */}
            {canBriana && (
            <Link
              href="/llamadas"
              className="group relative flex flex-col justify-between p-7 rounded-2xl bg-slate-900 border-2 border-sky-500/60 hover:border-sky-400 hover:-translate-y-1 hover:shadow-2xl hover:shadow-sky-950/40 transition-all duration-300"
            >
              <div>
                <div className="flex items-start justify-between mb-5">
                  <div className="h-14 w-14 rounded-2xl bg-sky-950/80 border border-sky-800/50 flex items-center justify-center text-sky-400 group-hover:scale-105 transition-all shadow-md">
                    <PhoneCall className="h-7 w-7" />
                  </div>
                  <div className="flex items-center gap-2">
                    {renderModuleBadge(moduleFlags?.briana, '● Activo Ahora')}
                    {brianaTasksCount > 0 && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-950/90 text-amber-300 border border-amber-800 animate-pulse font-mono">
                        🔥 {brianaTasksCount} Asignadas
                      </span>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="text-xs font-mono font-medium uppercase tracking-wider text-sky-400">
                    Operaciones Telefónicas
                  </span>
                  <h3 className="text-xl font-bold text-white tracking-tight group-hover:text-sky-300 transition-colors">
                    Módulo Briana
                  </h3>
                  <p className="text-sm text-slate-400 leading-relaxed">
                    Gestión de campañas telefónicas sin PBX, discador guiado para terminales Samsung, tipificación e incidencias.
                  </p>
                </div>
              </div>

              <div className="mt-6 flex items-center justify-between text-sm font-semibold text-sky-400 group-hover:text-sky-300 pt-4 border-t border-slate-800">
                <span>Ingresar al Contact Center</span>
                <span className="h-8 w-8 rounded-full bg-sky-950 border border-sky-800 flex items-center justify-center text-sky-300 group-hover:bg-sky-600 group-hover:text-white transition-all">
                  <ArrowRight className="h-4 w-4" />
                </span>
              </div>
            </Link>
            )}

            {/* 🟢 MÓDULO 3: ORIANA ANALYTICS */}
            {canOriana && (
            <Link
              href="/oriana"
              className="group relative flex flex-col justify-between p-7 rounded-2xl bg-slate-900 border-2 border-indigo-500/60 hover:border-indigo-400 hover:-translate-y-1 hover:shadow-2xl hover:shadow-indigo-950/40 transition-all duration-300"
            >
              <div>
                <div className="flex items-start justify-between mb-5">
                  <div className="h-14 w-14 rounded-2xl bg-indigo-950/80 border border-indigo-800/50 flex items-center justify-center text-indigo-400 group-hover:scale-105 transition-all shadow-md">
                    <LineChart className="h-7 w-7" />
                  </div>
                  {renderModuleBadge(moduleFlags?.oriana, '● Activo Ahora')}
                </div>

                <div className="space-y-2">
                  <span className="text-xs font-mono font-medium uppercase tracking-wider text-indigo-400">
                    Auditoría & Calidad
                  </span>
                  <h3 className="text-xl font-bold text-white tracking-tight group-hover:text-indigo-300 transition-colors">
                    Módulo Oriana
                  </h3>
                  <p className="text-sm text-slate-400 leading-relaxed">
                    Evaluación analítica, validación de lotes comunales, precisión porcentual y control de calidad operativa.
                  </p>
                </div>
              </div>

              <div className="mt-6 flex items-center justify-between text-sm font-semibold text-indigo-400 group-hover:text-indigo-300 pt-4 border-t border-slate-800">
                <span>Ingresar al Command Center</span>
                <span className="h-8 w-8 rounded-full bg-indigo-950 border border-indigo-800 flex items-center justify-center text-indigo-300 group-hover:bg-indigo-600 group-hover:text-white transition-all">
                  <ArrowRight className="h-4 w-4" />
                </span>
              </div>
            </Link>
            )}

            {/* 🟢 MÓDULO 4: PERFIL Y COOLDOWN (ENLAZADO A ASYS) */}
            {canProfileMod && (
            <Link
              href="/profile"
              className="group relative flex flex-col justify-between p-7 rounded-2xl bg-slate-900 border-2 border-teal-500/60 hover:border-teal-400 hover:-translate-y-1 hover:shadow-2xl hover:shadow-teal-950/40 transition-all duration-300"
            >
              <div>
                <div className="flex items-start justify-between mb-5">
                  <div className="h-14 w-14 rounded-2xl bg-teal-950/80 border border-teal-800/50 flex items-center justify-center text-teal-400 group-hover:scale-105 transition-all shadow-md">
                    <UserCheck className="h-7 w-7" />
                  </div>
                  <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-teal-950 text-teal-300 border border-teal-800 uppercase tracking-wide">
                    ● Enlazado a Asys
                  </span>
                </div>

                <div className="space-y-2">
                  <span className="text-xs font-mono font-medium uppercase tracking-wider text-teal-400">
                    Asys · Ficha de Identidad & Contacto
                  </span>
                  <h3 className="text-xl font-bold text-white tracking-tight group-hover:text-teal-300 transition-colors">
                    Perfil y Cooldown (7 Días)
                  </h3>
                  <p className="text-sm text-slate-400 leading-relaxed">
                    Edición de datos personales (teléfono y dirección) sincronizados con su ficha de Asys, con política de bloqueo semanal de 7 días.
                  </p>
                </div>
              </div>

              <div className="mt-6 flex items-center justify-between text-sm font-semibold text-teal-400 group-hover:text-teal-300 pt-4 border-t border-slate-800">
                <span>Gestionar Perfil Asys</span>
                <span className="h-8 w-8 rounded-full bg-teal-950 border border-teal-800 flex items-center justify-center text-teal-300 group-hover:bg-teal-600 group-hover:text-white transition-all">
                  <ArrowRight className="h-4 w-4" />
                </span>
              </div>
            </Link>
            )}

            {/* 🔒 MÓDULO 5: INGESTA MASIVA */}
            {canIngest && (
              <Link
                href="/ingest"
                className="group relative flex flex-col justify-between p-7 rounded-2xl bg-slate-900 border-2 border-purple-500/60 hover:border-purple-400 hover:-translate-y-1 hover:shadow-2xl hover:shadow-purple-950/40 transition-all duration-300"
              >
                <div>
                  <div className="flex items-start justify-between mb-5">
                    <div className="h-14 w-14 rounded-2xl bg-purple-950/80 border border-purple-800/50 flex items-center justify-center text-purple-400 group-hover:scale-105 transition-all shadow-md">
                      <FileSpreadsheet className="h-7 w-7" />
                    </div>
                    <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-purple-950 text-purple-300 border border-purple-800 uppercase tracking-wide">
                      ● Superadmin Brando
                    </span>
                  </div>

                  <div className="space-y-2">
                    <span className="text-xs font-mono font-medium uppercase tracking-wider text-purple-400">
                      Consola de Experimentación
                    </span>
                    <h3 className="text-xl font-bold text-white tracking-tight group-hover:text-purple-300 transition-colors">
                      Ingesta Masiva de Datos
                    </h3>
                    <p className="text-sm text-slate-400 leading-relaxed">
                      Carga de lotes CSV/XLSX, deduplicación y asignación de contactos. Módulo reservado para pruebas superadmin.
                    </p>
                  </div>
                </div>

                <div className="mt-6 flex items-center justify-between text-sm font-semibold text-purple-400 group-hover:text-purple-300 pt-4 border-t border-slate-800">
                  <span>Abrir Ingesta de Pruebas</span>
                  <span className="h-8 w-8 rounded-full bg-purple-950 border border-purple-800 flex items-center justify-center text-purple-300 group-hover:bg-purple-600 group-hover:text-white transition-all">
                    <ArrowRight className="h-4 w-4" />
                  </span>
                </div>
              </Link>
            )}

            {/* 🛡️ MÓDULO 6: GESTIÓN DE USUARIOS (SOLO ROLES AUTORIZADOS) */}
            {canUsersMod && (
              <Link
                href="/users"
                className="group relative flex flex-col justify-between p-7 rounded-2xl bg-slate-900/90 border border-slate-800/80 hover:border-blue-500/50 hover:shadow-xl hover:shadow-blue-950/20 transition-all"
              >
                <div>
                  <div className="flex items-start justify-between mb-5">
                    <div className="h-14 w-14 rounded-2xl bg-blue-600/10 border border-blue-500/20 flex items-center justify-center text-blue-400 group-hover:scale-105 group-hover:bg-blue-600/20 transition-all">
                      <Users className="h-6 w-6" />
                    </div>
                    <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-950/80 text-emerald-300 border border-emerald-800/60 uppercase tracking-wide">
                      ● ACTIVO AHORA
                    </span>
                  </div>

                  <div className="space-y-2">
                    <span className="text-xs font-mono font-medium uppercase tracking-wider text-blue-400">
                      Gobierno RBAC (Admin & Coordinación)
                    </span>
                    <h3 className="text-xl font-bold text-white tracking-tight group-hover:text-blue-200 transition-colors">
                      Gestión de Usuarios
                    </h3>
                    <p className="text-sm text-slate-400 leading-relaxed">
                      Creación, edición y asignación de roles para el personal corporativo. Sincronización automática de credenciales y liberación de cooldowns.
                    </p>
                  </div>
                </div>

                <div className="mt-6 flex items-center justify-between text-xs font-semibold text-blue-400 pt-4 border-t border-slate-800/60">
                  <span>Administrar Personal & Credenciales</span>
                  <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
                </div>
              </Link>
            )}

            {/* 🚧 MÓDULO 7: RECLASIFICACIÓN */}
            {canReclas && (
              <Link
                href="/reclasificacion"
                className="group relative flex flex-col justify-between p-7 rounded-2xl bg-slate-900 border-2 border-amber-500/60 hover:border-amber-400 hover:-translate-y-1 hover:shadow-2xl hover:shadow-amber-950/40 transition-all duration-300"
              >
                <div>
                  <div className="flex items-start justify-between mb-5">
                    <div className="h-14 w-14 rounded-2xl bg-amber-950/80 border border-amber-800/50 flex items-center justify-center text-amber-400 group-hover:scale-105 transition-all shadow-md">
                      <Tags className="h-7 w-7" />
                    </div>
                    {renderModuleBadge(moduleFlags?.reclasificacion, '● Activo en Nexus (Brando Dev)')}
                  </div>

                  <div className="space-y-2">
                    <span className="text-xs font-mono font-medium uppercase tracking-wider text-amber-500">
                      Auditoría & Calidad Operativa
                    </span>
                    <h3 className="text-xl font-bold text-white tracking-tight group-hover:text-amber-200 transition-colors">
                      Reclasificación & Triage
                    </h3>
                    <p className="text-sm text-slate-400 leading-relaxed">
                      Revisión ágil sin bloqueo de Excel, triage de llamadas comunitarias y distribución equitativa de carga de trabajo.
                    </p>
                  </div>
                </div>

                <div className="mt-6 flex items-center justify-between text-xs font-semibold text-amber-400 pt-4 border-t border-slate-800/60">
                  <span>Abrir Cola de Triage & Distribución</span>
                  <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
                </div>
              </Link>
            )}

            {/* 🚧 MÓDULO 8: GESTIÓN DE ELECCIONES */}
            {canElec && (
              <Link
                href="/elecciones"
                className="group relative flex flex-col justify-between p-7 rounded-2xl bg-slate-900 border-2 border-cyan-500/60 hover:border-cyan-400 hover:-translate-y-1 hover:shadow-2xl hover:shadow-cyan-950/40 transition-all duration-300"
              >
                <div>
                  <div className="flex items-start justify-between mb-5">
                    <div className="h-14 w-14 rounded-2xl bg-cyan-950/80 border border-cyan-800/50 flex items-center justify-center text-cyan-400 group-hover:scale-105 transition-all shadow-md">
                      <Vote className="h-7 w-7" />
                    </div>
                    {renderModuleBadge(moduleFlags?.elecciones, '● Activo en Nexus (Brando Dev)')}
                  </div>

                  <div className="space-y-2">
                    <span className="text-xs font-mono font-medium uppercase tracking-wider text-cyan-400">
                      Procesos Electorales & Movilización
                    </span>
                    <h3 className="text-xl font-bold text-white tracking-tight group-hover:text-cyan-200 transition-colors">
                      Sala Nacional Electoral
                    </h3>
                    <p className="text-sm text-slate-400 leading-relaxed">
                      Monitoreo de 335 municipios, corte por franjas horarias (9AM a 8PM), efectividad de mesas y movilización de condominios.
                    </p>
                  </div>
                </div>

                <div className="mt-6 flex items-center justify-between text-xs font-semibold text-cyan-400 pt-4 border-t border-slate-800/60">
                  <span>Ingresar a la Sala Nacional</span>
                  <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
                </div>
              </Link>
            )}

            {/* 💎 MÓDULO 9: JADE — CONTROL, PLANIFICACIÓN & RENDICIÓN */}
            {canJade && (
            <Link
              href="/planificacion"
              className="group relative flex flex-col justify-between p-7 rounded-2xl bg-slate-900 border border-emerald-500/40 hover:border-emerald-400 hover:-translate-y-1 hover:shadow-2xl hover:shadow-emerald-950/40 transition-all duration-300"
            >
              <div>
                <div className="flex items-start justify-between mb-5">
                  <div className="h-14 w-14 rounded-2xl bg-gradient-to-tr from-emerald-600 to-teal-500 flex items-center justify-center text-white group-hover:scale-105 transition-all shadow-md">
                    <Compass className="h-7 w-7" />
                  </div>
                  {renderModuleBadge(moduleFlags?.jade, '● Enlace GAS Activo')}
                </div>

                <div className="space-y-2">
                  <span className="text-xs font-mono font-medium uppercase tracking-wider text-emerald-400">
                    Planificación Territorial & Rendición
                  </span>
                  <h3 className="text-xl font-bold text-white tracking-tight group-hover:text-emerald-200 transition-colors">
                    JADE Planificación & Misiones
                  </h3>
                  <p className="text-sm text-slate-400 leading-relaxed">
                    Control y planificación de actividades comunales, misiones territoriales, classroom, rendición de cuentas y monitor general.
                  </p>
                </div>
              </div>

              <div className="mt-6 flex items-center justify-between text-xs font-semibold text-emerald-400 pt-4 border-t border-slate-800/60">
                <span>Acceder a JADE Planificación</span>
                <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
              </div>
            </Link>
            )}

          </div>
        </section>
      </main>

      {/* ── 4. FOOTER ────────────────────────────────────────────── */}
      <footer className="w-full border-t border-slate-800/80 bg-slate-950 py-6 mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <div className="flex items-center space-x-2">
            <span className="font-semibold text-slate-400">Nexus Intranet Platform</span>
            <span>·</span>
            <span>Gobernanza & Operaciones</span>
          </div>
          <div className="flex items-center space-x-6">
            <span>Next.js 14</span>
            <span>Supabase Auth</span>
            <span>Vercel Multi-Service</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
