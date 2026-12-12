import React from 'react';
import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@intranet/auth/server';
import { checkModuleAccessAsync, getUserRbacContext } from '@/lib/rbac';
import { ModuleBlockedScreen } from '@/components/ModuleBlockedScreen';

interface ProtectedModuleLayoutProps {
  moduleId: string;
  redirectTo: string;
  children: React.ReactNode;
}

export async function ProtectedModuleLayout({
  moduleId,
  redirectTo,
  children,
}: ProtectedModuleLayoutProps) {
  const supabase = createSupabaseServerClient();
  let user: any = null;

  try {
    const { data, error } = await supabase.auth.getUser();
    if (!error && data?.user) {
      user = data.user;
    }
  } catch {
    user = null;
  }

  if (!user) {
    redirect(`/login?redirectTo=${encodeURIComponent(redirectTo)}`);
  }

  const rbac = await getUserRbacContext(supabase, user);
  const access = await checkModuleAccessAsync(moduleId, rbac, supabase);

  if (!access.allowed && access.flag) {
    return (
      <ModuleBlockedScreen
        moduleName={access.flag.name}
        status={access.flag.status}
        message={access.flag.maintenance_message}
      />
    );
  }

  return <>{children}</>;
}
