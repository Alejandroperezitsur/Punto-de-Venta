import React, { useState, useEffect, useCallback, useMemo, memo } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api';
import { Skeleton } from '../ui/Skeleton';
import { ErrorState } from '../ui/ErrorState';
import { SegmentedControl } from '../ui/SegmentedControl';
import { cn } from '../../utils/cn';
import { formatMoney } from '../../utils/format';
import { TrendingUp, Clock, Grid3X3, ShoppingBag } from 'lucide-react';

const ITEMS_PER_PAGE = 40;
const RECENT_MAX = 8;
const catalogGrid = 'grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(150px,1fr))] lg:grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-2.5';

interface QuickProduct {
  id: string;
  name: string;
  price: number;
  stock?: number;
  category?: string;
  sales_count?: number;
  sku?: string;
  barcode?: string;
  barcodes?: string[];
  image?: string;
}

const QuickProductCard = memo(function QuickProductCard({ product, onSelect, compact, busy }: {
  product: QuickProduct; onSelect: (p: QuickProduct) => void; compact: boolean; busy: boolean;
}) {
  const { t } = useTranslation();
  const stockLabel = product.stock === undefined ? '' : t('sales.availableStock', { count: product.stock });
  const isOutOfStock = product.stock !== undefined && product.stock <= 0;
  const isLowStock = product.stock !== undefined && product.stock <= 5 && product.stock > 0;

  return (
    <button
      onClick={() => !isOutOfStock && onSelect(product)}
      disabled={isOutOfStock || busy}
      className={cn(
        'rounded-lg bg-bg-surface border border-border-subtle flex min-w-0 overflow-hidden text-left',
        compact ? 'items-center gap-3 px-3' : 'flex-col',
        busy && 'cursor-wait',
        'transition-all duration-150 group press-effect',
        'hover:border-accent/40 hover:bg-accent-bg/30',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring/30',
        isOutOfStock && 'opacity-40 cursor-not-allowed',
      )}
    >
      {product.image ? (
        <img src={product.image} alt="" loading="lazy" className={cn('shrink-0 object-cover',
          compact ? 'size-10 rounded-md' : 'aspect-[4/3] w-full')} />
      ) : !compact && (
        <div className="flex h-12 w-full items-center justify-center bg-bg-inset">
          <ShoppingBag className="size-5 text-text-tertiary" aria-hidden="true" />
        </div>
      )}
      <span className={cn('flex w-full min-w-0 flex-1 gap-1.5 py-2.5',
        compact ? 'min-h-14 items-center justify-between' : 'flex-col px-3')}>
        <span className="min-w-0">
          <span className="block break-words text-sm font-semibold leading-tight text-text-primary">{product.name}</span>
          {stockLabel && <span className={cn('block text-xs', isOutOfStock ? 'text-danger-text' :
            isLowStock ? 'text-warning-text' : 'text-text-secondary')}>{stockLabel}</span>}
        </span>
        <span className="shrink-0 text-sm font-bold tabular-nums text-text-primary">{formatMoney(product.price)}</span>
      </span>
    </button>
  );
});

