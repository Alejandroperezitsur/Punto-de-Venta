import React, { useEffect, useMemo, useState } from 'react';
import { Sun, Moon, Search, Command, LogOut, Globe } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { useLocation } from 'react-router-dom';
import { useNavigate } from 'react-router-dom';
import { useUserStore } from '../../store/userStore';
import { useTranslation } from 'react-i18next';
import { ConnectionStatus } from '../common/ConnectionStatus';
import { Dropdown } from '../ui/Dropdown';
import { cn } from '../../utils/cn';
import { useStoreProfile } from '../../lib/storeProfile';

const ROUTE_TITLES: Record<string, string> = {
  '/ventas': 'nav.sales',
  '/productos': 'nav.inventory',
  '/clientes': 'nav.customers',
  '/caja': 'nav.cash',
  '/reportes': 'nav.reports',
  '/usuarios': 'nav.users',
  '/audits': 'nav.audits',
  '/config': 'nav.settings',
  '/personalizacion': 'nav.customization',
  '/branding': 'nav.branding',
  '/backups': 'nav.backups',
  '/soporte': 'nav.support',
  '/about': 'nav.about',
  '/admin/metrics': 'nav.metrics',
  '/admin/enterprise': 'nav.enterprise',
  '/insights': 'nav.insights',
  '/theme-studio': 'nav.theme',
  '/billing': 'nav.billing',
  '/download': 'nav.download',
};

export const AppHeader = React.memo(function AppHeader({ publicPage = false }: { publicPage?: boolean }) {
  const { isDark, toggleDark } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useUserStore();
  const { t, i18n } = useTranslation();
  const { profile } = useStoreProfile();
  const nextLanguage = i18n.resolvedLanguage === 'es' ? 'en' : 'es';
  const [now, setNow] = useState(() => new Date());

  const title = useMemo(() => {
    const key = ROUTE_TITLES[location.pathname];
    return key ? t(key) : t('nav.home');
  }, [location.pathname, t]);

  const userInitial = user?.username?.charAt(0).toUpperCase() || 'U';
  const locale = i18n.resolvedLanguage || 'es';
  const dateText = now.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' });
  const timeText = now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const businessName = publicPage ? 'POS Pro' : profile.businessName;

  useEffect(() => {
    const interval = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(interval);
  }, []);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const toggleLanguage = () => {
    void i18n.changeLanguage(nextLanguage);
  };

  return (
    <header
      className={cn(
        'min-h-14 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-3 py-1.5 sm:flex-nowrap sm:gap-2 sm:py-0 sm:px-4 lg:px-6',
        'border-b border-border-subtle bg-bg-surface shrink-0',
      )}
      role="banner"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none sm:gap-3">
        <img src={import.meta.env.BASE_URL + 'pos-pro.svg'} width="36" height="36"
          alt={publicPage ? '' : 'POS Pro'} className="size-9 shrink-0 rounded-lg" />
        <div className="min-w-0 leading-tight">
          <span className="hidden truncate text-[11px] font-medium text-text-tertiary sm:block sm:max-w-44" title={businessName}>{businessName}</span>
          <span className="block truncate text-sm font-semibold">{publicPage ? 'POS Pro' : title}</span>
        </div>
      </div>

      {!publicPage && location.pathname === '/ventas' && <div className="hidden flex-1 justify-center px-4 sm:flex">
        <button
          onClick={() => document.dispatchEvent(new CustomEvent('trigger-command-palette'))}
          className="hidden sm:flex items-center gap-2 h-8 px-3 rounded-md bg-bg-inset text-text-tertiary hover:text-text-primary hover:bg-bg-surface-hover transition-colors text-sm border border-transparent hover:border-border-subtle max-w-[320px] w-full justify-between"
          aria-label={t('header.commandPaletteAria')}
        >
          <div className="flex items-center gap-2">
            <Search className="size-3.5" />
            <span>{t('header.commandPalette')}</span>
          </div>
          <kbd className="inline-flex items-center gap-0.5 text-[10px] font-medium text-text-tertiary bg-bg-surface px-1.5 py-0.5 rounded-md border border-border-subtle">
            <Command className="size-2.5" />K
          </kbd>
        </button>
      </div>}

      <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
        {!publicPage && <ConnectionStatus />}

        <button
          onClick={toggleLanguage}
          className="flex min-h-11 items-center justify-center gap-1.5 rounded-md px-2 text-text-secondary transition-colors hover:bg-bg-surface-hover hover:text-text-primary"
          aria-label={nextLanguage === 'en' ? 'English' : 'Español'}
          title={nextLanguage === 'en' ? 'English' : 'Español'}
        >
          <Globe className="size-4" />
          <span className="text-xs font-semibold">
            {nextLanguage.toUpperCase()}
          </span>
        </button>

        <button
          onClick={toggleDark}
          className="grid size-11 place-items-center rounded-md text-text-secondary transition-colors hover:bg-bg-surface-hover hover:text-text-primary"
          aria-label={isDark ? t('header.lightMode') : t('header.darkMode')}
        >
          {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </button>

        {!publicPage && <Dropdown
          align="right"
          trigger={
            <button aria-label={t('header.user')} className="grid size-11 place-items-center rounded-lg bg-bg-inset text-sm font-bold text-text-secondary transition-colors hover:bg-bg-surface-hover">
              {userInitial}
            </button>
          }
          items={[
            { label: user?.username || t('header.user'), divider: true },
            { label: t('header.logout'), icon: LogOut, onClick: handleLogout, danger: true },
          ]}
        />}
      </div>

      <div className="flex w-full min-w-0 items-center justify-between gap-2 text-[11px] text-text-secondary sm:ml-auto sm:w-auto sm:justify-end sm:text-xs">
        <span className="min-w-0 truncate font-medium sm:hidden" title={businessName}>{businessName}</span>
        <time className="shrink-0 tabular-nums" dateTime={now.toISOString()} aria-live="off" title={`${dateText} ${timeText}`}>
          <span className="sm:hidden">{dateText} · {timeText}</span>
          <span className="hidden sm:inline">{dateText} · {timeText}</span>
        </time>
      </div>
    </header>
  );
});
