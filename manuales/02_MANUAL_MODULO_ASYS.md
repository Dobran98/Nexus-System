# 🟢 MANUAL DEL MÓDULO ASYS — ASISTENCIA, SEDES, GPS Y CONTROL DE JORNADA

**Ruta en Nexus:** `/asistencia` · **Gestión de Coordinación:** Botón **Gestión ASYS (Sedes, GPS y Justificantes)** · **Puente Admin:** `/users`  
**Versión:** 5.0.0 · **Actualización:** Diciembre 2026  
**Público:** `Analista - Operador`, `Supervisor`, `Coordinador`, `Coordinador General`, `Admin`, `Superadmin`

---

## 1. Propósito y Arquitectura del Módulo

**ASYS Pro** controla la presencia física, puntualidad, distribución semanal por sede, salidas anticipadas, permisos, guardias y suplencias de todo el equipo, operando estrictamente en **Hora Oficial de Venezuela (`America/Caracas`, UTC-4)** y con **paridad 1:1 con Gestión de Usuarios de Nexus (`/users`)**.

```
[Planificador Semanal] ──▶ [Alerta Visual Nexus + Banner Lobby]
                                       │
[Llegada a Sede] ──▶ [Validación GPS por Sede + Tolerancia 0 min] ──▶ [● DENTRO]
                                                                          │
[Salida de Sede] ◀── [Validación Hora Oficial / Justificante] ◀───────────┘
         │
         └──▶ (Si no marca salida) ──▶ [Cron Nocturno 12:10 AM VET: Sin Salida Pend. Reg.]
```

---

## 2. Horarios Oficiales y Doble Geocerca GPS por Sede

ASYS trabaja con dos sedes oficiales configurables y permite añadir horarios/GPS personalizados por **Área de Trabajo**:

| Sede / Modalidad | Entrada Oficial (VET) | Salida Oficial (VET) | Tolerancia Vigente | Geocerca GPS |
| :--- | :---: | :---: | :---: | :--- |
| **🏢 Sede Esequibo (Diurno)** | `09:00 a. m.` | `04:00 p. m.` | **0 min** *(editable)* | Punto Lat/Lng + Radio (m) editable |
| **🏛️ Sede Vicepresidencia (Tiempo Completo)** | `08:00 a. m.` | `06:00 p. m.` | **0 min** *(editable)* | Punto Lat/Lng + Radio (m) editable |
| **📍 Áreas Personalizadas** | Configurable | Configurable | Configurable | Punto Lat/Lng + Radio (m) editable |

> [!IMPORTANT]
> **Validación Dinámica por Sede Asignada:** Al marcar Entrada o Salida, ASYS consulta automáticamente en qué sede está asignado el colaborador esa semana (`asys_distribucion_semanal`), aplica el punto GPS de esa ubicación (cálculo Haversine en metros) y valida su hora exacta de entrada y salida.

---

## 3. Guía Paso a Paso para el Colaborador

1. Revise su **Alerta Visual de Horario Semanal** (al inicio de la semana) y el **Banner de Sede** en el Lobby de Nexus.
2. Al llegar a su sede, entre a `/asistencia` (inicio de sesión automático por **Nexus SSO**).
3. Active el GPS de su teléfono, conceda permisos de cámara/ubicación y escanee el **Código QR Maestro**.
4. **Control de Retardos:** Si marca entrada después de `Hora Oficial + Tolerancia` (con tolerancia `0 min`, desde 1 minuto después), el sistema registra automáticamente el estado **`Retardo`** (o `Fuera de Rango · Retardo` si además excede el radio GPS) indicando los minutos exactos de demora.
5. **Control de Salida Anticipada:** Al escanear su Salida antes de la hora oficial de su sede (`4:00 PM` en Esequibo / `6:00 PM` en Vicepresidencia), ASYS despliega un campo obligatorio para escribir el **motivo o justificante (mínimo 8 caracteres)** y marca el registro como `Salida Anticipada` en estado **`Pendiente`**.

---

## 4. Consola "Gestión ASYS (Sedes, GPS y Justificantes)" (Supervisores, Coordinadores y Admins)

Disponible directamente en la barra superior de `/asistencia` para roles superiores a Analista, organizada en **3 pestañas**:

### Pestaña 1 · Distribución Semanal (Esequibo / Vicepresidencia / Áreas)
- Navegue por semana (anterior, actual `ACTIVA`, o futuras).
- **Distribución Automática por Porcentaje:** Mueva el deslizador (ej. `50% Esequibo · 50% VP`) y pulse **"Distribución Automática"** para generar un borrador equilibrado.
- **Rotación Inteligente:** Pulse **"Rotar vs. Semana Anterior"** para alternar automáticamente a quienes estuvieron en Vicepresidencia hacia Esequibo y viceversa.
- **Ajuste Manual Fino:** Cambie individualmente la sede, área o las horas de entrada/salida de cualquier colaborador antes de publicar.
- **Publicación y Alerta Visual:** Al guardar con la casilla **"Notificar visualmente en pantalla en Nexus"** activa (encendida por defecto), cada colaborador asignado recibe un **popup de alto impacto visual** con su sede, horario y tolerancia, y se sincroniza su perfil activo en ASYS.
- **Exportación Excel:** Descargue la planificación semanal en `.xlsx`.