export const QuickProducts = React.memo(function QuickProducts({ onSelect, query, onClear }: {
  onSelect: (product: QuickProduct) => void; query: string; onClear: () => void;
}) {
  const { t } = useTranslation();
  const [products, setProducts] = useState<QuickProduct[]>([]);
  const [response, setResponse] = useState<{ query: string; attempt: number; error?: string }>();
  const [page, setPage] = useState(1);
  const [deferredQuery, setDeferredQuery] = useState(query.trim());
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const [sortMode, setSortMode] = useState<string>('default');
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const pending = query.trim() !== deferredQuery || response?.query !== deferredQuery || response?.attempt !== attempt;
  const compact = Boolean(query.trim() || response?.query);

  useEffect(() => {
    const timer = setTimeout(() => setDeferredQuery(query.trim()), query.trim() ? 160 : 0);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let active = true;
    setPage(1);
    const path = deferredQuery ? '/products?take=200&q=' + encodeURIComponent(deferredQuery) : '/products';
    void api(path, { retries: 1 }).then(data => {
      if (!active) return;
      setProducts(Array.isArray(data) ? data : data?.data || []);
      setResponse({ query: deferredQuery, attempt });
    }).catch(error => {
      if (active) setResponse({ query: deferredQuery, attempt, error: error instanceof Error ? error.message : t('sales.searchError') });
    });
    return () => { active = false; };
  }, [attempt, deferredQuery, t]);

  const handleSelect = useCallback((p: QuickProduct) => {
    onSelect(p);
    setRecentIds(prev => [p.id, ...prev.filter(id => id !== p.id)].slice(0, RECENT_MAX));
  }, [onSelect]);

  const categories = useMemo(() => {
    const cats = new Map<string, number>();
    for (const p of products) {
      const cat = p.category || 'General';
      cats.set(cat, (cats.get(cat) || 0) + 1);
    }
    return Array.from(cats.entries()).sort((a, b) => b[1] - a[1]);
  }, [products]);

  const filteredProducts = useMemo(() => {
    let result = products;
    if (activeCategory && !response?.query) {
      result = result.filter(p => (p.category || 'General') === activeCategory);
    }
    if (response?.query && !response.error) {
      const q = response.query.toLowerCase();
      result = result.filter(p =>
        p.name.toLowerCase().includes(q) ||
        p.sku?.toLowerCase().includes(q) ||
        p.barcode?.toLowerCase().includes(q) ||
        p.barcodes?.some(code => code.toLowerCase().includes(q))
      );
    }
    return result;
  }, [products, response, activeCategory]);

  const { recentProducts, topProducts } = useMemo(() => {
    const recent = recentIds.map(id => products.find(p => p.id === id)).filter(Boolean) as QuickProduct[];
    const sorted = [...products].sort((a, b) => (b.sales_count || 0) - (a.sales_count || 0));
    return { recentProducts: recent, topProducts: sorted.slice(0, 8) };
  }, [products, recentIds]);

  const displayProducts = useMemo(() => {
    if (compact || activeCategory) return filteredProducts;
    if (sortMode === 'recent' && recentProducts.length > 0) return recentProducts;
    if (sortMode === 'top') return topProducts;
    return filteredProducts;
  }, [compact, activeCategory, filteredProducts, sortMode, recentProducts, topProducts]);

  const paginatedProducts = displayProducts.slice(0, page * ITEMS_PER_PAGE);
  const hasMore = paginatedProducts.length < displayProducts.length;

  const handleRetry = () => setAttempt(value => value + 1);

  if (!response && !compact) {
    return (
      <div className="space-y-3" role="status">
        <span className="sr-only">{t('sales.loadingCatalog')}</span>
        <div className="flex gap-1.5 overflow-hidden" aria-hidden="true">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-8 w-16 rounded-full" />)}
        </div>
        <div className={catalogGrid} aria-hidden="true">
          {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-28 rounded-lg motion-reduce:animate-none" />)}
        </div>
      </div>
    );
  }

  if (!pending && response?.error) {
    return <ErrorState title={t('sales.searchError')} description={response.error} onRetry={handleRetry} />;
  }

  const sortSegments = [
    { key: 'default', label: 'Todos', icon: Grid3X3 },
    { key: 'top', label: 'Top', icon: TrendingUp },
    { key: 'recent', label: 'Recientes', icon: Clock },
  ];

  return (
    <div className="flex flex-col gap-3 h-full">
      {compact && (
        <div role="status" className="flex min-h-6 items-center gap-3 text-sm text-text-secondary">
          {pending ? t('sales.searching') : displayProducts.length === 0 ? t('sales.noMatches', { query: deferredQuery }) : ''}
          {!pending && displayProducts.length === 0 && <button type="button" onClick={onClear}
            className="min-h-11 shrink-0 underline">{t('sales.clearSearch')}</button>}
        </div>
      )}
      {!compact && products.length > 0 && (
        <SegmentedControl segments={sortSegments} value={sortMode} onChange={key => { setSortMode(key); setPage(1); }} size="sm" />
      )}

      {!compact && categories.length > 1 && (
        <div className="relative shrink-0">
          <div className="absolute right-0 top-0 bottom-0 w-8 bg-gradient-to-l from-bg-surface to-transparent z-10 pointer-events-none" />
          <div className="flex gap-1.5 overflow-x-auto pb-1.5 shrink-0 scrollbar-none">
            <button
              onClick={() => { setActiveCategory(null); setPage(1); }}
              className={cn(
                'shrink-0 px-3 py-1.5 rounded-full text-[11px] font-semibold transition-all duration-150',
                !activeCategory
                  ? 'bg-action-primary text-[var(--bg-surface)]'
                  : 'text-text-tertiary hover:text-text-primary hover:bg-bg-surface-hover border border-border-subtle',
              )}
            >
              Todos
              <span className="ml-1.5 text-[9px] opacity-60">{products.length}</span>
            </button>
            {categories.map(([cat, count]) => (
              <button
                key={cat}
                onClick={() => { setActiveCategory(cat === activeCategory ? null : cat); setPage(1); }}
                className={cn(
                  'shrink-0 px-3 py-1.5 rounded-full text-[11px] font-semibold transition-all duration-150 truncate max-w-[140px]',
                  activeCategory === cat
                    ? 'bg-action-primary text-[var(--bg-surface)]'
                    : 'text-text-tertiary hover:text-text-primary hover:bg-bg-surface-hover border border-border-subtle',
                )}
                title={`${cat} (${count})`}
              >
                {cat}
                <span className="ml-1 text-[9px] opacity-60">{count}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {displayProducts.length === 0 && !compact && !pending && !activeCategory && (
        <div className="flex-1 flex items-center justify-center">
          <p className="text-xs font-semibold text-text-tertiary">No hay productos disponibles</p>
        </div>
      )}

      {displayProducts.length > 0 && (
        <div aria-busy={pending} className={compact ? 'grid gap-2' : catalogGrid}>
          {paginatedProducts.map(p => (
            <QuickProductCard key={p.id} product={p} onSelect={handleSelect} compact={compact} busy={pending} />
          ))}
        </div>
      )}

      {hasMore && !pending && (
        <button
          onClick={() => setPage(p => p + 1)}
          className="text-[10px] font-bold text-text-tertiary hover:text-text-primary transition-colors py-2 uppercase tracking-wider"
        >
          + {displayProducts.length - paginatedProducts.length} mas
        </button>
      )}
    </div>
  );
});
