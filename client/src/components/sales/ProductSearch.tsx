import React, { useId, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api';
import type { CartItem } from '../../store/cartStore';
import { useToast } from '../ui/Toast';

interface ProductSearchProps {
  query: string;
  onQueryChange: (query: string) => void;
  onAdd: (item: CartItem) => boolean;
  onReject: () => void;
}

export function ProductSearch({ query, onQueryChange, onAdd, onReject }: ProductSearchProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const pending = useRef(false);
  const [scanning, setScanning] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!query.trim() || pending.current) return;

    const submitted = query;
    pending.current = true;
    setScanning(true);
    try {
      const product = await api('/products/scan/' + encodeURIComponent(submitted.trim()), {
        allowMissing: true,
      });
      if (inputRef.current?.value !== submitted || !product) return;
      if (onAdd(product)) {
        onQueryChange('');
        inputRef.current?.focus({ preventScroll: true });
        toast(product.name + ' ' + t('sales.productAdded'), 'success');
      } else {
        toast(t('sales.insufficientStock'), 'warning');
      }
    } catch {
      onReject();
      toast(t('sales.searchError'), 'error');
    } finally {
      pending.current = false;
      setScanning(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex items-center min-w-0 h-12 rounded-lg border border-border-default bg-bg-surface focus-within:ring-2 focus-within:ring-focus-ring/30" role="search" aria-busy={scanning}>
      <Search aria-hidden="true" className="size-5 mx-3 shrink-0 text-text-secondary" />
      <input
        ref={inputRef}
        data-scan-input
        type="text"
        value={query}
        onChange={event => onQueryChange(event.target.value)}
        placeholder={t('sales.searchPlaceholder')}
        aria-label={t('shortcuts.search')}
        aria-describedby={hintId}
        className="flex-1 min-w-0 h-full bg-transparent outline-none pr-2 text-sm text-text-primary"
        autoComplete="off"
        autoFocus
      />
      <span id={hintId} className="sr-only">{t('sales.searchHint')}</span>
    </form>
  );
}