### Pestaña 2 · Horarios, Tolerancia y GPS
- Edite `Hora de Entrada`, `Hora de Salida` y `Tolerancia (min)` (por defecto **`0`** = puntualidad estricta) de Esequibo, Vicepresidencia y cualquier Área personalizada.
- Configure `GPS Latitud`, `GPS Longitud` y `Radio (m)` de cada ubicación.
- **Botón "📍 Mi GPS":** Estando físicamente en la sede (Esequibo o Vicepresidencia), pulse **"Mi GPS"** para capturar las coordenadas reales exactas con un solo clic y luego presione **Guardar**.

### Pestaña 3 · Justificantes & Cierres Nocturnos
- **Revisión de Salidas Anticipadas:** Filtre por `Pendientes`, `Todas`, `Justificadas`, `No Justificadas` o `Cierres Sin Salida`.
- Para cada salida anticipada puede escribir una observación de coordinación y marcarla con 1 clic como **✅ Justificada** o **❌ No Justificada**.
- **Amonestación Automática Opcional:** Marque la casilla *"Emitir amonestación si No Justificada"* antes de rechazar un justificante para crear automáticamente el acta disciplinaria en `amonestaciones`.
- **Botón "🌙 Ejecutar Cierre Nocturno Ahora":** Ejecuta bajo demanda el mismo proceso que corre automáticamente cada madrugada a las **12:10 AM VET**, cerrando sesiones de días previos que quedaron abiertas como **`Sin Salida - Pendiente de Regularización`** sin inventar horas falsas de salida y enviando alerta a Coordinación.
- **Exportación Excel:** Descargue el histórico de salidas anticipadas y cierres nocturnos en `.xlsx`.

### Pestaña 4 · Reportes & Descargas (Centro Unificado — Idéntico a Nexus `/users`)
- **📊 Nómina Configurable (`.xlsx`):** Botones de inclusión/exclusión por grupo de rol (`Operadores/Analistas`, `Supervisores`, `Coordinadores`, `Coord. General`, `Admins`, `Transitorios/Visitantes`), presets de 1 clic (*Nómina Completa*, *Solo Personal en Sala*, *Solo Operadores*, *Solo Transitorios*) y filtro por Turno (`Mañana`, `Tarde`, `Mixto`, `COMPLETO`).
- **📅 Asistencia Diaria / Rango (`.xlsx` — 3 Hojas):** Preserva intactos **Institución (Procedencia)** y **Turno (`Mañana`, `Tarde`, `Mixto`, `COMPLETO`)**, e incluye el **Área de Trabajo semanal (`Esequibo` / `VP`)**, horas trabajadas vs. horas hábiles y **% de Efectividad** en las hojas *Asistencia Detallada*, *Ubicación por Semana* y *Resumen por Operador*.
- **⏱️ Reporte de Horas y Efectividad (`.xlsx`):** Compara horas trabajadas frente a horas hábiles esperadas según el espacio laboral semanal (`Esequibo 7h/día` · `VP 10h/día`) preservando Institución y Turno.
- **📋 Justificantes & Cierres (`.xlsx`):** Salidas anticipadas y cierres nocturnos con estatus de revisión y observaciones.

---

## 5. Centralización de Usuarios, Rol Transitorio y Reportes Excel

- **Sin gestión duplicada en ASYS:** La creación, edición, suspensión y eliminación de usuarios se realiza **exclusivamente en Gestión de Usuarios de Nexus (`/users`)**, propagándose en tiempo real a ASYS.
- **Rol `Visitante / Transitorio` (Solo Nómina):** Los usuarios asignados a este rol no hacen vida operativa en sala, por lo que quedan excluidos automáticamente de asistencia diaria, ausencias, horas y planificación semanal, permaneciendo disponibles exclusivamente en la descarga de **Nómina Completa** o al activar el botón **Transitorios / Visitantes**.
- **Separación de Institución vs. Área de Trabajo:** El campo `Institución` conserva siempre la **institución de procedencia** de cada colaborador (ej. *Futuro*, *Venezuela Joven*, *Comunas*, *Consejo Federal de Gobierno*) y `Turno` conserva su turno (`Mañana`, `Tarde`, `Mixto`, `COMPLETO`); el espacio laboral (`Esequibo` / `VP`) se almacena en su propio campo para delimitar horario oficial, geocerca GPS y efectividad horaria.
