'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

interface ModalPortalProps {
  children: React.ReactNode;
}

/**
 * Renderiza modales directamente en `document.body` para evitar que contenedores
 * padres con `backdrop-blur`, `transform` o `overflow-hidden` (como la barra sticky
 * del Navbar) recorten o desplacen el posicionamiento `fixed inset-0`.
 */
export function ModalPortal({ children }: ModalPortalProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    return () => setMounted(false);
  }, []);

  if (!mounted || typeof document === 'undefined') {
    return null;
  }

  return createPortal(children, document.body);
}
