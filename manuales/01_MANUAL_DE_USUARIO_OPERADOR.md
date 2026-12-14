# 👤 MANUAL DE USUARIO Y OPERADOR — NEXUS INTRANET

**Dirigido a:** `Analista - Operador` y `Supervisor`  
**Versión:** 5.0.0 · **Actualización:** Diciembre 2026

---

## 1. Primer Acceso e Identidad Digital

1. Abra el portal corporativo **Nexus — Ecosistema de Operaciones** en su navegador.
2. Ingrese su correo registrado (`@impress.com` o `@gmail.com`) y su contraseña asignada.
3. En la **Barra Superior (Navbar)** verificará su **Nombre Completo**, su identificador técnico **`@username`** en azul y su **Rol**.

> [!TIP]
> **¿Por qué es importante su `@username`?** Cada marcaje QR/GPS en ASYS, cada reporte diario en Oriana y cada encuesta queda firmado con su identidad única.

---

## 2. Tu Sede y Horario Semanal (Alerta Visual + Banner en Lobby)

Cuando Coordinación publica la distribución semanal en **ASYS**, recibirá dos recordatorios visuales claros para que no exista confusión de sede ni horario:

1. **Modal Visual de Confirmación en Pantalla:** Aparece automáticamente sobre Nexus con color diferenciado según su ubicación asignada:
   - 🏢 **Azul (Sede Esequibo):** Horario oficial **09:00 a. m. – 04:00 p. m.** (VET).
   - 🏛️ **Violeta (Sede Vicepresidencia):** Horario oficial **08:00 a. m. – 06:00 p. m.** (VET).
   - 📍 **Verde (Área Personalizada):** Horario específico asignado a su área.
   Pulse **"Confirmar mi Horario Semanal"** tras leerlo.
2. **Banner Permanente en el Lobby:** Durante toda la semana verá en la parte superior de su Estación de Trabajo la tarjeta con su sede asignada, hora oficial de entrada/salida y la tolerancia vigente (actualmente **0 min**).

---

## 3. Mi Estación de Trabajo & Indicador DENTRO / FUERA

En el panel **"Mi Estación de Trabajo & Puesto Operativo"** verá únicamente los módulos habilitados para su perfil:

| Módulo | Indicador | Qué hacer |
| :--- | :--- | :--- |
| **1. Asistencia ASYS** | `● DENTRO` / `● FUERA` | Pulse **Marcar Ahora** al llegar a su sede (con GPS encendido) y **Marcar Salida** al finalizar su turno. |
| **2. Analítica ORIANA** | `Reporte Diario` | 10 minutos antes de retirarse, cargue su reporte diario con validación `Efectivas + Fallidas = Totales` y selector de estados. |
| **3. Telefonía BRIANA** *(si habilitado)* | `Samsung SIM / WA` | Vincule los 4 dígitos del código `BRN-XXXX` en `/llamadas` para gestionar llamadas. |

### Estados en Tiempo Real (Hora Oficial Venezuela — VET)
- 🟢 **`● DENTRO (Entrada 08:58 a. m.)`**: Jornada activa en sede.
- ⚫ **`● FUERA (Salida 04:02 p. m.)`**: Jornada concluida correctamente.
- 🟡 **`● FUERA · EN ESPERA DE ENTRADA`**: Pendiente por escanear el Código QR de entrada.

---

## 4. Reglas Clave de Puntualidad y Salida Anticipada (ASYS)

- **Puntualidad Estricta (Tolerancia actual: 0 min):** Toda entrada registrada después de la hora oficial de su sede asignada (ej. 09:01 AM en Esequibo o 08:01 AM en Vicepresidencia) queda registrada automáticamente como **`Retardo`** con los minutos exactos de retraso.
- **Geocerca GPS por Sede:** Su ubicación GPS se valida automáticamente contra las coordenadas configuradas para la sede donde fue asignado esa semana.
- **Justificante Obligatorio de Salida Anticipada:** Si marca salida antes de su hora oficial (4:00 PM en Esequibo / 6:00 PM en Vicepresidencia), el sistema le solicitará obligatoriamente un **motivo o justificante (mínimo 8 caracteres)**. Su registro quedará como `Salida Anticipada` pendiente de revisión por Coordinación.
- **No olvide marcar su salida:** Si omite marcar salida al finalizar la jornada, el **Cierre Nocturno Automático (12:10 AM VET)** cerrará la sesión como `Sin Salida - Pendiente de Regularización` (sin inventar una hora de salida) y notificará a Coordinación.

---

## 5. Reporte Diario en ORIANA Pro

1. Ingrese a **Módulo Oriana** (`/oriana`) 10 minutos antes de culminar su turno.
2. Seleccione su **Modo de Operación** y **Área de Trabajo**.
3. Ingrese sus métricas verificando que **Efectivas + Fallidas = Totales** (el sistema valida la suma automáticamente y le muestra su avance respecto a la meta diaria del modo).
4. Si aplica, marque los estados atendidos en el **selector multiselección de los 24 estados de Venezuela**.
5. Pulse **"Enviar Reporte"**: el sistema guarda en Supabase y despacha el reporte automáticamente al grupo oficial de **Telegram**.

---

## 6. Encuestas, Manuales y Mi Perfil (`/profile`)

- **📋 Encuestas:** Responda los sondeos asignados a su rol desde el botón **Encuestas** del Navbar.
- **📖 Manuales:** Consulte las guías rápidas desde **Manuales** (solo verá los manuales de los módulos habilitados para su usuario).
- **👤 Mi Perfil (`/profile`):** Puede actualizar su teléfono o dirección una vez cada **7 días calendario** (cooldown de seguridad).

---

## 7. Checklist Diario del Operador

1. **[ ]** Verificar en el Banner del Lobby su sede asignada de la semana (`Esequibo 9am–4pm` o `Vicepresidencia 8am–6pm`).
2. **[ ]** Activar GPS y escanear el QR de **Entrada** en ASYS antes de la hora oficial (tolerancia: 0 min).
3. **[ ]** Revisar **Notificaciones** y **Encuestas** pendientes.
4. **[ ]** 10 minutos antes de salir, enviar su reporte diario en **Oriana** (confirmar `Efectivas + Fallidas = Totales`).
5. **[ ]** Escanear el QR de **Salida** en ASYS (si sale antes de la hora oficial, ingresar justificante obligatorio) y verificar estado `● FUERA`.
