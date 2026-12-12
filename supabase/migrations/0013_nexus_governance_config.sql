-- ============================================================================
-- MIGRATION 0013: Gobernanza Persistente de Módulos y Modales por Rol (Dev Console)
-- Persiste module_flags y modal_permissions en Supabase para funcionar 100% en Vercel
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.nexus_governance_config (
  config_key text PRIMARY KEY,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.nexus_governance_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "authenticated_read_governance" ON public.nexus_governance_config;
CREATE POLICY "authenticated_read_governance"
  ON public.nexus_governance_config
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "authenticated_write_governance" ON public.nexus_governance_config;
CREATE POLICY "authenticated_write_governance"
  ON public.nexus_governance_config
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

INSERT INTO public.nexus_governance_config (config_key, payload, updated_by)
VALUES (
  'governance_v1',
  '{
    "modules": {
      "asys": {
        "id": "asys",
        "name": "ASYS — Asistencia & Guardias",
        "category": "Asistencia & RRHH",
        "route": "/asistencia",
        "status": "public",
        "minRole": "analista_operador",
        "onlyFounderDev": false,
        "allowedRoles": ["fundador_dev", "superadmin", "admin", "coordinador_general", "coordinador", "supervisor", "analista_operador"],
        "maintenance_message": "Módulo de Asistencia en sincronización programada."
      },
      "oriana": {
        "id": "oriana",
        "name": "ORIANA — Command Center",
        "category": "Gestión & Reportes",
        "route": "/oriana",
        "status": "public",
        "minRole": "analista_operador",
        "onlyFounderDev": false,
        "allowedRoles": ["fundador_dev", "superadmin", "admin", "coordinador_general", "coordinador", "supervisor", "analista_operador"],
        "maintenance_message": "Optimizando el motor de reportes comunales."
      },
      "briana": {
        "id": "briana",
        "name": "BRIANA — Telefonía Celular",
        "category": "Contact Center",
        "route": "/llamadas",
        "status": "testing",
        "minRole": "fundador_dev",
        "onlyFounderDev": true,
        "allowedRoles": ["fundador_dev"],
        "maintenance_message": "Módulo de telefonía en calibración previa a apertura operativa."
      },
      "reclasificacion": {
        "id": "reclasificacion",
        "name": "Reclasificación & Triage",
        "category": "Auditoría de Calidad",
        "route": "/reclasificacion",
        "status": "testing",
        "minRole": "fundador_dev",
        "onlyFounderDev": true,
        "allowedRoles": ["fundador_dev"],
        "maintenance_message": "Módulo en fase de desarrollo activo y validación de matriz de incidencias."
      },
      "elecciones": {
        "id": "elecciones",
        "name": "Sala Nacional Electoral",
        "category": "Procesos Electorales",
        "route": "/elecciones",
        "status": "testing",
        "minRole": "fundador_dev",
        "onlyFounderDev": true,
        "allowedRoles": ["fundador_dev"],
        "maintenance_message": "Sala en calibración de franjas horarias y padrón electoral."
      },
      "jade": {
        "id": "jade",
        "name": "JADE — Control & Planificación",
        "category": "Misiones & Rendición",
        "route": "/planificacion",
        "status": "testing",
        "minRole": "fundador_dev",
        "onlyFounderDev": true,
        "allowedRoles": ["fundador_dev"],
        "maintenance_message": "Integrando módulos de planificación territorial con la suite Nexus."
      },
      "ingest": {
        "id": "ingest",
        "name": "Ingesta Masiva de Datos",
        "category": "Infraestructura",
        "route": "/ingest",
        "status": "testing",
        "minRole": "fundador_dev",
        "onlyFounderDev": true,
        "allowedRoles": ["fundador_dev"],
        "maintenance_message": "Herramienta reservada para carga masiva de lotes por el desarrollador."
      },
      "users": {
        "id": "users",
        "name": "Gestión Corporativa de Usuarios",
        "category": "Gobierno RBAC",
        "route": "/users",
        "status": "public",
        "minRole": "coordinador_general",
        "onlyFounderDev": false,
        "allowedRoles": ["fundador_dev", "superadmin", "admin", "coordinador_general"],
        "maintenance_message": "Consola administrativa de cuentas en mantenimiento temporal."
      },
      "profile": {
        "id": "profile",
        "name": "Mi Perfil & Cooldown (7 Días)",
        "category": "Ficha Personal Asys",
        "route": "/profile",
        "status": "public",
        "minRole": "analista_operador",
        "onlyFounderDev": false,
        "allowedRoles": ["fundador_dev", "superadmin", "admin", "coordinador_general", "coordinador", "supervisor", "analista_operador"],
        "maintenance_message": "Edición de ficha personal temporalmente deshabilitada."
      }
    },
    "modals": {
      "workstation_quick_actions": {
        "id": "workstation_quick_actions",
        "name": "Modal: Iniciar Estación de Trabajo",
        "description": "Despacho guiado paso a paso desde el Lobby principal",
        "enabled": true,
        "onlyFounderDev": false,
        "allowedRoles": ["fundador_dev", "superadmin", "admin", "coordinador_general", "coordinador", "supervisor", "analista_operador"]
      },
      "manuales_modal": {
        "id": "manuales_modal",
        "name": "Modal: Manuales Operativos",
        "description": "Botón y visor de guías operativas en barra superior y módulos",
        "enabled": true,
        "onlyFounderDev": false,
        "allowedRoles": ["fundador_dev", "superadmin", "admin", "coordinador_general", "coordinador", "supervisor", "analista_operador"]
      },
      "notificaciones_modal": {
        "id": "notificaciones_modal",
        "name": "Modal: Centro de Notificaciones",
        "description": "Campana de avisos, tareas pendientes y alertas en barra superior",
        "enabled": true,
        "onlyFounderDev": false,
        "allowedRoles": ["fundador_dev", "superadmin", "admin", "coordinador_general", "coordinador", "supervisor", "analista_operador"]
      },
      "encuestas_modal": {
        "id": "encuestas_modal",
        "name": "Modal: Sondeos & Encuestas",
        "description": "Acceso al modal de encuestas operativas, respuestas, resultados e historial",
        "enabled": true,
        "onlyFounderDev": false,
        "allowedRoles": ["fundador_dev", "superadmin", "admin", "coordinador_general", "coordinador", "supervisor", "analista_operador"]
      },
      "emitir_aviso_modal": {
        "id": "emitir_aviso_modal",
        "name": "Modal: Emitir Aviso Transversal",
        "description": "Difusión de comunicados institucionales desde la barra superior y /users",
        "enabled": true,
        "onlyFounderDev": false,
        "allowedRoles": ["fundador_dev", "superadmin", "admin", "coordinador_general", "coordinador", "supervisor"]
      },
      "asys_admin_bridge_modal": {
        "id": "asys_admin_bridge_modal",
        "name": "Modal: Control Rápido ASYS (/users)",
        "description": "Puente de monitoreo y marcaje manual ASYS dentro de Gestión de Usuarios",
        "enabled": true,
        "onlyFounderDev": false,
        "allowedRoles": ["fundador_dev", "superadmin", "admin", "coordinador_general", "coordinador", "supervisor"]
      },
      "module_governance_modal": {
        "id": "module_governance_modal",
        "name": "Modal: Consola Fundador Dev (Módulos y Modales)",
        "description": "Control centralizado de visibilidad por rol (Fundador Dev siempre tiene acceso)",
        "enabled": true,
        "onlyFounderDev": true,
        "allowedRoles": ["fundador_dev"]
      },
      "error_logs_modal": {
        "id": "error_logs_modal",
        "name": "Modal: Registro de Errores & Telemetría Dev",
        "description": "Monitor deduplicado de fallos, ocurrencias, rutas y acciones disparadoras",
        "enabled": true,
        "onlyFounderDev": true,
        "allowedRoles": ["fundador_dev"]
      }
    }
  }'::jsonb,
  'system_seed'
)
ON CONFLICT (config_key) DO NOTHING;
