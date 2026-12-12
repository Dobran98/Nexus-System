'use client';

import React, { useState } from 'react';
import { Sliders } from 'lucide-react';
import { ModuleGovernanceModal } from '@/components/ModuleGovernanceModal';

interface ModuleGovernanceButtonProps {
  isSuperAdmin: boolean;
  isFundadorDev: boolean;
  canOpen?: boolean;
}

export function ModuleGovernanceButton({
  isSuperAdmin,
  isFundadorDev,
  canOpen,
}: ModuleGovernanceButtonProps) {
  const [isOpen, setIsOpen] = useState(false);

  const allowed = isFundadorDev || (canOpen !== undefined ? canOpen : isSuperAdmin);
  if (!allowed) return null;

  return (
    <>
      <button
        onClick={() => setIsOpen(true)}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-950/60 hover:bg-amber-900/80 border border-amber-800/60 text-amber-300 font-bold text-xs transition-all cursor-pointer shadow-sm hover:shadow-amber-950/40"
        title="Gobernanza Dev de Módulos y Modales por Rol"
      >
        <Sliders className="w-3.5 h-3.5 text-amber-400" />
        <span className="hidden sm:inline">Gobernanza Dev</span>
      </button>

      <ModuleGovernanceModal
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        isFundadorDev={isFundadorDev}
      />
    </>
  );
}
