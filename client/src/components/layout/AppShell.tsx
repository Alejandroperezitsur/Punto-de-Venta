import React, { useEffect, useRef, memo } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ToastProvider } from '../ui/Toast';
import { RailNav } from './RailNav';
import { AppHeader } from './AppHeader';
import { TouchBar } from './TouchBar';
import { cn } from '../../utils/cn';

const AppShell = memo(function AppShell({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const { t } = useTranslation();
  const isPOS = location.pathname === '/ventas';

  useEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, [location.pathname]);

  return (
    <ToastProvider>
      <div className="flex h-dvh flex-col overflow-hidden bg-bg-app font-sans text-text-primary antialiased">
        <div className="signal-bar" id="signal-bar" aria-hidden="true" />

        <button type="button" className="skip-to-content" onClick={() => mainRef.current?.focus()}>
          {t('nav.skipToContent')}
        </button>

        <AppHeader />
        <div className="flex min-h-0 flex-1">
          <RailNav />
          <main
            id="main-content"
            ref={mainRef}
            tabIndex={-1}
            className={cn('min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden', !isPOS && 'p-4 sm:p-5 lg:p-6')}
          >
            {children}
          </main>
        </div>
        <TouchBar />
      </div>
    </ToastProvider>
  );
});

export { AppShell };
