import React, { useState, useMemo } from 'react';
import { ChevronUp, ChevronDown, ChevronsUpDown, Search, CheckSquare, Square } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../utils/cn';
import { Input } from './Input';
import { EmptyState } from './EmptyState';

export interface Column<T> {
  key: string;
  label: string;
  sortable?: boolean;
  render?: (item: T) => React.ReactNode;
  className?: string;
  hideOnMobile?: boolean;
}

interface TableProps<T> {
  columns: Column<T>[];
  data: T[];
  keyExtractor: (item: T) => string | number;
  density?: 'compact' | 'comfortable';
  searchable?: boolean;
  searchPlaceholder?: string;
  pageSize?: number;
  sortable?: boolean;
  onRowClick?: (item: T) => void;
  emptyMessage?: string;
  emptyIcon?: React.ElementType;
  loading?: boolean;
  className?: string;
  selectable?: boolean;
  selected?: string[];
  onSelectionChange?: (keys: string[]) => void;
  bulkActions?: { label: string; onClick: (keys: string[]) => void; variant?: 'default' | 'danger' }[];
  renderMobileRow?: (item: T) => React.ReactNode;
}

function readField<T>(item: T, key: string): unknown {
  if (typeof item !== 'object' || item === null) return undefined;
  return Object.getOwnPropertyDescriptor(item, key)?.value;
}

const densityStyles = {
  compact: 'py-2 px-3 text-sm',
  comfortable: 'py-3 px-4 text-sm',
};

