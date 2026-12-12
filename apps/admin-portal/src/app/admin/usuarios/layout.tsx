import React from 'react';
import { ProtectedModuleLayout } from '@/components/ProtectedModuleLayout';

export default async function AdminUsuariosLayout({ children }: { children: React.ReactNode }) {
  return (
    <ProtectedModuleLayout moduleId="users" redirectTo="/admin/usuarios">
      {children}
    </ProtectedModuleLayout>
  );
}
