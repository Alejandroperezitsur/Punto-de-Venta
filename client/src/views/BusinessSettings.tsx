import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { PageHeader } from '../components/ui/PageHeader';
import { useToast } from '../components/ui/Toast';
import { useTheme } from '../context/ThemeContext';
import { Check, Gift, Image, Mail, Palette, Percent, Receipt, Save, Settings, Store, Upload, X } from 'lucide-react';
import { useUserStore } from '../store/userStore';
import { isStaticEnv } from '../utils/env';

type SettingsMap = Record<string, string>;
type SaveState = 'idle' | 'pending' | 'saving' | 'saved' | 'error';

const SETTINGS_DEFAULTS: SettingsMap = {
  business_name: 'Mi negocio',
  business_rfc: '',
  business_address: '',
  business_phone: '',
  business_email: '',
  business_logo: '',
  ticket_show_logo: '0',
  ticket_show_rfc: '0',
  ticket_show_address: '0',
  ticket_show_phone: '0',
  ticket_show_email: '0',
  ticket_subtitle: '',
  ticket_footer: '¡Gracias por su compra!',
  ticket_width: '80',
  currency: 'MXN',
  tax_name: 'IVA',
  tax_rate: '0.16',
  tax_included: '1',
  compact_mode: '0',
  app_name: 'POS Pro',
  app_copyright: '',
  loyalty_enabled: '0',
  loyalty_threshold: '10',
  loyalty_reward_type: 'percent',
  loyalty_reward_value: '',
};

const SettingsSection = ({ title, icon: Icon, children }: { title: string; icon: React.ElementType; children: React.ReactNode }) => (
  <Card className="mb-4">
    <div className="mb-4 flex items-center gap-3 border-b border-border-subtle pb-3">
      <div className="flex size-9 items-center justify-center rounded-xl bg-bg-inset"><Icon className="size-4 text-text-secondary" /></div>
      <h2 className="text-base font-semibold text-text-primary">{title}</h2>
    </div>
    {children}
  </Card>
);

const OPTIONAL_TICKET_FIELDS = [
  { key: 'business_address', flag: 'ticket_show_address', label: 'address' },
  { key: 'business_phone', flag: 'ticket_show_phone', label: 'phone' },
  { key: 'business_email', flag: 'ticket_show_email', label: 'email' },
  { key: 'business_rfc', flag: 'ticket_show_rfc', label: 'rfc' },
] as const;

function cacheSettingsForOffline(settings: SettingsMap, storeId?: number) {
  try {
    const key = isStaticEnv ? 'pos_offline_settings_v1' : `pos_offline_settings_v1.store.${storeId || 'unscoped'}`;
    localStorage.setItem(key, JSON.stringify(settings));
  } catch { /* Settings remain available in the current view. */ }
}

