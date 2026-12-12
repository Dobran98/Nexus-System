import React from 'react';
import { ProtectedModuleLayout } from '@/components/ProtectedModuleLayout';

export default async function ReclasificacionLayout({ children }: { children: React.ReactNode }) {
  return (
    <ProtectedModuleLayout moduleId="reclasificacion" redirectTo="/reclasificacion">
      {children}
    </ProtectedModuleLayout>
  );
}
