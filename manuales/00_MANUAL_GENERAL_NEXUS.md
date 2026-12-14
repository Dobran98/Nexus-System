# 📘 MANUAL GENERAL DEL ECOSISTEMA NEXUS SYSTEM

**Versión del Documento:** 5.0.0 · **Actualización:** Diciembre 2026  
**Arquitectura:** Next.js 14 (App Router) · Supabase PostgreSQL 15 + Realtime · Vercel Serverless + Cron · Android Nativo (Kotlin + Jetpack Compose)  
**Clasificación:** Documentación Maestra Corporativa — Todos los Niveles

---

## 1. Visión General y Mapa del Ecosistema

**NEXUS SYSTEM — Ecosistema de Operaciones** es la Intranet Corporativa Unificada que centraliza la gestión de identidad (1:1 en todos los módulos), control de asistencia multi-sede con geocerca GPS (**ASYS**), operaciones telefónicas celulares sin PBX (**BRIANA**), reportes operativos automatizados con Telegram (**ORIANA Pro**), triage de incidencias, planificación territorial y gobernanza integral de personal.

```
╔══════════════════════════════════════════════════════════════════════════════╗
║                 NEXUS — ECOSISTEMA DE OPERACIONES (SSO)                      ║
║  Identidad Única (@username) · Banner Sede Semanal · DENTRO/FUERA · Docs     ║
╠═══════════════╦═══════════════╦═══════════════╦═══════════════╦══════════════╣
║  🟢 ASYS Pro  ║  🔵 BRIANA    ║  🟣 ORIANA Pro║  🟡 RECLASIF. ║  💎 JADE     ║
║  QR + GPS     ║  SIM Samsung  ║  Telegram +   ║  Triage &     ║  Misiones &  ║
║  Sedes/Retard.║  & WhatsApp   ║  Semáforo ASYS║  Auditoría    ║  Rendición   ║
╠═══════════════╩═══════════════╩═══════════════╩═══════════════╩══════════════╣
║  🗳️ ELECCIONES (335 Mun.) · 📋 ENCUESTAS · 👤 /users (Nómina/Excel) · 🐞 LOGS ║
╚══════════════════════════════════════════════════════════════════════════════╝
```

### Catálogo de Módulos Activos e Integrados

| Módulo | Ruta Interna | Propósito Principal | Tecnología Base |
| :--- | :--- | :--- | :--- |
| **ASYS Pro** | `/asistencia` | Control QR + Doble Geocerca GPS (Esequibo 9am–4pm / Vicepresidencia 8am–6pm), detección de retardos (tolerancia configurable, actual 0 min), justificantes de salida anticipada, cierre nocturno automático sin horas falsas y alertas visuales semanales | Next.js + Supabase + Vercel Cron + SSO |
| **ORIANA Pro** | `/oriana` | Reportes diarios con despacho automático a Telegram personalizable por modo, validación `Efectivas + Fallidas = Totales`, selector de 24 estados, metas diarias, semáforo en vivo ASYS↔Oriana y exportación Excel multi-hoja | SPA + Supabase + Telegram Bot API + XLSX |
| **BRIANA** | `/llamadas` | Marcador Remoto PC ↔ Samsung (SIM y WhatsApp), tipificación obligatoria y Dashboard Realtime | Next.js + Supabase Realtime + APK Kotlin |
| **RECLASIFICACIÓN** | `/reclasificacion` | Triage ágil de incidencias sin bloqueo de Excel y reparto equitativo | Next.js + API Supabase + RPC |
| **JADE** | `/planificacion` | Planificación territorial, misiones, Classroom y rendición | GAS Bridge + BD Planificación |
| **ELECCIONES** | `/elecciones` | Sala Nacional Electoral por franjas horarias (9AM – 8PM) | Next.js + API Electoral |
| **ENCUESTAS** | Modal `/#encuestas` | Sondeos de clima laboral (crear, editar, ocultar/mostrar, segmentar por rol, historial y exportar respuestas) | Modal React + `/api/encuestas` |
| **GOBERNANZA** | `/users` & Modales | Centro único de identidades (`@impress.com` / `@gmail.com`) con paridad 1:1, Excel de Nómina y Asistencia, Archivo Histórico Dev, Registro de Errores y Feature Flags | Next.js + Supabase Admin + RBAC |

---

## 2. Matriz Jerárquica de Roles (RBAC — 6 Niveles)

El sistema gobierna el acceso mediante una jerarquía estricta ordenada **del nivel más bajo al más alto**, centralizada en `@/lib/rbac`:

