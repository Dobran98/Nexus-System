'use client';

import React, { useState, useEffect } from 'react';
import { Bug } from 'lucide-react';
import { ErrorLogsModal } from './ErrorLogsModal';

interface ErrorLogsButtonProps {
  canOpen: boolean;
}

export function ErrorLogsButton({ canOpen }: ErrorLogsButtonProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [openCount, setOpenCount] = useState<number>(0);

  useEffect(() => {
    if (!canOpen) return;
    let active = true;
    fetch('/api/admin/error-logs?status=open')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.success && data.summary) {
          setOpenCount(Number(data.summary.open) || 0);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [canOpen]);

  if (!canOpen) return null;

  return (
    <>
      <button
        onClick={() => setIsOpen(true)}
        className="relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900/80 hover:bg-rose-950/60 border border-slate-700/80 hover:border-rose-700/70 text-slate-200 hover:text-rose-200 font-bold text-xs transition-all cursor-pointer shadow-sm"
        title="Ver registro deduplicado de errores del sistema"
      >
        <Bug className="w-3.5 h-3.5 text-rose-400" />
        <span className="hidden sm:inline">Errores</span>
        {openCount > 0 && (
          <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-black leading-none">
            {openCount > 99 ? '99+' : openCount}
          </span>
        )}
      </button>

      <ErrorLogsModal
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        onSummaryChange={(count) => setOpenCount(count)}
      />
    </>
  );
}
