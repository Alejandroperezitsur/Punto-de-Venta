import { Button as AstryxButton } from '@astryxdesign/core/Button';
import React, { useState, useEffect, useCallback, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Table, Column } from '../components/ui/Table';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { Modal } from '../components/ui/Modal';
import { Badge } from '../components/ui/Badge';
import { PageHeader } from '../components/ui/PageHeader';
import { useToast } from '../components/ui/Toast';
import { api } from '../lib/api';
import { formatMoney } from '../utils/format';
import { Package, Plus, Pencil, Trash2, MoveVertical, RefreshCw } from 'lucide-react';
import { getDB } from '../lib/db';
import { normalizeInventoryMovements, type InventoryMovement } from '../lib/inventoryMovements';
import { isStaticEnv } from '../utils/env';
import { useUserStore } from '../store/userStore';
import { PERMISSIONS } from '../lib/rolePermissions';
import { cacheOfflineCategories } from '../lib/offlineDB';

interface Product {
  id: number;
  name: string;
  price: number;
  cost?: number;
  stock: number;
  min_stock?: number;
  category?: string;
  category_id?: number | null;
  barcode?: string;
  created_at: string;
}

interface CategoryOption {
  id: number;
  name: string;
}

export default function ProductsView() {
  const { t } = useTranslation();
  const hasPermission = useUserStore(state => state.hasPermission);
  const formId = useId();
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [editModal, setEditModal] = useState<{ open: boolean; product: Product | null }>({ open: false, product: null });
  const [form, setForm] = useState({ name: '', price: '', cost: '', stock: '', min_stock: '', category: '', barcode: '' });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const toast = useToast();
  const [movementModal, setMovementModal] = useState<{ open: boolean; productId: number | null }>({ open: false, productId: null });
  const [hasMore, setHasMore] = useState(false);
  const [cursor, setCursor] = useState<string | null>(null);
  const canCreate = hasPermission(PERMISSIONS.PRODUCTS_CREATE);
  const canEdit = hasPermission(PERMISSIONS.PRODUCTS_EDIT);
  const canDelete = hasPermission(PERMISSIONS.PRODUCTS_DELETE);

  const load = useCallback(async (reset = true) => {
    setLoading(true);
    try {
      if (reset) {
        const data = await api('/products?take=200');
        const result = Array.isArray(data) ? data : data?.data || [];
        setProducts(result);
        setHasMore(data?.pagination?.hasMore || false);
        setCursor(data?.pagination?.nextCursor || null);
      } else if (cursor) {
        const data = await api(`/products?take=200&cursor=${cursor}`);
        const result = Array.isArray(data) ? data : data?.data || [];
        setProducts(prev => [...prev, ...result]);
        setHasMore(data?.pagination?.hasMore || false);
        setCursor(data?.pagination?.nextCursor || null);
      }
    } catch { toast(t('products.loadError'), 'error'); }
    finally { setLoading(false); }
  }, [toast, cursor, t]);

  const loadCategories = useCallback(async () => {
    try {
      const response = await api('/categories');
      const next = Array.isArray(response) ? response : [];
      setCategories(next);
      cacheOfflineCategories(next);
    } catch {
      setCategories([]);
    }
  }, []);

  useEffect(() => { load(true); }, []);
  useEffect(() => { void loadCategories(); }, [loadCategories]);

  const openCreate = () => {
    setSaveError(false);
    setForm({ name: '', price: '', cost: '', stock: '0', min_stock: '5', category: '', barcode: '' });
    setEditModal({ open: true, product: null });
  };

  const openEdit = (p: Product) => {
    setSaveError(false);
    setForm({ name: p.name, price: String(p.price), cost: String(p.cost || ''), stock: String(p.stock), min_stock: String(p.min_stock || ''), category: p.category_id ? String(p.category_id) : '', barcode: p.barcode || '' });
    setEditModal({ open: true, product: p });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setSaveError(false);
    try {
      const payload = { name: form.name, price: parseFloat(form.price), cost: form.cost ? parseFloat(form.cost) : undefined, stock: parseInt(form.stock) || 0, min_stock: form.min_stock ? parseInt(form.min_stock) : undefined, category_id: form.category ? Number(form.category) : null, barcode: form.barcode || undefined, movement_idempotency_key: crypto.randomUUID?.() || `stock-${Date.now()}` };
      if (editModal.product) {
        await api(`/products/${editModal.product.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        toast(t('products.updated'), 'success');
      } else {
        await api('/products', { method: 'POST', body: JSON.stringify(payload) });
        toast(t('products.created'), 'success');
      }
      setEditModal({ open: false, product: null });
      load();
    } catch { setSaveError(true); }
    finally { setSaving(false); }
  };

  const handleDelete = async (id: number) => {
    if (!confirm(t('products.confirmDelete'))) return;
    try { await api(`/products/${id}`, { method: 'DELETE' }); toast(t('products.deleted'), 'success'); load(); }
    catch { toast(t('products.deleteError'), 'error'); }
  };

  const renderStock = (p: Product) => {
    const isOut = p.stock <= 0;
    const isLow = !isOut && p.min_stock != null && p.stock <= p.min_stock;
    return (
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className={isOut ? 'font-semibold text-danger-text' : isLow ? 'font-semibold text-warning-text' : 'font-semibold'}>{p.stock}</span>
        {isLow && <Badge variant="warning" size="xs">{t('products.low')}</Badge>}
        {isOut && <Badge variant="danger" size="xs">{t('products.outOfStock')}</Badge>}
      </div>
    );
  };

  const renderActions = (p: Product) => (
    <div className="flex items-center justify-end gap-1">
      {canEdit && <Button variant="ghost" className="size-11 px-0" onClick={() => openEdit(p)} aria-label={t('products.edit')} title={t('products.edit')}><Pencil className="size-4" /></Button>}
      <Button variant="ghost" className="size-11 px-0" onClick={() => setMovementModal({ open: true, productId: p.id })} aria-label={t('products.movements')} title={t('products.movements')}><MoveVertical className="size-4" /></Button>
      {canDelete && <Button variant="ghost" className="size-11 px-0 hover:bg-danger-bg hover:text-danger-text" onClick={() => handleDelete(p.id)} aria-label={t('products.delete')} title={t('products.delete')}><Trash2 className="size-4" /></Button>}
    </div>
  );

  const columns: Column<Product>[] = [
    { key: 'name', label: t('products.product'), render: p => <span className="font-semibold text-text-primary text-sm">{p.name}</span> },
    { key: 'price', label: t('products.price'), render: p => <span className="font-semibold tabular-nums">{formatMoney(p.price)}</span> },
    { key: 'stock', label: t('products.stock'), render: renderStock },
    { key: 'category', label: t('products.category'), hideOnMobile: true, render: p => p.category ? <Badge variant="neutral" size="xs">{p.category}</Badge> : <span className="text-text-disabled">-</span> },
    { key: 'actions', label: '', sortable: false, render: renderActions, className: 'w-40' },
  ];

  return (
    <div className="pos-workspace">
      <PageHeader title={t('products.title')} description={t('products.description')} icon={Package}
        actions={canCreate ? <AstryxButton onClick={openCreate} label={t('products.newProduct')} variant="primary" icon={<Plus size={16} />} className="pos-control pos-primary" /> : undefined} />
      <Table columns={columns} data={products} keyExtractor={p => String(p.id)} loading={loading} searchable
        searchPlaceholder={t('products.searchPlaceholder')} emptyMessage={t('products.noProducts')} emptyIcon={Package}
        renderMobileRow={p => (
          <article className="grid gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <h2 className="min-w-0 flex-1 text-sm font-semibold [overflow-wrap:anywhere]">{p.name}</h2>
              <p className="text-sm font-semibold tabular-nums">{formatMoney(p.price)}</p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-2 text-sm">
              <dl className="flex flex-wrap items-baseline gap-x-2">
                <dt className="text-text-secondary">{t('products.stock')}</dt>
                <dd>{renderStock(p)}</dd>
              </dl>
              {renderActions(p)}
            </div>
          </article>
        )} />
      <Modal open={editModal.open} onClose={() => setEditModal({ open: false, product: null })} title={editModal.product ? t('products.editProduct') : t('products.newProduct')} size="md"
        hideClose={saving} footer={<>
          {saveError && <p role="alert" className="mb-2 text-sm font-medium text-danger-text">{t('products.saveError')}</p>}
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="lg" className="flex-1 px-3" disabled={saving} onClick={() => setEditModal({ open: false, product: null })}>{t('common.cancel')}</Button>
            <Button type="submit" size="lg" className="flex-1 px-3" form={formId} isLoading={saving}>{editModal.product ? t('common.save') : t('common.create')}</Button>
          </div>
        </>}>
        <form id={formId} onSubmit={handleSave} className="grid gap-3 sm:grid-cols-2">
          {([
            { key: 'name', label: 'name', required: true, full: true },
            { key: 'price', label: 'price', inputMode: 'decimal', step: '0.01', required: true },
            { key: 'cost', label: 'cost', inputMode: 'decimal', step: '0.01' },
            { key: 'stock', label: 'stock', inputMode: 'numeric' },
            { key: 'min_stock', label: 'minStock', inputMode: 'numeric' },
            { key: 'barcode', label: 'barcode' },
          ] as const satisfies ReadonlyArray<{
            key: keyof typeof form; label: string; required?: boolean; full?: boolean;
            inputMode?: 'decimal' | 'numeric'; step?: string;
          }>).map(field => {
            const id = `${formId}-${field.key}`;
            const inputMode = 'inputMode' in field ? field.inputMode : undefined;
            return (
              <div key={field.key} className={'full' in field ? 'space-y-1 sm:col-span-2' : 'space-y-1'}>
                <label htmlFor={id} className="block text-sm font-medium text-text-secondary">{t(`products.${field.label}`)}</label>
                <Input id={id} type={inputMode ? 'number' : 'text'} inputMode={inputMode}
                  step={'step' in field ? field.step : undefined} min={inputMode ? '0' : undefined}
                  value={form[field.key]} required={'required' in field} disabled={saving}
                  onChange={e => setForm(f => ({ ...f, [field.key]: e.target.value }))} />
              </div>
            );
          })}
          <div className="space-y-1">
            <label htmlFor={`${formId}-category`} className="block text-sm font-medium text-text-secondary">{t('products.category')}</label>
            <Select id={`${formId}-category`} value={form.category} disabled={saving}
              placeholder={t('categories.none')}
              options={categories.map(category => ({ value: String(category.id), label: category.name }))}
              onChange={value => setForm(current => ({ ...current, category: value }))} />
          </div>
        </form>
      </Modal>
      {movementModal.productId && <MovementHistoryModal productId={movementModal.productId} onClose={() => setMovementModal({ open: false, productId: null })} />}
    </div>
  );
}

function MovementHistoryModal({ productId, onClose }: { productId: number; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const [movements, setMovements] = useState<InventoryMovement[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const [response, db] = await Promise.all([
        api(`/products/${productId}/movements`),
        getDB(),
      ]);
      const remote = Array.isArray(response) ? response : Array.isArray(response?.data) ? response.data : [];
      const local = (await db.getAll('offlineMovements')).filter((movement) =>
        String(movement.product_id) === String(productId) && (isStaticEnv || !movement.synced),
      );
      setMovements(normalizeInventoryMovements([...local, ...remote]));
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [productId]);

  useEffect(() => { void load(); }, [load]);

  return (
    <Modal open={true} onClose={onClose} title={t('products.movementHistory')} size="lg">
      {loading ? <p className="text-sm text-text-tertiary text-center py-8" role="status">{t('products.loading')}</p> :
       loadError ? <div className="grid justify-items-center gap-3 py-8 text-center"><p role="alert" className="text-sm text-danger-text">{t('products.movementsLoadError')}</p><Button variant="secondary" onClick={() => void load()}><RefreshCw className="size-4" />{t('common.tryAgain')}</Button></div> :
       movements.length === 0 ? <p className="text-sm text-text-tertiary text-center py-8">{t('products.noMovements')}</p> :
       <Table
         columns={[
            { key: 'type', label: t('products.type'), render: m => <Badge variant={m.type === 'in' ? 'success' : m.type === 'out' ? 'danger' : 'neutral'} size="xs">{t(`products.movementTypes.${m.type}`)}</Badge> },
            { key: 'change', label: t('products.quantity'), render: m => <span className={`font-bold tabular-nums ${m.change > 0 ? 'text-success' : m.change < 0 ? 'text-danger' : ''}`}>{m.change > 0 ? '+' : ''}{new Intl.NumberFormat(i18n.resolvedLanguage || 'es').format(m.change)}</span> },
            { key: 'reason', label: t('products.reason'), render: m => m.reason || <span className="text-text-tertiary">{t('products.reasonUnavailable')}</span> },
            { key: 'created_at', label: t('products.date'), render: m => m.created_at ? <time dateTime={m.created_at.toISOString()}>{m.created_at.toLocaleString(i18n.resolvedLanguage || 'es')}</time> : <span className="text-text-tertiary">{t('products.dateUnavailable')}</span> },
         ]}
         data={movements} keyExtractor={m => String(m.id)} density="compact" />}
    </Modal>
  );
}
