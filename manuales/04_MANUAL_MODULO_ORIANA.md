# 🟣 MANUAL DEL MÓDULO ORIANA PRO — COMMAND CENTER, TELEGRAM Y REPORTES

**Ruta en Nexus:** `/oriana`  
**Versión:** 5.0.0 · **Actualización:** Diciembre 2026  
**Público:** `Analista - Operador`, `Supervisor`, `Coordinador`, `Coordinador General`, `Admin`, `Superadmin`

---

## 1. Propósito del Módulo

**ORIANA Pro** es el centro de mando de rendición diaria de gestión operativa. Integra captura validada de indicadores, despacho automático a **Telegram** con formato personalizable por modo, **Semáforo en Vivo ASYS ↔ Oriana**, seguimiento de **metas diarias** y exportación gerencial en **Excel multi-hoja (`.xlsx`)**.

---

## 2. Flujo de Trabajo para el Analista - Operador

1. **10 minutos antes de finalizar su jornada** (Esequibo `4:00 PM` o Vicepresidencia `6:00 PM`), ingrese a **Módulo Oriana** (`/oriana`). El acceso es inmediato vía **Nexus SSO**.
2. Seleccione su **Modo de Operación** (ej. *Llamadas*, *Gestión Administrativa*, *Analista*, etc.) y su **Área de Trabajo**.
3. **Validación Matemática Estricta (`Efectivas + Fallidas = Totales`):** Ingrese sus llamadas/gestiones efectivas y fallidas. Oriana calcula y exige coherencia exacta con el total, impidiendo descuadres.
4. **Barra de Progreso frente a Meta Diaria:** Si el modo seleccionado tiene una meta diaria configurada por Administración, verá en tiempo real su porcentaje de avance.
5. **Selector Multiselección de 24 Estados:** Cuando el modo requiere reporte territorial, seleccione uno o varios estados de Venezuela desde el selector estructurado (eliminando errores de escritura manual).
6. Pulse **"Enviar Reporte Diario"**: Oriana almacena el registro en Supabase y despacha automáticamente el mensaje formateado al grupo de **Telegram** correspondiente.

> [!NOTE]
> **Estandarización de Turnos:** Se retiró la antigua casilla *"Trabajé todo el día"*. La jornada oficial queda vinculada directamente a los turnos estándar de ASYS (**Esequibo 9:00 AM–4:00 PM** y **Vicepresidencia 8:00 AM–6:00 PM**).

---

## 3. Semáforo en Vivo ASYS ↔ Oriana (Supervisores y Coordinadores)

En el panel de supervisión de Oriana se cruza automáticamente la asistencia real del día en **ASYS** contra los reportes enviados en **Oriana**:

- 🟢 **Reportó:** Marcó entrada en ASYS hoy y ya envió su reporte en Oriana.
- 🟡 **Pendiente por Reportar:** Está activo en ASYS hoy pero aún no ha enviado su reporte diario en Oriana.
- Permite hacer seguimiento puntual antes de la hora de cierre de cada sede.

---

## 4. Panel de Configuración en 2 Columnas y Personalizador de Telegram

Los roles `Coordinador`, `Coordinador General`, `Admin` y `Superadmin` disponen de un panel de configuración rediseñado en **2 columnas con sub-pestañas** para visualizar y administrar todo sin desplazamientos excesivos:

| Sub-Pestaña | Qué permite configurar |
| :--- | :--- |
| **Modos y Metas** | Crear/editar Modos de Operación y definir la **Meta Diaria** individual por modo. |
| **Indicadores y Variables** | Administrar los indicadores numéricos y variables dinámicas asociadas a cada modo. |
| **Áreas y Acceso** | Agregar/eliminar Áreas de Trabajo y reglas de acceso por rol/supervisión. |
| **Destinatarios Telegram** | Registrar chats/grupos de Telegram por frecuencia (sin duplicados por `chat_id + frecuencia`). |
| **Personalizador de Mensajes Telegram (por Modo)** | Elegir **exactamente qué campos se muestran**, en **qué orden** (subir/bajar), renombrar etiquetas y configurar encabezados/pies para cada modo, con **vista previa fija en vivo** del mensaje tal como llegará a Telegram (por ejemplo: mostrar métricas telefónicas en *Llamadas* y ocultarlas en *Gestión Administrativa* o *Analista*). |

---

## 5. Exportación Gerencial Excel Multi-Hoja (`.xlsx`)

Desde el panel de reportes puede descargar libros Excel nativos con múltiples hojas estructuradas:
1. **Resumen Diario:** Totales consolidados por fecha, modo y sede.
2. **Detalle de Registros:** Todas las filas capturadas con estados seleccionados, indicadores, variables y cumplimiento de meta.
3. **Resumen por Operador:** Acumulado individual de productividad y porcentaje de cumplimiento.

> [!TIP]
> **Variables de Entorno en Producción (Vercel):** Para el despacho automático a Telegram, el proyecto requiere únicamente `ORIANA_TELEGRAM_TOKEN` (y opcionalmente `ORIANA_TELEGRAM_DEFAULT_CHAT_ID`) configurados en Vercel Environment Variables.
