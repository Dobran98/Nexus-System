# 🛡️ MANUAL DE ENCUESTAS, GOBERNANZA, REPORTES Y RBAC

**Dirigido a:** `Coordinador`, `Coordinador General`, `Admin`, `Superadmin`, `Fundador Dev`  
**Versión:** 5.0.0 · **Actualización:** Diciembre 2026  
**Rutas & Modales:** `/users`, **Monitor ASYS**, **Encuestas**, **Emitir Aviso**, **Registro de Errores**, **Gobernanza (Feature Flags)**

---

## 1. Gestión Corporativa Centralizada de Personal (`/users`)

**Nexus `/users`** es el único centro de administración de identidades del ecosistema (paridad estricta 1:1 con **ASYS** y **Oriana**). Sus botones de acción están ubicados en una barra limpia debajo del buscador para acceso sin recortes:

- **Crear Usuario (`@impress.com` / `@gmail.com`):** Permite escribir el nombre de usuario y elegir el dominio desde un desplegable (`@impress.com` o `@gmail.com`), asignar rol RBAC, turno, áreas y fotografía corporativa.
- **Editar / Suspender Acceso en 1 Clic / Eliminar:**
  - Suspender un acceso bloquea inmediatamente el inicio de sesión (`is_active = false`) y retira al usuario de la nómina y asistencia activas.
  - Tanto las bajas como las suspensiones trasladan el historial del usuario al **Archivo Histórico (exclusivo Fundador Dev)** para nunca perder trazabilidad ni contaminar los reportes vigentes.
- **Rol `Visitante / Transitorio` (`transitorio`):** Rol dedicado para personal que permanece en el sistema exclusivamente por tema de nómina y no hace vida en sala (excluido automáticamente de asistencia, ausencias y semáforo Oriana, incluido al elegir **Nómina Completa** o activar el filtro **Transitorios / Visitantes**).
- **Centro Unificado de Descargas Excel (Idéntico en `/users` y en ASYS):**
  - **Descargar Nómina (`.xlsx`):** Con botones para incluir o excluir roles (`Operadores/Analistas`, `Supervisores`, `Coordinadores`, `Coord. General`, `Admins`, `Transitorios/Visitantes`), presets rápidos y filtro por turno (`Mañana`, `Tarde`, `Mixto`, `COMPLETO`), excluyendo siempre Superadmin, Fundador y suspendidos.
  - **Descargar Asistencia (`.xlsx`):** Día, semana, mes o rango de fechas con 3 hojas (*Asistencia Detallada*, *Ubicación por Semana*, *Resumen por Operador*), preservando **Institución de Procedencia**, **Turno** y **Área de Trabajo (`Esequibo` / `VP`)**.
  - **Descargar Horas y Efectividad (`.xlsx`):** Horas trabajadas vs. horas hábiles esperadas según espacio laboral y `% Efectividad Horaria`.
  - **Descargar Justificantes y Cierres (`.xlsx`):** Salidas anticipadas y cierres nocturnos.
- **Archivo Histórico Dev (exclusivo Fundador Dev):** Consulta y exportación de usuarios eliminados/suspendidos y su histórico de asistencias archivadas.
- **Liberar Cooldown (7 Días):** Desbloquea la edición del perfil en `/profile` cuando se requiere un cambio urgente.

> [!CAUTION]
> **Gobierno Sigiloso (Stealth Governance):** Ningún `Admin` o `Coordinador General` puede visualizar, editar ni asignar cuentas `Superadmin` o `Fundador Dev`.

---

## 2. Sistema de Encuestas Corporativas (`Nexus Surveys`)

Disponible desde el botón **Encuestas** del Navbar (`EncuestasModal`):

1. **Para Analistas y Supervisores:** Responden únicamente las encuestas activas dirigidas a su rol/audiencia (estrellas 1–5, opción múltiple y texto abierto).
2. **Para Coordinadores, Coordinadores Generales, Admins y Superadmins:**
   - **Crear y Editar Encuestas:** Título, categoría, vigencia, **audiencia objetivo** (todos o roles específicos) y constructor dinámico de preguntas.
   - **Activar / Ocultar (Mostrar / Desactivar):** Alternar visibilidad de encuestas sin perder sus respuestas, además de abrir/cerrar recepción o eliminar sondeos.
   - **Historial, Analítica y Descarga de Data:** Visualizar métricas en vivo, consultar el historial completo de encuestas y descargar todas las respuestas en **Excel/CSV**.

---

## 3. Emisión de Avisos Transversales (`Emitir Aviso`) y Alertas Visuales

El modal **Emitir Aviso** (`EmitirAvisoModal` + `GlobalNotificationOverlay`) permite enviar comunicados:
- **Alcance:** 🌐 Global, 👤 Individual o 👥 Por Rol.
- **Alerta Flotante Inmediata (`Popup`):** Muestra un modal prioritario encima de cualquier vista abierta exigiendo confirmación de lectura.
- **Alertas Automáticas ASYS:** Al publicar una distribución semanal en ASYS, Nexus genera automáticamente alertas visuales colorizadas (Esequibo azul / Vicepresidencia violeta) para cada colaborador asignado.

---

## 4. Registro Deduplicado de Errores (`ErrorLogsButton`)

Accesible para `Fundador Dev` y roles autorizados en Gobernanza:
- Agrupa automáticamente errores ocurridos en producción por **huella única** (acción/ruta + mensaje), incrementando un **contador de ocurrencias** en lugar de duplicar miles de filas.
- Permite filtrar por módulo/estado, inspeccionar contexto técnico y marcar errores como **Resueltos**.

---

## 5. Consola de Gobernanza de Módulos, Modales y Manuales (`Feature Flags`)

Exclusiva para `Fundador Dev` (y `Superadmin` en controles delegados) desde el botón **Módulos** (`ModuleGovernanceModal`):
- **Estados por Módulo:** 🟢 `Público`, 🟡 `Solo Pruebas Dev` (invisible y bloqueado para los demás roles) y 🔴 `Mantenimiento`.
- **Gobernanza de Modales:** Define exactamente qué roles pueden ver y abrir cada modal del sistema (Encuestas, Manuales, Emitir Aviso, Notificaciones, Estación de Trabajo, Gobernanza, Logs de Errores).
- **Manuales Dinámicos por Permiso:** Los usuarios ven automáticamente en **Manuales** únicamente la documentación de los módulos habilitados para su perfil (o el subconjunto explícitamente autorizado desde Gobernanza).
