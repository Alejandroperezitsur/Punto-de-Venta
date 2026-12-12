import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Button as AstryxButton } from '@astryxdesign/core/Button';
import { useUserStore } from '../store/userStore';
import { api } from '../lib/api';
import { clearOfflineAuth } from '../lib/offlineAuth';
import { LogIn } from 'lucide-react';
import { isStaticEnv } from '../utils/env';
import { SAMPLE_PASSWORD, SAMPLE_USERNAME } from '../lib/demoAccounts';

export default function Login() {
  const [selection, setSelection] = useState<{ tempToken: string; stores: { id: number; name: string }[] }>();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [changing, setChanging] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const login = useUserStore(s => s.login);
  const navigate = useNavigate();
  const { t } = useTranslation();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username || !password) return;
    setLoading(true);
    setError('');
    try {
      if (changing) {
        await api('/auth/password', { method: 'POST', offlineFallback: false, body: JSON.stringify({ username, password, newPassword }) });
        if (!isStaticEnv) clearOfflineAuth();
        setChanging(false);
        setPassword('');
        setNewPassword('');
        setNotice(t('login.passwordChanged'));
        return;
      }
      const data = await api('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      if (data.requireStoreSelection) {
        setSelection(data);
        setPassword('');
        return;
      }
      login(data.user, data.token);
      navigate('/ventas');
    } catch (e: any) {
      setError(e.message || t('login.error'));
    } finally { setLoading(false); }
  };

  const selectStore = async (storeId: number) => {
    if (!selection) return;
    setLoading(true);
    setError('');
    try {
      const data = await api('/auth/select-store', {
        method: 'POST', offlineFallback: false, body: JSON.stringify({ storeId, tempToken: selection.tempToken })
      });
      login(data.user, data.token);
      navigate('/ventas');
    } catch {
      setSelection(undefined);
      setError(t('login.error'));
    } finally {
      setLoading(false);
    }
  };

  const startDemo = async () => {
    setLoading(true);
    setError('');
    try {
      const session = await api('/auth/demo', { method: 'POST', offlineFallback: false });
      login(session.user, session.token);
      navigate('/ventas');
    } catch {
      setError(t('login.demoError'));
    } finally {
      setLoading(false);
    }
  };

  const resetDemo = async () => {
    if (!window.confirm(t('login.resetConfirm'))) return;
    setError('');
    setNotice('');
    setLoading(true);
    try {
      await api('/auth/demo/reset', { method: 'POST' });
      setChanging(false);
      setUsername('');
      setPassword('');
      setNewPassword('');
      setNotice(t('login.demoResetDone'));
    } catch {
      setError(t('login.demoError'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="pos-access min-h-screen bg-bg-app flex items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <div className="flex justify-center pb-4">
            <img src={import.meta.env.BASE_URL + 'pos-pro.svg'} width="96" height="96"
              alt="POS Pro" className="rounded-2xl border border-border-subtle" />
          </div>
          <h1 className="text-[var(--text-heading-lg)] font-bold text-text-primary tracking-tight">{t('login.title')}</h1>
          <p className="text-sm text-text-secondary mt-1">{t('login.subtitle')}</p>
        </div>

        <div className="pos-access-card bg-bg-surface border border-border-subtle rounded-xl p-6 shadow-dialog">
          {selection ? <div className="space-y-3">
            <h2 className="font-semibold">{t('login.chooseStore')}</h2>
            {selection.stores.map(store => <Button key={store.id} type="button" className="w-full"
              onClick={() => void selectStore(store.id)} disabled={loading}>{store.name}</Button>)}
            <button type="button" className="min-h-11 text-sm underline" onClick={() => setSelection(undefined)}>
              {t('login.cancelChange')}
            </button>
          </div> : <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1">
              <label htmlFor="username" className="text-xs font-bold text-text-tertiary uppercase tracking-wider">{t('login.username')}</label>
              <Input id="username" autoComplete="username" value={username}
                onChange={e => setUsername(e.target.value)} required />
            </div>
            <div className="space-y-1">
              <label htmlFor="password" className="text-xs font-bold text-text-tertiary uppercase tracking-wider">{t('login.password')}</label>
              <Input id="password" autoComplete="current-password" type="password"
                value={password} onChange={e => setPassword(e.target.value)} required />
            </div>

            {changing && <div className="space-y-1">
              <label htmlFor="new-password" className="text-xs font-bold text-text-tertiary uppercase tracking-wider">{t('login.newPassword')}</label>
              <Input id="new-password" autoComplete="new-password" type="password" minLength={10}
                value={newPassword} onChange={e => setNewPassword(e.target.value)} required />
            </div>}
            {notice && <p role="status" className="text-sm text-text-secondary">{notice}</p>}
            {error && (
              <div role="alert" className="p-3 rounded-lg bg-danger-bg border border-danger/20 text-danger-text text-xs font-semibold text-center">
                {error}
              </div>
            )}

            <Button type="submit" className="w-full" size="lg" isLoading={loading}>
              <LogIn className="size-4" />
              {t(changing ? 'login.savePassword' : 'login.submit')}
            </Button>
          </form>}
          {!selection && <button type="button" className="mt-3 min-h-11 text-sm underline" onClick={() => {
            setChanging(!changing);
            setError('');
            setNotice('');
          }}>{t(changing ? 'login.cancelChange' : 'login.changePassword')}</button>}
          {isStaticEnv && !changing && (
            <div className="mt-4 space-y-2 border-t border-border-subtle pt-4">
              <AstryxButton label={t('login.demoButton')} variant="primary" size="lg" width="100%"
                className="pos-control pos-primary" onClick={startDemo} isDisabled={loading} />
              <p className="text-center text-xs text-text-secondary">{t('login.demoDescription')}</p>
              <p className="text-center text-sm"><code>{SAMPLE_USERNAME}</code> / <code>{SAMPLE_PASSWORD}</code></p>
              <button type="button" className="w-full min-h-11 text-sm underline" onClick={resetDemo} disabled={loading}>
                {t('login.resetDemo')}
              </button>
            </div>
          )}
        </div>
        {isStaticEnv && <Link to="/download"
          className="mt-3 flex min-h-11 items-center justify-center rounded-md text-sm text-text-secondary underline"
        >{t('download.downloadWindows')}</Link>}
        <p className="mt-4 text-center text-xs text-text-secondary">Alejandro Pérez Vázquez</p>
      </div>
    </div>
  );
}
