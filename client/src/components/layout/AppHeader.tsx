import React, { useMemo } from 'react';
import { Sun, Moon, Search, Command, LogOut, Globe } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { useLocation } from 'react-router-dom';
import { useNavigate } from 'react-router-dom';
import { useUserStore } from '../../store/userStore';
import { useTranslation } from 'react-i18next';
import { ConnectionStatus } from '../common/ConnectionStatus';
import { Dropdown } from '../ui/Dropdown';
import { cn } from '../../utils/cn';

const ROUTE_TITLES: Record<string, string> = {
  '/ventas': 'nav.sales',
  '/productos': 'nav.inventory',
  '/clientes': 'nav.customers',
  '/caja': 'nav.cash',
  '/reportes': 'nav.reports',
  '/usuarios': 'nav.users',
  '/audits': 'nav.audits',
  '/config': 'nav.settings',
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
  const nextLanguage = i18n.resolvedLanguage === 'es' ? 'en' : 'es';

  const title = useMemo(() => {
    const key = ROUTE_TITLES[location.pathname];
    return key ? t(key) : t('nav.home');
  }, [location.pathname, t]);

  const userInitial = user?.username?.charAt(0).toUpperCase() || 'U';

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
        'h-14 flex items-center justify-between gap-2 px-3 sm:px-4 lg:px-6',
        'border-b border-border-subtle bg-bg-surface shrink-0',
      )}
      role="banner"
    >
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        <img src={import.meta.env.BASE_URL + 'pos-pro.svg'} width="36" height="36"
          alt={publicPage ? '' : 'POS Pro'} className="size-9 shrink-0 rounded-lg" />
        <span className="truncate text-sm font-semibold">{publicPage ? 'POS Pro' : title}</span>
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

      <div className="flex items-center gap-1">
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
    </header>
  );
});
