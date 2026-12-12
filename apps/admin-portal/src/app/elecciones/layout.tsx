import React from 'react';
import { ProtectedModuleLayout } from '@/components/ProtectedModuleLayout';

export default async function EleccionesLayout({ children }: { children: React.ReactNode }) {
  return (
    <ProtectedModuleLayout moduleId="elecciones" redirectTo="/elecciones">
      {children}
    </ProtectedModuleLayout>
  );
}
