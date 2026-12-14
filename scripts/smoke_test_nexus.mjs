import fs from 'fs';
import vm from 'vm';
import path from 'path';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://pzkqjdkphcwmblbyorbr.supabase.co';
const ANON_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InB6a3FqZGtwaGN3bWJsYnlvcmJyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTM5NzE1NjEsImV4cCI6MjEwOTU0NzU2MX0.g2PTG7bzasuMj5Z_UoOrBmEDkLgUTTfT-pMtcs_EgoE';

let failures = 0;
function pass(msg) {
  console.log(`  [PASS] ${msg}`);
}
function fail(msg) {
  console.error(`  [FAIL] ${msg}`);
  failures++;
}

async function checkSecurityRls() {
  console.log('\n=== 1. Verificación RLS (anon bloqueado en tablas sensibles PII/HR) ===');
  const protectedTables = [
    'usuarios',
    'asistencias',
    'permisos',
    'guardias',
    'suplencias',
    'amonestaciones',
    'solicitudes_manuales',
    'solicitudes_eliminacion',
    'horarios_usuarios',
  ];

  for (const tbl of protectedTables) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${tbl}?select=*&limit=1`, {
      headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}` },
    });
    if (res.status === 401 || res.status === 403) {
      pass(`anon bloqueado en ${tbl} (HTTP ${res.status})`);
    } else {
      const body = await res.json().catch(() => []);
      if (Array.isArray(body) && body.length === 0) {
        pass(`anon sin acceso a filas en ${tbl} (0 filas)`);
      } else {
        fail(`anon pudo leer datos en ${tbl}! HTTP ${res.status}`);
      }
    }
  }

  console.log('\n=== 2. Verificación lectura de tablas de configuración pública ===');
  for (const tbl of ['configuracion', 'areas_trabajo', 'reglas_acceso', 'config_horarios']) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${tbl}?select=*&limit=2`, {
      headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}` },
    });
    if (res.status === 200) {
      const rows = await res.json();
      pass(`${tbl} accesible (HTTP 200, ${Array.isArray(rows) ? rows.length : 0} filas muestra)`);
    } else {
      fail(`${tbl} devolvió HTTP ${res.status}`);
    }
  }
}

function checkEmbeddedSpaSyntax() {
  console.log('\n=== 3. Verificación sintáctica de SPAs embebidas (ASYS, Oriana, Briana) ===');
  const root = process.cwd();

  // Oriana app.js
  const orianaJs = path.join(root, 'apps/admin-portal/public/oriana/js/app.js');
  try {
    new vm.Script(fs.readFileSync(orianaJs, 'utf8'), { filename: 'oriana/app.js' });
    pass('oriana/js/app.js sintaxis válida');
  } catch (e) {
    fail(`oriana/js/app.js error sintáctico: ${e.message}`);
  }

  // ASYS & Briana inline scripts
  for (const rel of ['apps/admin-portal/public/asys/index.html', 'apps/admin-portal/public/briana/index.html']) {
    const html = fs.readFileSync(path.join(root, rel), 'utf8');
    const matches = [...html.matchAll(/<script(\b[^>]*)>([\s\S]*?)<\/script>/gi)];
    let count = 0;
    try {
      matches.forEach((m, idx) => {
        if (!/\bsrc\s*=/i.test(m[1])) {
          new vm.Script(m[2], { filename: `${rel}#${idx}` });
          count++;
        }
      });
      pass(`${rel} (${count} bloques inline válidos)`);
    } catch (e) {
      fail(`${rel} error sintáctico: ${e.message}`);
    }
  }
}

await checkSecurityRls();
checkEmbeddedSpaSyntax();

console.log(`\nResultado Smoke Test Nexus: ${failures === 0 ? 'TODO EN VERDE' : failures + ' FALLO(S)'}`);
process.exit(failures === 0 ? 0 : 1);
