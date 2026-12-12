import React, { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { ChevronRight, ChevronLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../utils/cn';
import { usePermissions } from '../../hooks/usePermissions';
import { MAIN_ITEMS, SECONDARY_ITEMS } from './navigation';

type NavItemData = (typeof MAIN_ITEMS)[number];

export const RailNav = React.memo(function RailNav() {
  const { hasPermission } = usePermissions();
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const renderNavItem = (item: NavItemData) => {
    if (!hasPermission(item.permission)) return null;
    const Icon = item.icon;
    const label = t(item.labelKey);
    return (
      <NavLink
        key={item.to}
        to={item.to}
        aria-label={label}
        className={({ isActive }) => cn(
          'relative flex min-h-11 items-center rounded-lg transition-colors',
          expanded ? 'gap-3 px-3' : 'justify-center',
          isActive
            ? 'bg-bg-surface-active text-text-primary font-semibold'
            : 'text-text-secondary hover:text-text-primary hover:bg-bg-surface-hover',
        )}
        title={!expanded ? label : undefined}
      >
        {({ isActive }) => (
          <>
            {isActive && !expanded && (
              <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 rounded-r-full bg-action-primary" />
            )}
            <Icon className="size-[18px] shrink-0" aria-hidden="true" strokeWidth={isActive ? 2.5 : 2} />
            {expanded && (
              <span className="truncate text-sm">{label}</span>
            )}
          </>
        )}
      </NavLink>
    );
  };

  return (
    <nav
      className={cn(
        'hidden md:flex flex-col h-full shrink-0 transition-[width] duration-200 ease-out motion-reduce:transition-none',
        'border-r border-border-subtle bg-bg-surface',
        expanded ? 'w-[216px]' : 'w-16',
      )}
      aria-label={t('nav.navigation')}
    >
      <div className="flex-1 space-y-1 overflow-y-auto px-2 py-2.5">
        {MAIN_ITEMS.map(renderNavItem)}
        <div className="mx-2 my-2 h-px bg-border-default" />
        {SECONDARY_ITEMS.map(renderNavItem)}
      </div>

      {/* Expand/collapse */}
      <button
        onClick={() => setExpanded(!expanded)}
        className="m-2.5 flex min-h-11 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-bg-surface-hover hover:text-text-primary"
        aria-label={t(expanded ? 'nav.collapseMenu' : 'nav.expandMenu')}
        aria-expanded={expanded}
      >
        {expanded ? <ChevronLeft className="size-4" /> : <ChevronRight className="size-4" />}
      </button>
    </nav>
  );
});
