import React, { useState, useEffect, useCallback, useMemo, useRef, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Table, Column } from '../components/ui/Table';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { KpiCard } from '../components/ui/KpiCard';
import { PageHeader } from '../components/ui/PageHeader';
import { useToast } from '../components/ui/Toast';
import { api } from '../lib/api';
import { ArrowUp, Users, Plus, Pencil, Trash2, ShoppingBag, Phone, Mail } from 'lucide-react';
import { useUserStore } from '../store/userStore';
import { PERMISSIONS } from '../lib/rolePermissions';

interface Customer {
  id: number | string;
  name: string;
  email?: string;
  phone?: string;
  total_purchases?: number;
  total_spent?: number;
  last_purchase?: string;
  created_at?: string;
  loyalty_stamps?: number;
  rewards_available?: number;
  recent_sales?: Array<{ id: number | string; created_at: string; total: number; discount: number; loyalty_discount?: number; items: Array<{ name: string; quantity: number; line_total: number }> }>;
}

interface LoyaltyProgram {
  enabled: boolean;
  threshold: number;
  rewardType: 'fixed' | 'percent';
  rewardValue: number;
}

function formatCustomerDate(value: string | null | undefined, locale: string) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString(locale) : '—';
}

export default function CustomersView() {
  const { t, i18n } = useTranslation();
  const hasPermission = useUserStore(state => state.hasPermission);
  const formId = useId();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | string | null>(null);
  const [selectedDetails, setSelectedDetails] = useState<Customer | null>(null);
  const [loyaltyProgram, setLoyaltyProgram] = useState<LoyaltyProgram>({ enabled: false, threshold: 10, rewardType: 'percent', rewardValue: 0 });
  const [filter, setFilter] = useState<'all' | 'returning'>('all');
  const listRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLElement>(null);
  const selectedCustomer = selectedDetails && String(selectedDetails.id) === String(selectedCustomerId) ? selectedDetails : customers.find(customer => String(customer.id) === String(selectedCustomerId));
  const [editModal, setEditModal] = useState<{ open: boolean; customer: Customer | null }>({ open: false, customer: null });
  const [form, setForm] = useState({ name: '', email: '', phone: '' });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const toast = useToast();
  const canCreate = hasPermission(PERMISSIONS.CUSTOMERS_CREATE);
  const canEdit = hasPermission(PERMISSIONS.CUSTOMERS_EDIT);
  const canDelete = hasPermission(PERMISSIONS.CUSTOMERS_DELETE);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api('/customers');
      setCustomers(Array.isArray(data) ? data : data.data || []);
    } catch { toast(t('customers.loadError'), 'error'); }
    finally { setLoading(false); }
  }, [toast, t]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    let active = true;
    api('/loyalty/program').then((program) => {
      if (!active || !program) return;
      setLoyaltyProgram({
        enabled: program.enabled === true,
        threshold: [5, 10, 15].includes(Number(program.threshold)) ? Number(program.threshold) : 10,
        rewardType: program.rewardType === 'fixed' ? 'fixed' : 'percent',
        rewardValue: Number(program.rewardValue) || 0,
      });
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (selectedCustomerId === null) { setSelectedDetails(null); return; }
    let active = true;
    api(`/customers/${encodeURIComponent(String(selectedCustomerId))}`).then((customer) => {
      if (active && customer && typeof customer === 'object') setSelectedDetails(customer as Customer);
    }).catch(() => {});
    return () => { active = false; };
  }, [selectedCustomerId]);

  useEffect(() => {
    if (selectedCustomerId !== null && window.matchMedia('(width < 80rem)').matches) {
      detailRef.current?.focus();
    }
  }, [selectedCustomerId]);

  const openCreate = () => {
    setSaveError(false);
    setForm({ name: '', email: '', phone: '' });
    setEditModal({ open: true, customer: null });
  };

  const openEdit = (c: Customer) => {
    setSaveError(false);
    setForm({ name: c.name, email: c.email || '', phone: c.phone || '' });
    setEditModal({ open: true, customer: c });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setSaveError(false);
    try {
      const payload = { name: form.name, email: form.email || undefined, phone: form.phone || undefined };
      if (editModal.customer) {
        await api(`/customers/${editModal.customer.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        toast(t('customers.updated'), 'success');
      } else {
        await api('/customers', { method: 'POST', body: JSON.stringify(payload) });
        toast(t('customers.created'), 'success');
      }
      setEditModal({ open: false, customer: null });
      load();
    } catch { setSaveError(true); }
    finally { setSaving(false); }
  };

  const handleDelete = async (id: number | string) => {
    if (!confirm(t('customers.confirmDelete'))) return;
    try { await api(`/customers/${id}`, { method: 'DELETE' }); toast(t('customers.deleted'), 'success'); load(); setSelectedCustomerId(null); }
    catch { toast(t('customers.deleteError'), 'error'); }
  };

  const filteredCustomers = useMemo(() => filter === 'returning' ? customers.filter((customer) => (customer.total_purchases || 0) >= 2) : customers, [customers, filter]);

  const stats = useMemo(() => {
    const total = customers.length;
    const withPurchases = customers.filter(c => (c.total_purchases || 0) > 0).length;
    const totalSpent = customers.reduce((acc, c) => acc + (c.total_spent || 0), 0);
    return { total, withPurchases, totalSpent };
  }, [customers]);

  const columns: Column<Customer>[] = [
    { key: 'name', label: t('customers.customer'), render: c => (
      <button type="button" onClick={() => setSelectedCustomerId(c.id)} aria-controls="customer-details"
        className="flex min-h-11 w-full items-center gap-2 rounded-md text-left hover:text-accent-text sm:gap-3">
        <span aria-hidden="true" className="hidden size-9 shrink-0 place-items-center rounded-full bg-bg-surface-hover text-xs font-semibold text-text-secondary sm:grid">
          {c.name?.charAt(0)?.toUpperCase()}
        </span>
        <span className="min-w-0 [overflow-wrap:anywhere]">
          <span className="block font-semibold">{c.name}</span>
          {c.email && <span className="block text-xs text-text-secondary">{c.email}</span>}
        </span>
      </button>
    )},
    { key: 'phone', label: t('customers.phone'), hideOnMobile: true, render: c => c.phone || <span className="text-text-disabled">-</span> },
    { key: 'total_purchases', label: t('customers.purchases'), className: 'w-24 whitespace-nowrap text-right [&>div]:justify-end', render: c => (
      <span className="font-semibold tabular-nums">{c.total_purchases || 0}</span>
    ) },
  ];

  return (
    <div className="pos-workspace">
      <PageHeader title={t('customers.title')} description={t('customers.description')} icon={Users}
        actions={canCreate ? <Button onClick={openCreate} size="lg"><Plus className="size-4" />{t('customers.newCustomer')}</Button> : undefined} />
      <div className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
        <KpiCard className="p-3 sm:p-5" label={t('customers.totalCustomers')} value={stats.total} />
        <KpiCard className="p-3 sm:p-5" label={t('customers.withPurchases')} value={stats.withPurchases} />
        <KpiCard className="col-span-2 p-3 sm:col-span-1 sm:p-5" label={t('customers.totalSold')} value={`$${stats.totalSpent.toLocaleString()}`} />
      </div>
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label={t('customers.customerFilters')}>
        {(['all', 'returning'] as const).map((value) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)} className={`min-h-11 rounded-full border px-4 text-sm font-semibold transition-colors ${filter === value ? 'border-accent bg-accent-bg text-accent-text' : 'border-border-subtle bg-bg-surface text-text-secondary hover:bg-bg-surface-hover'}`}>
          {t(value === 'all' ? 'customers.allCustomers' : 'customers.returningCustomers')}
        </button>)}
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <div className="min-w-0" ref={listRef} tabIndex={-1}>
          <Table columns={columns} data={filteredCustomers} keyExtractor={c => String(c.id)} loading={loading} searchable
            searchPlaceholder={t('customers.searchPlaceholder')} emptyMessage={t('customers.noCustomers')} emptyIcon={Users}
            density="compact" onRowClick={c => setSelectedCustomerId(c.id)} selected={selectedCustomer ? [String(selectedCustomer.id)] : []} />
        </div>
        <section id="customer-details" ref={detailRef} tabIndex={-1} aria-labelledby={selectedCustomer ? 'customer-name' : undefined}
          className={`min-w-0 rounded-xl border border-border-default bg-bg-surface p-4 sm:p-5 ${selectedCustomer ? '' : 'hidden xl:block'}`}>
          {selectedCustomer ? (
            <div>
              <Button variant="ghost" size="lg" className="mb-2 px-0 xl:hidden" onClick={() => {
                setSelectedCustomerId(null);
                listRef.current?.focus();
              }}><ArrowUp className="size-4" />{t('customers.backToList')}</Button>
              <div className="mb-5 flex items-start gap-3">
                <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-bg-inset">
                  <span className="text-2xl font-bold text-text-secondary">{selectedCustomer.name.charAt(0).toUpperCase()}</span>
                </div>
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <h2 id="customer-name" className="text-xl font-semibold">{selectedCustomer.name}</h2>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                    {selectedCustomer.email && <span className="flex min-w-0 items-center gap-1 text-sm text-text-secondary"><Mail className="size-3 shrink-0" /><span className="min-w-0">{selectedCustomer.email}</span></span>}
                    {selectedCustomer.phone && <span className="flex min-w-0 items-center gap-1 text-sm text-text-secondary"><Phone className="size-3 shrink-0" />{selectedCustomer.phone}</span>}
                  </div>
                </div>
              </div>
              <div className="mb-5 grid grid-cols-2 gap-2 sm:gap-3">
                <KpiCard className="p-3" label={t('customers.totalPurchases')} value={selectedCustomer.total_purchases || 0} />
                <KpiCard className="p-3" label={t('customers.totalSpent')} value={`$${(selectedCustomer.total_spent || 0).toLocaleString()}`} />
              </div>
              <div className="mb-5 rounded-xl border border-border-subtle bg-bg-app p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-text-tertiary">{t('customers.lastPurchase')}</p>
                <p className="mt-1 text-sm font-medium text-text-primary">{selectedCustomer.last_purchase ? formatCustomerDate(selectedCustomer.last_purchase, i18n.resolvedLanguage || 'es') : t('customers.firstPurchase')}</p>
              </div>
              {loyaltyProgram.enabled ? <div className="mb-5 rounded-xl border border-border-subtle bg-bg-app p-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-sm">{t('customers.loyaltyCard')}</strong>
                  {Number(selectedCustomer.rewards_available || 0) > 0 && <span className="rounded-full bg-success-bg px-2 py-1 text-xs font-semibold text-success-text">{t('customers.rewardsAvailable', { count: selectedCustomer.rewards_available })}</span>}
                </div>
                <div className="mb-2 h-2 overflow-hidden rounded-full bg-bg-inset" role="progressbar" aria-valuemin={0} aria-valuemax={loyaltyProgram.threshold} aria-valuenow={Math.min(Number(selectedCustomer.loyalty_stamps || 0), loyaltyProgram.threshold)}>
                  <div className="h-full rounded-full bg-accent" style={{ width: `${Math.min(100, Number(selectedCustomer.loyalty_stamps || 0) / loyaltyProgram.threshold * 100)}%` }} />
                </div>
                <p className="text-xs text-text-secondary">{t('customers.loyaltyProgress', { stamps: Number(selectedCustomer.loyalty_stamps || 0) % loyaltyProgram.threshold, threshold: loyaltyProgram.threshold })}</p>
              </div> : <p className="mb-5 rounded-xl bg-bg-app p-3 text-xs text-text-secondary">{t('customers.loyaltyDisabled')}</p>}
              <div className="mb-5">
                <h3 className="mb-2 text-sm font-semibold">{t('customers.recentSales')}</h3>
                {selectedCustomer.recent_sales?.length ? <ul className="divide-y divide-border-subtle rounded-xl border border-border-subtle">
                  {selectedCustomer.recent_sales.map((sale) => <li key={sale.id} className="flex items-start justify-between gap-3 p-3">
                    <span className="min-w-0"><span className="block text-sm font-semibold">#{sale.id} · {sale.items?.length || 0} {t('customers.saleItems')}</span><time className="mt-1 block text-xs text-text-tertiary">{formatCustomerDate(sale.created_at, i18n.resolvedLanguage || 'es')}</time></span>
                    <span className="shrink-0 text-sm font-bold tabular-nums">${Number(sale.total || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </li>)}
                </ul> : <p className="rounded-xl border border-dashed border-border-subtle p-4 text-sm text-text-secondary">{t('customers.noSales')}</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                {canEdit && <Button variant="secondary" size="lg" className="px-3" onClick={() => openEdit(selectedCustomer)}><Pencil className="size-4" /> {t('customers.edit')}</Button>}
                {canDelete && <Button variant="danger" size="lg" className="px-3" disabled={(selectedCustomer.total_purchases || 0) > 0} title={(selectedCustomer.total_purchases || 0) > 0 ? t('customers.deleteWithHistoryDisabled') : undefined} onClick={() => handleDelete(selectedCustomer.id)}><Trash2 className="size-4" /> {t('customers.delete')}</Button>}
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center h-full text-text-tertiary py-12">
              <ShoppingBag className="size-12 mb-3 opacity-30" />
              <p className="text-sm font-medium">{t('customers.selectCustomer')}</p>
            </div>
          )}
        </section>
      </div>
      <Modal open={editModal.open} onClose={() => setEditModal({ open: false, customer: null })} title={editModal.customer ? t('customers.editCustomer') : t('customers.newCustomer')} size="sm"
        hideClose={saving} footer={<>
          {saveError && <p role="alert" className="mb-2 text-sm font-medium text-danger-text">{t('customers.saveError')}</p>}
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="lg" className="flex-1 px-3" disabled={saving} onClick={() => setEditModal({ open: false, customer: null })}>{t('common.cancel')}</Button>
            <Button type="submit" size="lg" className="flex-1 px-3" form={formId} isLoading={saving}>{editModal.customer ? t('common.save') : t('common.create')}</Button>
          </div>
        </>}>
        <form id={formId} onSubmit={handleSave} className="space-y-3">
          {(['name', 'email', 'phone'] as const).map(field => (
            <div className="space-y-1" key={field}>
              <label htmlFor={`${formId}-${field}`} className="block text-sm font-medium text-text-secondary">{t(`customers.${field}`)}</label>
              <Input id={`${formId}-${field}`} type={{ name: 'text', email: 'email', phone: 'tel' }[field]}
                value={form[field]} required={field === 'name'} disabled={saving}
                onChange={e => setForm(f => ({ ...f, [field]: e.target.value }))} />
            </div>
          ))}
        </form>
      </Modal>
    </div>
  );
}