function Table<T>({
  columns, data, keyExtractor, density = 'comfortable',
  searchable = false, searchPlaceholder = 'Buscar...', pageSize = 20,
  sortable = true, onRowClick, emptyMessage, emptyIcon, loading = false,
  className, selectable, selected = [], onSelectionChange, bulkActions, renderMobileRow,
}: TableProps<T>) {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(0);

  const filtered = useMemo(() => {
    let items = data;
    if (search) {
      const q = search.toLowerCase();
      items = items.filter(item =>
        columns.some(col => String(readField(item, col.key) ?? '').toLowerCase().includes(q))
      );
    }
    if (sortKey) {
      items = [...items].sort((a, b) => {
        const aVal = readField(a, sortKey) ?? '';
        const bVal = readField(b, sortKey) ?? '';
        const cmp = typeof aVal === 'number' && typeof bVal === 'number'
          ? aVal - bVal
          : String(aVal).localeCompare(String(bVal));
        return sortDir === 'asc' ? cmp : -cmp;
      });
    }
    return items;
  }, [data, search, sortKey, sortDir, columns]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paged = filtered.slice(page * pageSize, (page + 1) * pageSize);

  const toggleSort = (key: string) => {
    if (sortKey === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortKey(key); setSortDir('asc'); }
  };

  const allSelected = paged.length > 0 && paged.every(item => selected.includes(String(keyExtractor(item))));
  const toggleAll = () => {
    if (!onSelectionChange) return;
    const pageKeys = paged.map(item => String(keyExtractor(item)));
    if (allSelected) onSelectionChange(selected.filter(k => !pageKeys.includes(k)));
    else onSelectionChange([...new Set([...selected, ...pageKeys])]);
  };
  const toggleOne = (key: string) => {
    if (!onSelectionChange) return;
    onSelectionChange(selected.includes(key) ? selected.filter(k => k !== key) : [...selected, key]);
  };

  const hasSelection = selected.length > 0;

  return (
    <div className={cn('flex flex-col rounded-lg bg-bg-surface border border-border-subtle overflow-hidden', className)}>
      {searchable && (
        <div className="p-3 border-b border-border-subtle">
          <Input
            icon={<Search className="size-3.5" />}
            placeholder={searchPlaceholder}
            value={search}
            onChange={e => { setSearch(e.target.value); setPage(0); }}
          />
        </div>
      )}

      <div className={cn('overflow-x-auto', renderMobileRow && 'hidden md:block')}>
        <table className="w-full">
          <thead>
            <tr className="border-b border-border-subtle bg-bg-surface-raised sticky top-0 z-10">
              {selectable && (
                <th className={cn('w-12 text-left', densityStyles[density])}>
                  <button onClick={toggleAll} className="text-text-tertiary hover:text-text-primary transition-colors">
                    {allSelected ? <CheckSquare className="size-4" /> : <Square className="size-4" />}
                  </button>
                </th>
              )}
              {columns.map(col => (
                <th
                  key={col.key}
                  className={cn(
                    'text-left font-semibold text-text-tertiary text-[var(--text-label)] tracking-wider select-none',
                    densityStyles[density],
                    col.sortable !== false && sortable && 'cursor-pointer hover:text-text-primary transition-colors',
                    col.hideOnMobile && 'hidden md:table-cell',
                    col.className,
                  )}
                  onClick={() => (col.sortable !== false && sortable) && toggleSort(col.key)}
                >
                  <div className="flex items-center gap-1.5">
                    <span>{col.label}</span>
                    {col.sortable !== false && sortable && (
                      <span className="shrink-0 text-text-disabled">
                        {sortKey === col.key
                          ? (sortDir === 'asc' ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />)
                          : <ChevronsUpDown className="size-3" />
                        }
                      </span>
                    )}
                  </div>
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            {loading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i} className="border-b border-border-subtle last:border-0">
                  {selectable && <td className={densityStyles[density]}><div className="h-4 rounded bg-bg-inset shimmer w-4" /></td>}
                  {columns.map(col => (
                    <td key={col.key} className={cn(densityStyles[density], col.hideOnMobile && 'hidden md:table-cell')}>
                      <div className="h-4 rounded bg-bg-inset shimmer w-3/4" />
                    </td>
                  ))}
                </tr>
              ))
            ) : paged.length === 0 ? (
              <tr>
                <td colSpan={selectable ? columns.length + 1 : columns.length} className="p-8">
                  <EmptyState title={emptyMessage || 'No se encontraron registros'} icon={emptyIcon} />
                </td>
              </tr>
            ) : (
              paged.map(item => {
                const key = String(keyExtractor(item));
                const isSelected = selected.includes(key);
                return (
                  <tr
                    key={key}
                    className={cn(
                      'border-b border-border-subtle last:border-0 transition-colors duration-150',
                      onRowClick && 'cursor-pointer hover:bg-bg-surface-hover',
                      isSelected && 'bg-accent-bg/30',
                    )}
                    onClick={() => onRowClick?.(item)}
                  >
                    {selectable && (
                      <td className={densityStyles[density]} onClick={e => { e.stopPropagation(); toggleOne(key); }}>
                        <button className="hover:text-text-primary transition-colors text-text-tertiary">
                          {isSelected ? <CheckSquare className="size-4" /> : <Square className="size-4" />}
                        </button>
                      </td>
                    )}
                    {columns.map(col => (
                      <td
                        key={col.key}
                        className={cn(
                          densityStyles[density],
                          'text-text-primary',
                          col.hideOnMobile && 'hidden md:table-cell',
                          col.className,
                        )}
                      >
                        {col.render ? col.render(item) : String(readField(item, col.key) ?? '')}
                      </td>
                    ))}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {renderMobileRow && (
        <div className="md:hidden" aria-busy={loading}>
          {loading ? (
            <div className="grid gap-3 p-3" role="status" aria-label={t('common.loading')}>
              {Array.from({ length: 4 }, (_, index) => <div key={index} className="shimmer h-28 rounded-xl" />)}
            </div>
          ) : paged.length === 0 ? (
            <div className="p-4"><EmptyState title={emptyMessage || 'No se encontraron registros'} icon={emptyIcon} /></div>
          ) : (
            <ul className="divide-y divide-border-default">
              {paged.map(item => <li key={keyExtractor(item)} className="p-3">{renderMobileRow(item)}</li>)}
            </ul>
          )}
        </div>
      )}

      {selectable && hasSelection && bulkActions && bulkActions.length > 0 && (
        <div className="flex items-center gap-3 px-4 py-3 border-t border-border-subtle bg-bg-surface-raised">
          <span className="text-sm font-medium text-text-secondary">{selected.length} seleccionado{selected.length !== 1 ? 's' : ''}</span>
          <div className="flex-1" />
          {bulkActions.map((action, i) => (
            <button
              key={i}
              onClick={() => action.onClick(selected)}
              className={cn(
                'px-3 py-1.5 rounded-md text-sm font-medium transition-colors',
                action.variant === 'danger'
                  ? 'text-danger hover:bg-danger-bg'
                  : 'text-text-secondary hover:bg-bg-surface-hover',
              )}
            >
              {action.label}
            </button>
          ))}
        </div>
      )}

      {totalPages > 1 && !hasSelection && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle px-3 py-3 sm:px-4">
          <span className="text-xs text-text-tertiary">
            {filtered.length} registro{filtered.length !== 1 ? 's' : ''}
          </span>
          <div className="flex max-w-full flex-wrap items-center gap-1">
            <button
              onClick={() => setPage(p => Math.max(0, p - 1))}
              disabled={page === 0}
              className="px-2.5 py-1.5 rounded-md text-xs font-medium hover:bg-bg-surface-hover disabled:opacity-40 disabled:cursor-not-allowed text-text-secondary"
            >
              Anterior
            </button>
            {Array.from({ length: Math.min(totalPages, 7) }).map((_, i) => {
              const start = Math.max(0, Math.min(page - 3, totalPages - 7));
              const pageNum = totalPages <= 7 ? i : start + i;
              if (pageNum >= totalPages) return null;
              return (
                <button
                  key={pageNum}
                  onClick={() => setPage(pageNum)}
                  className={cn(
                    'hidden size-8 rounded-md text-xs font-medium transition-colors sm:inline-flex sm:items-center sm:justify-center',
                    pageNum === page
                      ? 'bg-action-primary text-[var(--bg-surface)]'
                      : 'hover:bg-bg-surface-hover text-text-tertiary',
                  )}
                >
                  {pageNum + 1}
                </button>
              );
            })}
            <button
              onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))}
              disabled={page >= totalPages - 1}
              className="px-2.5 py-1.5 rounded-md text-xs font-medium hover:bg-bg-surface-hover disabled:opacity-40 disabled:cursor-not-allowed text-text-secondary"
            >
              Siguiente
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export { Table };
export type { TableProps };
