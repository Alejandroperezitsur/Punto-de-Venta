import React, { useState, useCallback, useRef } from 'react';
import { UserPlus, X } from 'lucide-react';
import { api } from '../../lib/api';
import { useTranslation } from 'react-i18next';
import { Modal } from '../ui/Modal';
import { Input } from '../ui/Input';
import { useCartStore, type CartCustomer } from '../../store/cartStore';

interface Customer {
  id: number | string;
  name: string;
  phone?: string;
  email?: string;
  loyalty_stamps?: number;
  rewards_available?: number;
}

export function useCustomerSelector() {
  const selectedCustomer = useCartStore(state => state.customer);
  const setCustomer = useCartStore(state => state.setCustomer);
  const [isModalOpen, setModalOpen] = useState(false);

  const selectCustomer = useCallback((c: Customer) => {
    setCustomer({ id: String(c.id), name: c.name, loyaltyStamps: Number(c.loyalty_stamps || 0), rewardsAvailable: Number(c.rewards_available || 0) });
    setModalOpen(false);
  }, [setCustomer]);

  const clearCustomer = useCallback(() => setCustomer(null), [setCustomer]);

  return { selectedCustomer, isModalOpen, setModalOpen, selectCustomer, clearCustomer };
}

export const CustomerSearchModal = React.memo(function CustomerSearchModal({
  open,
  onClose,
  onSelect,
}: {
  open: boolean;
  onClose: () => void;
  onSelect: (c: Customer) => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    if (open) {
      setQuery('');
      setResults([]);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [open]);

  React.useEffect(() => {
    if (!open || query.trim().length < 2) { setResults([]); return; }
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await api(`/customers?q=${encodeURIComponent(query.trim())}&take=10`);
        const data = Array.isArray(res) ? res : res.data || [];
        setResults(data);
      } catch { setResults([]); }
      finally { setLoading(false); }
    }, 300);
    return () => { if (timerRef.current) clearTimeout(timerRef.current); };
  }, [query, open]);

  if (!open) return null;

  return (
    <Modal open={open} onClose={onClose} title={t('customers.searchCustomers')} size="sm">
          <Input
            ref={inputRef}
            type="search"
            aria-label={t('customers.searchCustomers')}
            placeholder={t('customers.searchPlaceholder')}
            icon={<UserPlus className="size-4" aria-hidden="true" />}
            value={query}
            onChange={e => setQuery(e.target.value)}
            autoFocus
          />
        <div className="mt-2">
          {loading && <p role="status" className="py-4 text-center text-sm text-text-secondary">{t('common.loading')}</p>}
          {!loading && query.length >= 2 && results.length === 0 && (
            <p className="py-4 text-center text-sm text-text-secondary">{t('customers.noCustomers')}</p>
          )}
          {results.map(c => (
            <button
              key={c.id}
              onClick={() => onSelect(c)}
              className="w-full flex items-center gap-3 px-4 py-3 rounded-lg text-left hover:bg-bg-surface-hover transition-colors"
            >
              <div className="size-9 rounded-full bg-bg-inset flex items-center justify-center text-text-secondary text-xs font-bold shrink-0">
                {c.name?.charAt(0)?.toUpperCase() || '?'}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold truncate text-text-primary">{c.name}</p>
                {c.phone && <p className="text-xs text-text-tertiary truncate">{c.phone}</p>}
              </div>
            </button>
          ))}
        </div>
    </Modal>
  );
});

export function CustomerBadge({ customer, onRemove }: { customer: CartCustomer; onRemove: () => void }) {
  return (
    <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-accent-bg border border-accent/15 text-sm">
      <div className="size-7 rounded-full bg-accent-bg flex items-center justify-center shrink-0">
        <span className="text-sm font-bold text-accent-text">{customer.name.charAt(0).toUpperCase()}</span>
      </div>
      <span className="font-semibold text-accent-text truncate flex-1 text-xs">{customer.name}</span>
      <button onClick={onRemove} className="text-accent-text/50 hover:text-danger transition-colors shrink-0" aria-label="Quitar cliente">
        <X className="size-3.5" />
      </button>
    </div>
  );
}
