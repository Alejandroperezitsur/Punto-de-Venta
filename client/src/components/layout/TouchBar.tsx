import React, { useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Ellipsis } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { usePermissions } from '../../hooks/usePermissions';
import { cn } from '../../utils/cn';
import { Modal } from '../ui/Modal';
import { MAIN_ITEMS, SECONDARY_ITEMS } from './navigation';

const primaryPaths = ['/ventas', '/caja'];
const tabClass = 'flex min-h-12 min-w-11 flex-1 flex-col items-center justify-center gap-1 rounded-md text-xs focus-visible:outline focus-visible:outline-offset-[-3px]';

export const TouchBar = React.memo(function TouchBar() {
  const { t } = useTranslation();
  const { hasPermission } = usePermissions();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const allowed = [...MAIN_ITEMS, ...SECONDARY_ITEMS].filter(item => hasPermission(item.permission));
  const primary = allowed.filter(item => primaryPaths.includes(item.to));
  const secondary = allowed.filter(item => !primaryPaths.includes(item.to));

  return (
    <nav className="z-[var(--z-sticky)] flex shrink-0 items-stretch gap-1 border-t border-border-subtle bg-bg-surface px-2 pb-[env(safe-area-inset-bottom)] md:hidden"
      aria-label={t('nav.navigation')}>
      {primary.map(({ to, icon: Icon, labelKey }) => (
        <NavLink key={to} to={to} className={({ isActive }) => cn(tabClass,
          isActive ? 'bg-bg-surface-active font-semibold text-text-primary' : 'text-text-secondary')}>
          <Icon className="size-5" aria-hidden="true" />
          {t(labelKey)}
        </NavLink>
      ))}
      {secondary.length > 0 && (
        <>
          <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-expanded={open}
            className={cn(tabClass, secondary.some(item => item.to === pathname)
              ? 'bg-bg-surface-active font-semibold text-text-primary' : 'text-text-secondary')}>
            <Ellipsis className="size-5" aria-hidden="true" />
            {t('nav.more')}
          </button>
          <Modal open={open} onClose={() => setOpen(false)} title={t('nav.more')} size="sm">
            <div className="grid gap-1">
              {secondary.map(({ to, icon: Icon, labelKey }) => (
                <NavLink key={to} to={to} onClick={() => setOpen(false)}
                  className={({ isActive }) => cn('flex min-h-11 items-center gap-3 rounded-md px-3 text-sm hover:bg-bg-surface-hover',
                    isActive && 'bg-bg-surface-active font-semibold')}>
                  <Icon className="size-5" aria-hidden="true" />
                  {t(labelKey)}
                </NavLink>
              ))}
            </div>
          </Modal>
        </>
      )}
    </nav>
  );
});
