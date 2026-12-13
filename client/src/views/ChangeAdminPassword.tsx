import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Check, KeyRound } from 'lucide-react';

export default function ChangeAdminPassword() {
  const { t } = useTranslation();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<'success' | 'error' | 'mismatch' | ''>('');

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMessage('');
    if (newPassword !== confirmation) {
      setMessage('mismatch');
      return;
    }
    if (newPassword.length < 10 || new TextEncoder().encode(newPassword).length > 72) {
      setMessage('error');
      return;
    }

    setSaving(true);
    try {
      await api('/auth/password', {
        method: 'POST',
        offlineFallback: false,
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmation('');
      setMessage('success');
    } catch {
      setMessage('error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={submit}>
      <p className="text-sm text-text-secondary sm:col-span-2">{t('security.description')}</p>
      <div className="space-y-1.5">
        <label htmlFor="admin-current-password" className="text-sm font-medium text-text-secondary">{t('security.currentPassword')}</label>
        <Input id="admin-current-password" type="password" autoComplete="current-password" required
          value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} disabled={saving} />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="admin-new-password" className="text-sm font-medium text-text-secondary">{t('security.newPassword')}</label>
        <Input id="admin-new-password" type="password" autoComplete="new-password" minLength={10} maxLength={72} required
          value={newPassword} onChange={event => setNewPassword(event.target.value)} disabled={saving} />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="admin-confirm-password" className="text-sm font-medium text-text-secondary">{t('security.confirmPassword')}</label>
        <Input id="admin-confirm-password" type="password" autoComplete="new-password" minLength={10} maxLength={72} required
          value={confirmation} onChange={event => setConfirmation(event.target.value)} disabled={saving} />
      </div>
      <div className="flex flex-col justify-end gap-2 sm:col-span-2 sm:flex-row sm:items-center">
        <div className="min-h-6 text-sm" aria-live="polite">
          {message === 'success' && <span className="inline-flex items-center gap-1.5 text-success"><Check className="size-4" />{t('security.passwordChanged')}</span>}
          {message === 'mismatch' && <span role="alert" className="text-danger-text">{t('security.passwordMismatch')}</span>}
          {message === 'error' && <span role="alert" className="text-danger-text">{t('security.passwordError')}</span>}
        </div>
        <Button type="submit" isLoading={saving} disabled={saving}>
          <KeyRound className="size-4" />{t('security.updatePassword')}
        </Button>
      </div>
    </form>
  );
}