| Nivel | Rol Técnico | Nombre en Plataforma | Rango & Privilegios |
| :---: | :--- | :--- | :--- |
| **1** | `analista_operador` / `multi_operator` | **Analista - Operador** | Rol operativo base unificado. Acceso a Asys (marcaje QR/GPS, vista de sede semanal), Oriana (reporte diario), Briana, Encuestas y Manuales filtrados por sus módulos visibles. |
| **2** | `supervisor` | **Supervisor** | Monitoreo de sala, Gestión ASYS (Sedes, GPS y Justificantes), Monitor Puente ASYS, revisión de salidas anticipadas y seguimiento de equipo. |
| **3** | `coordinador` | **Coordinador** | Planificación semanal Esequibo/Vicepresidencia, configuración de GPS y tolerancia, personalización de mensajes Telegram en Oriana, creación y edición de encuestas. |
| **4** | `coordinador_general` | **Coordinador General** | **Mismo rango que Admin.** Administración integral de personal en `/users`, descargas Excel de Nómina y Asistencia, auditoría global y tableros ejecutivos. |
| **4** | `admin` / `module_admin` | **Admin** | **Mismo rango que Coordinador General.** Gestión centralizada de usuarios, suspensiones rápidas, asignaciones y emisión de directrices. |
| **5** | `superadmin` | **Superadmin** | Rango técnico superior delegable. Puede crear nuevos `Superadmin`, emitir avisos globales, ejecutar purgas Lifecycle y gobernar módulos. |
| **6** | `fundador_dev` | **Fundador Dev** | **Exclusivo del Desarrollador Fundador.** Control absoluto sobre arquitectura, Consola de Gobernanza (módulos, modales y manuales), Registro de Errores y Archivo Histórico Dev. |

> [!IMPORTANT]
> **Gobierno Sigiloso (Stealth Governance):** Las cuentas `Fundador Dev` y `Superadmin` son completamente invisibles en listados, buscadores, tablas y reportes de Nómina/Asistencia para cualquier rol de nivel 1 a 4.

---

## 3. Arquitectura de Identidad Única (Paridad 1:1) y Seamless SSO

1. **Nexus `/users` es la única fuente de verdad** para crear, editar, suspender o eliminar usuarios (con selector de dominio `@impress.com` o `@gmail.com`).
2. Todo cambio en `/users` se replica automáticamente en `auth.users`, `public.profiles`, `public.usuarios`, **ASYS** y **Oriana**.
3. Al suspender o eliminar un usuario, su cuenta y su historial operativo se transfieren automáticamente al **Archivo Histórico (exclusivo Fundador Dev)** para mantener limpias la Nómina y la Asistencia activa sin perder trazabilidad.
4. El inicio de sesión único (**Seamless SSO**) sincroniza la sesión en todos los módulos mediante cookies seguras (`HTTPOnly`), firmando cada acción con el identificador **`@username`**.

---

## 4. Modales Corporativos, Manuales por Permiso y Observabilidad

- **📖 Manuales In-System Filtrados por Permiso (`ModuleManualModal`):** Cada usuario visualiza únicamente los manuales de los módulos habilitados para su rol (y el Fundador Dev puede mostrar u ocultar manuales/modales desde Gobernanza).
- **📅 Alertas Visuales de Horario Semanal (`GlobalNotificationOverlay` + Banner en Lobby):** Al publicar la distribución semanal en ASYS, cada colaborador recibe una tarjeta modal de alto impacto con su sede (`Esequibo` o `Vicepresidencia`), horario oficial y tolerancia vigente, además de un banner fijo en el Lobby durante toda la semana.
- **📢 Emitir Aviso (`EmitirAvisoModal`):** Comunicados Globales, Por Rol o Individuales con soporte de alerta flotante inmediata.
- **🐞 Registro Deduplicado de Errores (`ErrorLogsButton`):** Captura y agrupa incidencias de producción contabilizando ocurrencias, ruta y descripción para corrección rápida del equipo técnico.
- **🎛️ Consola de Gobernanza (`ModuleGovernanceModal`):** Control en vivo de *Feature Flags* (`Público`, `Solo Pruebas Dev`, `Mantenimiento`) para módulos, modales y manuales.

---

## 5. Automatizaciones Nocturnas (Vercel Cron — Hora Oficial Venezuela VET)

| Job Cron | Horario (VET / UTC) | Función |
| :--- | :--- | :--- |
| **Cierre Nocturno ASYS** (`/api/asys/cron/night-close`) | 12:10 AM VET (`10 4 * * *`) | Detecta jornadas de días anteriores con `Entrada` y sin `Salida`, registra `Cierre Automático` con estado `Sin Salida - Pendiente de Regularización` (sin inventar hora falsa) y alerta a Coordinadores/Admins. |
| **Ciclo de Vida 500 MB** (`/api/admin/lifecycle`) | 12:00 AM VET (`0 4 * * *`) | Compactación y purga controlada de logs > 90 días para mantener Supabase optimizado. |
