import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { FolderTree, Pencil, Plus, RefreshCw, Tags, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import { useUserStore } from '../store/userStore';
import { PERMISSIONS } from '../lib/rolePermissions';
import { Table, type Column } from '../components/ui/Table';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { useToast } from '../components/ui/Toast';
import { cacheOfflineCategories } from '../lib/offlineDB';

interface Category {
  id: number;
  name: string;
  parent_id: number | null;
  _count?: { products?: number; children?: number };
}

export default function CategoriesView() {
  const { t } = useTranslation();
  const formId = useId();
  const hasPermission = useUserStore(state => state.hasPermission);
  const toast = useToast();
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [form, setForm] = useState({ name: '', parent_id: '' });

  const canCreate = hasPermission(PERMISSIONS.PRODUCTS_CREATE);
  const canEdit = hasPermission(PERMISSIONS.PRODUCTS_EDIT);
  const canDelete = hasPermission(PERMISSIONS.PRODUCTS_DELETE);
  const categoriesById = useMemo(() => new Map(categories.map(category => [category.id, category])), [categories]);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const response = await api('/categories');
      const next = Array.isArray(response) ? response : [];
      setCategories(next);
      cacheOfflineCategories(next);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const closeForm = () => {
    setFormOpen(false);
    setEditing(null);
    setForm({ name: '', parent_id: '' });
    setSaveError(false);
  };

  const openCreate = () => {
    setFormOpen(true);
    setEditing(null);
    setForm({ name: '', parent_id: '' });
    setSaveError(false);
  };

  const openEdit = (category: Category) => {
    setFormOpen(true);
    setEditing(category);
    setForm({ name: category.name, parent_id: category.parent_id ? String(category.parent_id) : '' });
    setSaveError(false);
  };

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || !form.name.trim()) return;
    setSaving(true);
    setSaveError(false);
    try {
      const payload = { name: form.name.trim(), parent_id: form.parent_id ? Number(form.parent_id) : null };
      if (editing) await api(`/categories/${editing.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      else await api('/categories', { method: 'POST', body: JSON.stringify(payload) });
      toast(editing ? t('categories.updated') : t('categories.created'), 'success');
      closeForm();
      await load();
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (category: Category) => {
    if (!window.confirm(t('categories.confirmDelete', { name: category.name }))) return;
    try {
      await api(`/categories/${category.id}`, { method: 'DELETE' });
      toast(t('categories.deleted'), 'success');
      await load();
    } catch {
      toast(t('categories.deleteError'), 'error');
    }
  };

  const columns: Column<Category>[] = [
    { key: 'name', label: t('categories.name'), render: category => <span className="font-semibold text-text-primary">{category.name}</span> },
    { key: 'parent_id', label: t('categories.parent'), render: category => category.parent_id ? categoriesById.get(category.parent_id)?.name || '—' : <span className="text-text-tertiary">{t('categories.root')}</span> },
    { key: 'products', label: t('categories.products'), render: category => <span className="tabular-nums">{category._count?.products ?? 0}</span> },
    { key: 'children', label: t('categories.subcategories'), render: category => <span className="tabular-nums">{category._count?.children ?? 0}</span> },
    { key: 'actions', label: '', sortable: false, className: 'w-28', render: category => (
      <div className="flex justify-end gap-1">
        {canEdit && <Button variant="ghost" className="size-11 px-0" onClick={() => openEdit(category)} aria-label={t('categories.edit')} title={t('categories.edit')}><Pencil className="size-4" /></Button>}
        {canDelete && <Button variant="ghost" className="size-11 px-0 hover:bg-danger-bg hover:text-danger-text"
          disabled={Boolean(category._count?.products || category._count?.children)}
          onClick={() => void remove(category)} aria-label={t('categories.delete')} title={t('categories.delete')}><Trash2 className="size-4" /></Button>}
      </div>
    ) },
  ];

  return (
    <div className="pos-workspace">
      <PageHeader title={t('categories.title')} description={t('categories.description')} icon={Tags}
        actions={canCreate ? <Button onClick={openCreate}><Plus className="size-4" />{t('categories.new')}</Button> : undefined} />
      {loadError ? (
        <div className="grid justify-items-center gap-3 rounded-xl border border-border-subtle bg-bg-surface p-8 text-center">
          <p role="alert" className="text-sm text-danger-text">{t('categories.loadError')}</p>
          <Button variant="secondary" onClick={() => void load()}><RefreshCw className="size-4" />{t('common.tryAgain')}</Button>
        </div>
      ) : (
        <Table columns={columns} data={categories} keyExtractor={category => category.id} loading={loading}
          searchable searchPlaceholder={t('categories.search')} emptyMessage={t('categories.empty')} emptyIcon={FolderTree}
          renderMobileRow={category => (
            <article className="grid gap-2">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="break-words font-semibold text-text-primary">{category.name}</h2>
                  <p className="text-xs text-text-secondary">{category.parent_id ? categoriesById.get(category.parent_id)?.name : t('categories.root')}</p>
                </div>
                <span className="shrink-0 text-xs tabular-nums text-text-secondary">{t('categories.productCount', { count: category._count?.products ?? 0 })}</span>
              </div>
              {(category._count?.products || category._count?.children) ? <p className="text-xs text-text-tertiary">{t('categories.cannotDelete')}</p> : null}
              <div className="flex justify-end gap-1">
                {canEdit && <Button variant="ghost" className="size-11" onClick={() => openEdit(category)} aria-label={t('categories.edit')}><Pencil className="size-4" /></Button>}
                {canDelete && <Button variant="ghost" className="size-11 hover:bg-danger-bg hover:text-danger-text"
                  disabled={Boolean(category._count?.products || category._count?.children)}
                  onClick={() => void remove(category)} aria-label={t('categories.delete')}><Trash2 className="size-4" /></Button>}
              </div>
            </article>
          )} />
      )}

      <Modal open={formOpen}
        onClose={closeForm} title={editing ? t('categories.editTitle') : t('categories.newTitle')} size="sm" hideClose={saving}
        footer={<>
          {saveError && <p role="alert" className="mb-2 text-sm text-danger-text">{t('categories.saveError')}</p>}
          <div className="flex gap-2">
            <Button variant="secondary" size="lg" className="flex-1" disabled={saving} onClick={closeForm}>{t('common.cancel')}</Button>
            <Button type="submit" size="lg" className="flex-1" form={formId} isLoading={saving}>{editing ? t('common.save') : t('common.create')}</Button>
          </div>
        </>}>
        <form id={formId} className="grid gap-4" onSubmit={save}>
          <div className="space-y-1.5">
            <label htmlFor={`${formId}-name`} className="text-sm font-medium text-text-secondary">{t('categories.name')}</label>
            <Input id={`${formId}-name`} value={form.name} maxLength={64} autoFocus required disabled={saving}
              onChange={event => setForm(current => ({ ...current, name: event.target.value }))} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor={`${formId}-parent`} className="text-sm font-medium text-text-secondary">{t('categories.parent')}</label>
            <Select id={`${formId}-parent`} value={form.parent_id} disabled={saving}
              placeholder={t('categories.root')}
              options={categories.filter(category => category.id !== editing?.id).map(category => ({ value: String(category.id), label: category.name }))}
              onChange={value => setForm(current => ({ ...current, parent_id: value }))} />
          </div>
        </form>
      </Modal>
    </div>
  );
}
