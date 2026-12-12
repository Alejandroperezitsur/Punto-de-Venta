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
};

export const AppHeader = React.memo(function AppHeader() {
  const { isDark, toggleDark } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useUserStore();
  const { t, i18n } = useTranslation();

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
    const newLang = i18n.language === 'es' ? 'en' : 'es';
    i18n.changeLanguage(newLang);
    localStorage.setItem('pos-pro-lang', newLang);
  };

  return (
    <header
      className={cn(
        'h-[var(--toolbar-height)] flex items-center justify-between gap-2 px-3 sm:px-4 lg:px-6',
        'border-b border-border-subtle bg-bg-surface shrink-0',
      )}
      role="banner"
    >
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        <img src={import.meta.env.BASE_URL + 'icon.svg'} width="32" height="32"
          alt="POS Pro" className="size-8 shrink-0 rounded-lg" />
        <span className="text-sm font-semibold text-text-primary truncate">{title}</span>
      </div>

      <div className="hidden flex-1 justify-center px-4 sm:flex">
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
      </div>

      <div className="flex items-center gap-1">
        <ConnectionStatus />

        <button
          onClick={toggleLanguage}
          className="relative min-h-11 min-w-11 p-2 rounded-md text-text-tertiary hover:text-text-primary hover:bg-bg-surface-hover transition-colors"
          aria-label="Toggle language"
          title={i18n.language === 'es' ? 'English' : 'Español'}
        >
          <Globe className="size-4" />
          <span className="text-[8px] font-bold absolute -bottom-0.5 right-0 bg-bg-surface border border-border-subtle rounded px-0.5">
            {i18n.language === 'es' ? 'EN' : 'ES'}
          </span>
        </button>

        <button
          onClick={toggleDark}
          className="min-h-11 min-w-11 p-2 rounded-md text-text-tertiary hover:text-text-primary hover:bg-bg-surface-hover transition-colors"
          aria-label={isDark ? t('header.lightMode') : t('header.darkMode')}
        >
          {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </button>

        <Dropdown
          align="right"
          trigger={
            <button className="size-8 rounded-lg bg-bg-inset flex items-center justify-center text-sm font-bold text-text-secondary hover:bg-bg-surface-hover transition-colors ml-1">
              {userInitial}
            </button>
          }
          items={[
            { label: user?.username || t('header.user'), divider: true },
            { label: t('header.logout'), icon: LogOut, onClick: handleLogout, danger: true },
          ]}
        />
      </div>
    </header>
  );
});
