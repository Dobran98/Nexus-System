'use client';

import { useState, useEffect } from 'react';
import { createSupabaseBrowserClient } from '@intranet/auth/client';
import {
  ShieldCheck,
  ArrowRight,
  Lock,
  Mail,
  Building2,
  Eye,
  EyeOff,
  AlertTriangle,
  Sparkles,
} from 'lucide-react';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('error') === 'account_suspended') {
      setError('Su acceso al sistema ha sido suspendido por la Administración. Contacte a Coordinación.');
    }
  }, []);

  const applyDomainShortcut = (domain: '@impress.com' | '@gmail.com') => {
    const clean = email.trim().replace(/\s+/g, '');
    if (!clean) {
      setEmail(domain);
      return;
    }
    const local = clean.split('@')[0];
    setEmail(`${local}${domain}`);
  };

  const handlePasswordKeyEvent = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (typeof e.getModifierState === 'function') {
      setCapsLockOn(e.getModifierState('CapsLock'));
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const normalizedEmail = email.trim().toLowerCase();
    const supabase = createSupabaseBrowserClient();
    const { data: signInData, error: authError } = await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password,
    });

    if (authError) {
      const msgLow = String(authError.message || '').toLowerCase();
      if (msgLow.includes('banned') || msgLow.includes('suspend')) {
        setError('Su acceso al sistema ha sido suspendido por la Administración. Contacte a Coordinación.');
      } else {
        setError('Credenciales no válidas. Verifique su correo registrado y contraseña.');
      }
      setLoading(false);
      return;
    }

    // Doble verificación de estado activo en profiles
    if (signInData?.user?.id) {
      try {
        const { data: prof } = await (supabase.from('profiles') as any)
          .select('is_active')
          .eq('id', signInData.user.id)
          .maybeSingle();
        if (prof && prof.is_active === false) {
          await supabase.auth.signOut();
          setError('Su acceso al sistema ha sido suspendido por la Administración. Contacte a Coordinación.');
          setLoading(false);
          return;
        }
      } catch {}
    }

    const params = new URLSearchParams(window.location.search);
    const redirectTo = params.get('redirectTo') || '/';
    window.location.href = redirectTo;
  };

  return (
    <main className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-4 sm:p-6 lg:p-8 relative overflow-hidden">
      {/* Fondo técnico corporativo con cuadrícula sutil y halos de profundidad */}
      <div
        className="absolute inset-0 opacity-[0.07] pointer-events-none"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(148,163,184,0.35) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.35) 1px, transparent 1px)',
          backgroundSize: '42px 42px',
        }}
      />
      <div className="absolute -top-24 -left-24 w-[28rem] h-[28rem] bg-blue-600/15 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-24 -right-24 w-[28rem] h-[28rem] bg-indigo-600/15 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[36rem] h-[36rem] bg-cyan-500/5 rounded-full blur-3xl pointer-events-none" />

      {/* Contenedor Principal */}
      <div className="w-full max-w-5xl relative z-10 flex flex-col items-center animate-in fade-in slide-in-from-bottom-2 duration-500">
        {/* ── TARJETA DUAL-PANE EJECUTIVA ── */}
        <div className="w-full bg-slate-900/90 border border-slate-800/90 ring-1 ring-white/10 rounded-[28px] shadow-[0_24px_80px_rgba(2,6,23,0.75)] overflow-hidden backdrop-blur-xl grid grid-cols-1 lg:grid-cols-12 min-h-[540px]">
          {/* ── CABECERA MÓVIL CON LOGO OFICIAL (VISIBLE SOLO EN TELÉFONOS/TABLETS) ── */}
          <div className="lg:hidden relative bg-gradient-to-br from-white via-slate-50 to-slate-200 px-6 py-5 border-b border-slate-800/70 flex items-center justify-center">
            <img
              src="/images/nexus-login-logo.jpg"
              alt="Sala del Sistema del Gobierno Popular — Ecosistema de Operaciones"
              className="max-h-28 w-auto object-contain rounded-xl"
            />
          </div>

          {/* ── PANEL IZQUIERDO ESCRITORIO: PORTADA INSTITUCIONAL REFINADA ── */}
          <div className="hidden lg:flex lg:col-span-6 relative flex-col justify-between overflow-hidden bg-gradient-to-br from-white via-slate-50 to-slate-200 border-r border-slate-800/80 p-8">
            {/* Acento superior sutil */}
            <div className="flex items-center justify-between relative z-10">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-900/5 border border-slate-900/10 text-[10px] font-bold uppercase tracking-[0.2em] text-slate-700">
                <Sparkles className="w-3 h-3 text-blue-600" />
                Intranet Unificada
              </span>
              <span className="text-[10px] font-mono font-semibold text-slate-500">v4.1 · SSO</span>
            </div>

            {/* Logo central con respiración y nitidez total */}
            <div className="relative z-10 flex-1 flex items-center justify-center py-4">
              <img
                src="/images/nexus-login-logo.jpg"
                alt="Sala del Sistema del Gobierno Popular — Ecosistema de Operaciones"
                className="w-full max-w-[400px] h-auto object-contain drop-shadow-[0_10px_25px_rgba(15,23,42,0.08)] transition-transform duration-500 hover:scale-[1.02] select-none"
              />
            </div>

            {/* Pie discreto de confianza del panel izquierdo */}
            <div className="relative z-10 pt-4 border-t border-slate-300/70 flex items-center justify-between text-[11px] font-semibold text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <span>ASYS · Oriana · Gestión Central</span>
              </span>
              <span className="font-mono text-[10px] text-slate-500">TLS / JWT</span>
            </div>

            {/* Sutil viñeta en el borde derecho para transición armónica hacia el panel oscuro */}
            <div className="absolute inset-y-0 right-0 w-10 bg-gradient-to-r from-transparent to-slate-950/10 pointer-events-none" />
          </div>

          {/* ── PANEL DERECHO: FORMULARIO DE ACCESO NEXUS ── */}
          <div className="lg:col-span-6 p-7 sm:p-10 flex flex-col justify-center space-y-6 bg-gradient-to-b from-slate-900/95 to-slate-950/95">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-950/60 border border-blue-800/50 text-[11px] font-bold tracking-wider text-blue-300 uppercase">
                <Building2 className="w-3.5 h-3.5 text-blue-400" />
                <span>Autenticación Única (SSO)</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight pt-1">
                Iniciar Sesión
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                Ingrese con su correo registrado (
                <span className="text-blue-400 font-semibold">@impress.com</span> o{' '}
                <span className="text-blue-400 font-semibold">@gmail.com</span>) para acceder automáticamente a sus módulos autorizados.
              </p>
            </div>

            {error && (
              <div className="p-3.5 bg-rose-950/75 border border-rose-800/80 rounded-xl text-rose-200 text-xs flex items-start gap-2.5 animate-in fade-in">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{error}</span>
              </div>
            )}

            <form onSubmit={handleLogin} className="space-y-4">
              {/* Campo Correo con atajos rápidos de dominio */}
              <div className="space-y-1.5">
                <label
                  htmlFor="email"
                  className="block text-xs font-semibold text-slate-300 uppercase tracking-wider"
                >
                  Correo Electrónico
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                    <Mail className="h-4 w-4" />
                  </div>
                  <input
                    id="email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="usuario@impress.com"
                    className="w-full pl-10 pr-4 py-2.5 bg-slate-950/80 border border-slate-700/80 rounded-xl text-white placeholder-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/80 focus:border-blue-500 transition-all"
                  />
                </div>
                <div className="flex items-center justify-between pt-0.5">
                  <span className="text-[10px] text-slate-500">Autocompletar dominio:</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => applyDomainShortcut('@impress.com')}
                      className="px-2 py-0.5 rounded-md bg-slate-800/90 hover:bg-blue-950 border border-slate-700 hover:border-blue-600/70 text-[10px] font-mono text-cyan-300 transition-colors cursor-pointer"
                    >
                      @impress.com
                    </button>
                    <button
                      type="button"
                      onClick={() => applyDomainShortcut('@gmail.com')}
                      className="px-2 py-0.5 rounded-md bg-slate-800/90 hover:bg-blue-950 border border-slate-700 hover:border-blue-600/70 text-[10px] font-mono text-slate-300 hover:text-cyan-300 transition-colors cursor-pointer"
                    >
                      @gmail.com
                    </button>
                  </div>
                </div>
              </div>

              {/* Campo Contraseña con botón Ver/Ocultar + indicador Bloq Mayús */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="password"
                    className="block text-xs font-semibold text-slate-300 uppercase tracking-wider"
                  >
                    Contraseña
                  </label>
                  {capsLockOn && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-300 bg-amber-950/70 border border-amber-800/60 px-2 py-0.5 rounded-full">
                      <AlertTriangle className="w-3 h-3" />
                      Bloq Mayús activo
                    </span>
                  )}
                </div>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                    <Lock className="h-4 w-4" />
                  </div>
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onKeyUp={handlePasswordKeyEvent}
                    onKeyDown={handlePasswordKeyEvent}
                    placeholder="••••••••••••"
                    className="w-full pl-10 pr-11 py-2.5 bg-slate-950/80 border border-slate-700/80 rounded-xl text-white placeholder-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/80 focus:border-blue-500 transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    tabIndex={-1}
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full mt-2 py-3 px-4 bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-500 hover:from-blue-500 hover:to-indigo-500 disabled:opacity-50 text-white font-bold rounded-xl transition-all text-sm shadow-lg shadow-blue-900/35 flex items-center justify-center gap-2 group cursor-pointer"
              >
                {loading ? (
                  <span className="flex items-center gap-2">
                    <svg className="animate-spin h-4 w-4" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                    </svg>
                    <span>Verificando Identidad...</span>
                  </span>
                ) : (
                  <>
                    <span>Ingresar a Nexus</span>
                    <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                  </>
                )}
              </button>
            </form>

            {/* Pie discreto de confianza y soporte */}
            <div className="pt-4 border-t border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1.5 text-slate-400">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>Conexión segura · Sesión sincronizada</span>
              </span>
              <span>¿Problemas de acceso? Contacte a Coordinación</span>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