export default function BusinessSettings({ mode = 'general' }: { mode?: 'general' | 'customization' }) {
  const { t } = useTranslation();
  const { theme, setTheme } = useTheme();
  const user = useUserStore((state) => state.user);
  const toast = useToast();
  const [settings, setSettings] = useState<SettingsMap>(SETTINGS_DEFAULTS);
  const settingsRef = useRef<SettingsMap>(SETTINGS_DEFAULTS);
  const pendingRef = useRef<SettingsMap>({});
  const [loading, setLoading] = useState(true);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const announceProfileUpdate = () => window.dispatchEvent(new CustomEvent('store-profile-updated'));

  useEffect(() => {
    let alive = true;
    api('/settings').then(async (data) => {
      const serverSettings = data && typeof data === 'object' ? data as SettingsMap : {};
      const next = { ...SETTINGS_DEFAULTS, ...serverSettings };
      const legacy = (() => { try { return JSON.parse(localStorage.getItem('app_branding') || '{}'); } catch { return {}; } })();
      const migration: SettingsMap = {};
      if ((!serverSettings.business_name || serverSettings.business_name === 'Punto de Venta') && typeof legacy.businessName === 'string' && legacy.businessName.trim()) {
        next.business_name = legacy.businessName.trim().slice(0, 64);
        migration.business_name = next.business_name;
      }
      if (!serverSettings.business_logo && typeof legacy.logo === 'string' && /^data:image\/(png|jpeg|webp);base64,/i.test(legacy.logo)) {
        next.business_logo = legacy.logo;
        migration.business_logo = legacy.logo;
      }
      if (!serverSettings.ticket_subtitle && typeof legacy.businessSubtitle === 'string') {
        next.ticket_subtitle = legacy.businessSubtitle.trim().slice(0, 100);
        migration.ticket_subtitle = next.ticket_subtitle;
      }
      if (!serverSettings.business_name && user?.storeName) next.business_name = user.storeName;
      if (alive) {
        settingsRef.current = next;
        setSettings(next);
        cacheSettingsForOffline(next, user?.storeId);
      }
      if (Object.keys(migration).length) {
        await api('/settings', { method: 'PUT', body: JSON.stringify(migration) });
        const migratedLegacy = { ...legacy };
        delete migratedLegacy.businessName;
        delete migratedLegacy.businessSubtitle;
        delete migratedLegacy.logo;
        localStorage.setItem('app_branding', JSON.stringify(migratedLegacy));
        cacheSettingsForOffline(next, user?.storeId);
        announceProfileUpdate();
      }
    }).catch(() => {
      if (alive) {
        const fallback = { ...SETTINGS_DEFAULTS, business_name: user?.storeName || SETTINGS_DEFAULTS.business_name };
        settingsRef.current = fallback;
        setSettings(fallback);
      }
    }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [user?.storeId, user?.storeName]);

  useEffect(() => () => { if (saveTimerRef.current) clearTimeout(saveTimerRef.current); }, []);

  const updateSetting = (key: string, value: string) => {
    const next = { ...settingsRef.current, [key]: value };
    settingsRef.current = next;
    setSettings(next);
    pendingRef.current = { ...pendingRef.current, [key]: value };
    setSaveState('pending');
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(async () => {
      const updates = pendingRef.current;
      pendingRef.current = {};
      saveTimerRef.current = null;
      setSaveState('saving');
      try {
        await api('/settings', { method: 'PUT', body: JSON.stringify(updates) });
        cacheSettingsForOffline({ ...settingsRef.current, ...updates }, user?.storeId);
        setSaveState('saved');
        announceProfileUpdate();
      } catch {
        pendingRef.current = { ...pendingRef.current, ...updates };
        setSaveState('error');
      }
    }, 750);
  };

  const handleSave = async () => {
    if (saveTimerRef.current) { clearTimeout(saveTimerRef.current); saveTimerRef.current = null; }
    const updates = { ...settingsRef.current, ...pendingRef.current };
    setSaveState('saving');
    try {
      const saved = await api('/settings', { method: 'PUT', body: JSON.stringify(updates) });
      const next = { ...updates, ...(saved && typeof saved === 'object' ? saved : {}) };
      settingsRef.current = next;
      setSettings(next);
      cacheSettingsForOffline(next, user?.storeId);
      pendingRef.current = {};
      setSaveState('saved');
      announceProfileUpdate();
      toast(t('businessSettings.saveSuccess'), 'success');
    } catch (error) {
      setSaveState('error');
      toast(t('businessSettings.saveError'), 'error');
    }
  };

  const uploadLogo = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 512 * 1024) {
      toast(t('businessSettings.logoError'), 'error');
      event.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') updateSetting('business_logo', reader.result);
    };
    reader.onerror = () => toast(t('businessSettings.logoError'), 'error');
    reader.readAsDataURL(file);
    event.target.value = '';
  };

  const toggleTicketField = (flag: string, checked: boolean) => {
    updateSetting(flag, checked ? '1' : '0');
  };

  const previewRate = Number(settings.tax_rate) > 0 ? Number(settings.tax_rate) : 0;
  const previewIncludesTax = isStaticEnv && settings.tax_included === '1';
  const previewTax = Math.round((previewIncludesTax ? 35 - 35 / (1 + previewRate) : 35 * previewRate) * 100) / 100;
  const previewTotal = previewIncludesTax ? 35 : Math.round((35 + previewTax) * 100) / 100;

  if (loading) return <div className="mx-auto max-w-5xl"><PageHeader title={mode === 'customization' ? t('nav.customization') : t('nav.settings')} description={t('businessSettings.loading')} icon={Settings} /><div className="h-36 animate-pulse rounded-2xl bg-bg-surface" /></div>;

  const rewardValue = Number(settings.loyalty_reward_value);
  const loyaltyReady = Number.isFinite(rewardValue) && rewardValue > 0 && (settings.loyalty_reward_type !== 'percent' || rewardValue <= 100);

  return (
    <div className="mx-auto max-w-5xl pb-8">
      <PageHeader
        title={mode === 'customization' ? t('nav.customization') : t('nav.settings')}
        description={mode === 'customization' ? t('businessSettings.customizationDescription') : t('businessSettings.generalDescription')}
        icon={mode === 'customization' ? Store : Settings}
        actions={<Button onClick={handleSave} isLoading={saveState === 'saving'}><Save className="size-4" />{t('businessSettings.save')}</Button>}
      />
      <div className="mb-4 min-h-6 text-sm" aria-live="polite">
        {saveState === 'pending' || saveState === 'saving' ? <span className="text-text-secondary">{t('businessSettings.saving')}</span> : null}
        {saveState === 'saved' ? <span className="inline-flex items-center gap-1.5 text-success"><Check className="size-4" />{t('businessSettings.saved')}</span> : null}
        {saveState === 'error' ? <span role="alert" className="text-danger-text">{t('businessSettings.saveError')}</span> : null}
      </div>

      {mode === 'customization' && <SettingsSection title={t('businessSettings.store')} icon={Store}>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1.5 md:col-span-2">
            <label htmlFor="business-name" className="text-sm font-medium text-text-secondary">{t('businessSettings.businessName')}</label>
            <Input id="business-name" value={settings.business_name || ''} maxLength={64} onChange={(event) => updateSetting('business_name', event.target.value)} placeholder={t('businessSettings.businessNameHint')} />
            <p className="text-xs text-text-tertiary">{t('businessSettings.nameHelp')}</p>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="business-address" className="text-sm font-medium text-text-secondary">{t('businessSettings.address')}</label>
            <Input id="business-address" value={settings.business_address || ''} maxLength={140} onChange={(event) => updateSetting('business_address', event.target.value)} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="business-phone" className="text-sm font-medium text-text-secondary">{t('businessSettings.phone')}</label>
            <Input id="business-phone" value={settings.business_phone || ''} maxLength={32} onChange={(event) => updateSetting('business_phone', event.target.value)} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="business-email" className="text-sm font-medium text-text-secondary">{t('businessSettings.email')}</label>
            <Input id="business-email" type="email" value={settings.business_email || ''} maxLength={120} onChange={(event) => updateSetting('business_email', event.target.value)} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="business-rfc" className="text-sm font-medium text-text-secondary">{t('businessSettings.rfc')}</label>
            <Input id="business-rfc" value={settings.business_rfc || ''} maxLength={20} onChange={(event) => updateSetting('business_rfc', event.target.value.toUpperCase())} />
          </div>
        </div>
      </SettingsSection>}

      <div className={mode === 'customization' ? 'grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(280px,0.8fr)]' : 'max-w-3xl space-y-4'}>
        <div className="space-y-4">
          {mode === 'customization' && <SettingsSection title={t('businessSettings.ticket')} icon={Receipt}>
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="ticket-width" className="text-sm font-medium text-text-secondary">{t('businessSettings.ticketWidth')}</label>
                  <Select id="ticket-width" value={settings.ticket_width || '80'} onChange={(value) => updateSetting('ticket_width', value)} options={[{ value: '58', label: '58 mm' }, { value: '80', label: '80 mm' }]} />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="ticket-subtitle" className="text-sm font-medium text-text-secondary">{t('businessSettings.ticketSubtitle')}</label>
                  <Input id="ticket-subtitle" value={settings.ticket_subtitle || ''} maxLength={100} onChange={(event) => updateSetting('ticket_subtitle', event.target.value)} />
                </div>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="ticket-footer" className="text-sm font-medium text-text-secondary">{t('businessSettings.ticketFooter')}</label>
                <Input id="ticket-footer" value={settings.ticket_footer || ''} maxLength={120} onChange={(event) => updateSetting('ticket_footer', event.target.value)} />
              </div>
              <fieldset className="space-y-1">
                <legend className="mb-2 text-sm font-medium text-text-secondary">{t('businessSettings.ticketFields')}</legend>
                {OPTIONAL_TICKET_FIELDS.map(({ key, flag, label }) => (
                  <label key={flag} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 text-sm text-text-primary hover:bg-bg-surface-hover">
                    <input type="checkbox" className="size-4 shrink-0 accent-accent" checked={settings[flag] === '1'} onChange={(event) => toggleTicketField(flag, event.target.checked)} />
                    <span>{t(`businessSettings.${label}`)}</span>
                    {!settings[key] && <span className="text-xs text-text-tertiary">{t('businessSettings.notConfigured')}</span>}
                  </label>
                ))}
                <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 text-sm text-text-primary hover:bg-bg-surface-hover">
                  <input type="checkbox" className="size-4 shrink-0 accent-accent" checked={settings.ticket_show_logo === '1'} onChange={(event) => updateSetting('ticket_show_logo', event.target.checked ? '1' : '0')} />
                  <span>{t('businessSettings.logo')}</span>
                  {!settings.business_logo && <span className="text-xs text-text-tertiary">{t('businessSettings.notConfigured')}</span>}
                </label>
              </fieldset>
              <div className="flex flex-wrap items-center gap-3 border-t border-border-subtle pt-4">
                {settings.business_logo ? <img src={settings.business_logo} alt={t('businessSettings.logoPreview')} className="size-12 rounded-lg border border-border-subtle bg-bg-inset object-contain p-1" /> : <div className="flex size-12 items-center justify-center rounded-lg border border-dashed border-border-subtle text-text-tertiary"><Image className="size-5" /></div>}
                <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-border-subtle px-3 text-sm font-medium text-text-primary transition-colors hover:bg-bg-surface-hover">
                  <Upload className="size-4" />{settings.business_logo ? t('businessSettings.replaceLogo') : t('businessSettings.uploadLogo')}
                  <input type="file" accept="image/png,image/jpeg,image/webp" onChange={uploadLogo} className="sr-only" />
                </label>
                {settings.business_logo && <Button variant="ghost" className="min-h-11" onClick={() => updateSetting('business_logo', '')}><X className="size-4" />{t('businessSettings.removeLogo')}</Button>}
                <p className="basis-full text-xs text-text-tertiary">{t('businessSettings.logoHelp')}</p>
              </div>
            </div>
          </SettingsSection>}

          {mode === 'general' && <SettingsSection title={t('businessSettings.taxes')} icon={Percent}>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="business-currency" className="text-sm font-medium text-text-secondary">{t('businessSettings.currency')}</label>
                <Select id="business-currency" value={settings.currency || 'MXN'} onChange={(value) => updateSetting('currency', value)} options={[{ value: 'MXN', label: 'MXN · Peso mexicano' }, { value: 'USD', label: 'USD · US dollar' }, { value: 'EUR', label: 'EUR · Euro' }]} />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="tax-name" className="text-sm font-medium text-text-secondary">{t('businessSettings.taxName')}</label>
                <Input id="tax-name" value={settings.tax_name || ''} maxLength={32} onChange={(event) => updateSetting('tax_name', event.target.value)} />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="tax-rate" className="text-sm font-medium text-text-secondary">{t('businessSettings.taxRate')}</label>
                <div className="relative"><Input id="tax-rate" type="number" min="0" max="100" step="0.01" value={Number.isFinite(Number(settings.tax_rate)) ? String(Number(settings.tax_rate) * 100) : '0'} onChange={(event) => { const rate = Number(event.target.value); if (Number.isFinite(rate) && rate >= 0 && rate <= 100) updateSetting('tax_rate', (rate / 100).toFixed(4)); }} /><span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-text-tertiary">%</span></div>
              </div>
            </div>
          </SettingsSection>}

          {mode === 'general' && <SettingsSection title={t('businessSettings.appearance')} icon={Palette}>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="business-theme" className="text-sm font-medium text-text-secondary">{t('businessSettings.theme')}</label>
                <Select id="business-theme" value={theme} onChange={(value) => setTheme(value)} options={[{ value: 'light', label: t('businessSettings.light') }, { value: 'dark', label: t('businessSettings.dark') }]} />
              </div>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 self-end rounded-lg px-2 text-sm text-text-primary hover:bg-bg-surface-hover">
                <input type="checkbox" className="size-4 accent-accent" checked={settings.compact_mode === '1'} onChange={(event) => updateSetting('compact_mode', event.target.checked ? '1' : '0')} />
                {t('businessSettings.compactMode')}
              </label>
            </div>
          </SettingsSection>}

          {mode === 'general' && <SettingsSection title={t('businessSettings.appBranding')} icon={Settings}>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="app-name" className="text-sm font-medium text-text-secondary">{t('businessSettings.appName')}</label>
                <Input id="app-name" value={settings.app_name || 'POS Pro'} maxLength={48} onChange={(event) => updateSetting('app_name', event.target.value)} />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="app-copyright" className="text-sm font-medium text-text-secondary">{t('businessSettings.copyright')}</label>
                <Input id="app-copyright" value={settings.app_copyright || ''} maxLength={80} onChange={(event) => updateSetting('app_copyright', event.target.value)} />
              </div>
            </div>
          </SettingsSection>}
        </div>

        {mode === 'customization' && <aside className="min-w-0">
          <Card className="sticky top-4">
            <div className="mb-4 flex items-center gap-2"><Receipt className="size-4 text-text-secondary" /><h2 className="font-semibold">{t('businessSettings.preview')}</h2></div>
            <div className="mx-auto space-y-3 rounded-lg border border-dashed border-border-subtle bg-bg-app p-4 font-mono text-xs text-text-primary" style={{ maxWidth: settings.ticket_width === '58' ? 240 : 320 }}>
              {settings.ticket_show_logo === '1' && settings.business_logo && <img src={settings.business_logo} alt="" className="mx-auto max-h-12 max-w-36 object-contain" />}
              <div className="text-center"><strong className="block break-words text-sm">{settings.business_name || t('businessSettings.businessNameHint')}</strong>{settings.ticket_subtitle && <span className="mt-1 block">{settings.ticket_subtitle}</span>}</div>
              {[['ticket_show_address', 'business_address'], ['ticket_show_phone', 'business_phone'], ['ticket_show_email', 'business_email'], ['ticket_show_rfc', 'business_rfc']].map(([flag, key]) => settings[flag] === '1' && settings[key] && <p key={flag} className="break-words text-center text-text-secondary">{settings[key]}</p>)}
              <div className="space-y-1 border-y border-dashed border-border-subtle py-2"><p># DEMO-0001</p><p>{new Date().toLocaleString()}</p></div>
              <div className="flex justify-between gap-2"><span>1 × Producto de muestra</span><span>$35.00</span></div>
              <div className="space-y-1 border-t border-border-subtle pt-2"><p className="flex justify-between"><span>{t('businessSettings.subtotal')}</span><span>$35.00</span></p><p className="flex justify-between"><span>{settings.tax_name || t('businessSettings.tax')}</span><span>${previewTax.toFixed(2)}</span></p><p className="flex justify-between font-bold"><span>{t('businessSettings.total')}</span><span>${previewTotal.toFixed(2)}</span></p></div>
              <p className="text-center">{t('businessSettings.cash')} ${previewTotal.toFixed(2)}</p>
              {settings.ticket_footer && <p className="border-t border-dashed border-border-subtle pt-2 text-center">{settings.ticket_footer}</p>}
            </div>
            <p className="mt-3 flex items-center gap-2 text-xs text-text-tertiary"><Mail className="size-3.5" /><span>{t('businessSettings.previewHelp')}</span></p>
          </Card>
        </aside>}
      </div>

      {mode === 'customization' && <SettingsSection title={t('businessSettings.loyalty')} icon={Gift}>
        <div className="space-y-4">
          <label className="flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border border-border-subtle p-3 hover:bg-bg-surface-hover">
            <input type="checkbox" className="mt-1 size-4 shrink-0 accent-accent" checked={settings.loyalty_enabled === '1'} onChange={(event) => {
              if (event.target.checked && !loyaltyReady) {
                toast(t('businessSettings.loyaltyNeedsReward'), 'warning');
                return;
              }
              updateSetting('loyalty_enabled', event.target.checked ? '1' : '0');
            }} />
            <span><strong className="block text-sm">{t('businessSettings.loyaltyEnable')}</strong><span className="mt-1 block text-xs text-text-secondary">{t('businessSettings.loyaltyDescription')}</span></span>
          </label>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <label htmlFor="loyalty-threshold" className="text-sm font-medium text-text-secondary">{t('businessSettings.loyaltyThreshold')}</label>
              <Select id="loyalty-threshold" value={settings.loyalty_threshold || '10'} onChange={(value) => updateSetting('loyalty_threshold', value)} options={[5, 10, 15].map((value) => ({ value: String(value), label: t('businessSettings.loyaltyVisits', { count: value }) }))} />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="loyalty-reward-type" className="text-sm font-medium text-text-secondary">{t('businessSettings.loyaltyReward')}</label>
              <Select id="loyalty-reward-type" value={settings.loyalty_reward_type || 'percent'} onChange={(value) => updateSetting('loyalty_reward_type', value)} options={[{ value: 'percent', label: t('businessSettings.loyaltyPercent') }, { value: 'fixed', label: t('businessSettings.loyaltyFixed') }]} />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="loyalty-reward-value" className="text-sm font-medium text-text-secondary">{settings.loyalty_reward_type === 'fixed' ? t('businessSettings.loyaltyAmount') : t('businessSettings.loyaltyPercentValue')}</label>
              <Input id="loyalty-reward-value" type="number" min="0" max={settings.loyalty_reward_type === 'percent' ? '100' : undefined} step="0.01" value={settings.loyalty_reward_value || ''} onChange={(event) => updateSetting('loyalty_reward_value', event.target.value)} />
            </div>
          </div>
          {!loyaltyReady && <p className="text-xs text-text-tertiary">{t('businessSettings.loyaltyNeedsReward')}</p>}
        </div>
      </SettingsSection>}
    </div>
  );
}
