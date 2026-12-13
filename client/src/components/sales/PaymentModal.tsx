import { Button as AstryxButton } from '@astryxdesign/core/Button';
import React, { useMemo, useState, useEffect, useCallback, useRef, memo } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal } from '../ui/Modal';
import { Check, CreditCard, Banknote, Smartphone, ShoppingBag } from 'lucide-react';
import { cn } from '../../utils/cn';
import { formatMoney } from '../../utils/format';

const BILL_AMOUNTS = [20, 50, 100, 200, 500, 1000];

type PaymentConfirmation = {
  method: string;
  amount: number;
  change: number;
  payments: Array<{ method: string; amount: number }>;
};

const getQuickAmounts = (total: number): number[] => {
  const amounts = new Set<number>();
  for (const bill of BILL_AMOUNTS) {
    const next = Math.ceil(total / bill) * bill;
    if (next >= total) amounts.add(next);
  }
  const roundUp = Math.ceil(total / 100) * 100;
  if (roundUp > total) amounts.add(roundUp);
  const roundUp500 = Math.ceil(total / 500) * 500;
  if (roundUp500 > total) amounts.add(roundUp500);
  return Array.from(amounts).sort((a, b) => a - b).slice(0, 6);
};

const PaymentModal = memo(function PaymentModal({ total, items, onClose, onConfirm, isLoading }: {
  total: number;
  items: unknown[];
  onClose: () => void;
  onConfirm: (data: PaymentConfirmation) => Promise<void>;
  isLoading: boolean;
}) {
  const { t } = useTranslation();
  const [received, setReceived] = useState(total <= 0 ? '' : total.toString());
  const [method, setMethod] = useState('cash');
  const [confirmError, setConfirmError] = useState('');
  const submitLocked = useRef(false);
  const [submitState, setSubmitState] = useState<'idle' | 'locking' | 'saving' | 'done'>('idle');

  const PAYMENT_METHODS = [
    { id: 'cash', label: t('payment.cash'), icon: Banknote, key: 'C' },
    { id: 'card', label: t('payment.card'), icon: CreditCard, key: 'T' },
    { id: 'transfer', label: t('payment.transfer'), icon: Smartphone, key: 'R' },
    { id: 'mixed', label: t('payment.mixed'), icon: ShoppingBag },
  ] as const;

  const receivedNum = parseFloat(received) || 0;
  const cardAmount = Math.max(0, Math.round((total - receivedNum) * 100) / 100);
  const change = Math.max(0, receivedNum - total);
  const isShort = method === 'cash' && receivedNum > 0 && receivedNum < total;
  const isReady = total <= 0 || (
    method === 'cash' ? receivedNum >= total :
      method === 'mixed' ? receivedNum > 0 && receivedNum < total :
        true
  );
  const isExactCash = total > 0 && method === 'cash' && receivedNum === total;
  const quickAmounts = useMemo(() => getQuickAmounts(total), [total]);
  const isCashOrMixed = method === 'cash' || method === 'mixed';

  const handleKeypress = useCallback((val: string) => {
    if (submitLocked.current) return;
    if (val === 'DEL') setReceived(prev => prev.length > 1 ? prev.slice(0, -1) : '');
    else if (val === '.') setReceived(prev => prev.includes('.') ? prev : prev + '.');
    else setReceived(prev => {
      if ((prev.split('.')[1]?.length ?? 0) >= 2) return prev;
      return prev === '' || prev === '0' ? val : prev + val;
    });
  }, []);

  const handleConfirm = useCallback(async () => {
    if (submitLocked.current || !isReady) return;
    submitLocked.current = true;
    setSubmitState('locking');
    setConfirmError('');
    try {
      setSubmitState('saving');
      const checkoutMethod = total <= 0 ? 'cash' : method;
      await onConfirm({
        method: checkoutMethod,
        amount: total <= 0 ? 0 : receivedNum,
        change: total <= 0 ? 0 : method === 'cash' ? change : 0,
        payments: total <= 0
          ? [{ method: 'cash', amount: 0 }]
          : method === 'mixed'
          ? [{ method: 'cash', amount: receivedNum }, { method: 'card', amount: cardAmount }]
          : [{ method, amount: total }],
      });
      setSubmitState('done');
      onClose();
    } catch (e) {
      setConfirmError(e instanceof Error ? e.message : t('payment.paymentError'));
      submitLocked.current = false;
      setSubmitState('idle');
    }
  }, [isReady, method, receivedNum, change, cardAmount, total, onConfirm, onClose, t]);

  const exactAmount = useCallback(() => { setReceived(total.toString()); }, [total]);

  const handleMethodChange = useCallback((m: string) => {
    setMethod(m);
    setReceived(m === 'cash' ? total.toFixed(2) : '');
  }, [total]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || submitLocked.current) return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      const isEditing = Boolean(target?.closest('input, textarea, select, [contenteditable="true"]'));
      const hasNativeAction = Boolean(target?.closest('button, a[href], [role="button"]'));
      if (e.key === 'Enter' && isReady && !isEditing && !hasNativeAction) {
        e.preventDefault();
        void handleConfirm();
      }
      if (isEditing || e.altKey || e.ctrlKey || e.metaKey) return;
      if (/^[0-9.]$/.test(e.key)) handleKeypress(e.key);
      if (e.key === 'Backspace') handleKeypress('DEL');
      const shortcut = e.key.toLowerCase();
      if (shortcut === 'c') handleMethodChange('cash');
      if (shortcut === 't') handleMethodChange('card');
      if (shortcut === 'r') handleMethodChange('transfer');
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isReady, handleConfirm, handleKeypress, handleMethodChange]);

  const getButtonLabel = () => {
    if (submitState === 'saving') return t('payment.processing');
    if (submitState === 'locking') return t('payment.preparing');
    if (total <= 0) return t('payment.confirmCharge');
    if (isExactCash) return t('payment.cashExact');
    return method === 'mixed' ? t('payment.chargeAmount', { amount: formatMoney(total) }) : t('payment.charge');
  };

  const numpadKeys = useMemo(() => [1, 2, 3, 4, 5, 6, 7, 8, 9, '.', 0, 'DEL'], []);

  const footer = (
    <div className="space-y-3">
      {method === 'mixed' && (
        <dl className="pos-payment-split" aria-live="polite">
          <div><dt>{t('sales.total')}</dt><dd>{formatMoney(total)}</dd></div>
          <div><dt>{t('payment.cash')}</dt><dd>{formatMoney(receivedNum)}</dd></div>
          <div><dt>{t('payment.card')}</dt><dd>{formatMoney(cardAmount)}</dd></div>
        </dl>
      )}
      {confirmError && (
        <p className="rounded-lg bg-danger-bg p-3 text-danger-text text-sm" role="alert">{confirmError}</p>
      )}
      <AstryxButton label={getButtonLabel()}
        aria-label={method === 'mixed' ? getButtonLabel() : t('payment.confirmCharge')}
        onClick={handleConfirm} isDisabled={!isReady || submitLocked.current} isLoading={isLoading}
        variant="primary" size="lg" width="100%" className="pos-control pos-primary" />
    </div>
  );

  return (
    <Modal open={true} onClose={onClose} title={t('payment.charge')} size="lg" footer={footer} hideClose={submitLocked.current}>
      <div className="flex flex-col gap-5">
        {total <= 0 && <p className="rounded-lg border border-success/20 bg-success-bg px-3 py-2 text-sm font-medium text-success-text" role="status">{t('payment.rewardCoversTotal')}</p>}
        {method !== 'mixed' && <div className="text-center py-5 rounded-xl bg-bg-inset border border-border-subtle">
          <p className="text-[10px] font-bold text-text-tertiary uppercase tracking-widest mb-2">{t('payment.totalToCharge')}</p>
          <p className="text-[var(--text-display)] font-bold tracking-tight tabular-nums text-text-primary leading-none">
            {formatMoney(total)}
          </p>
          <p className="text-xs text-text-tertiary mt-2 font-medium">
            {items.length} {items.length === 1 ? t('payment.product') : t('payment.products')}
          </p>
        </div>}

        {total > 0 && <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {PAYMENT_METHODS.map(m => {
            const Icon = m.icon;
            return (
              <button
                key={m.id}
                onClick={() => handleMethodChange(m.id)}
                disabled={submitLocked.current}
                className={cn(
                  'rounded-lg border text-sm font-medium transition-all duration-150 flex flex-col items-center justify-center gap-1.5 py-3 press-effect',
                  method === m.id
                    ? 'bg-action-primary text-[var(--bg-surface)] border-action-primary'
                    : 'bg-bg-surface text-text-secondary border-border-subtle hover:border-border-default hover:bg-bg-surface-hover',
                  submitLocked.current && 'opacity-40 cursor-not-allowed',
                )}
                aria-label={`${t('payment.charge')} ${m.label}`}
                aria-pressed={method === m.id}
              >
                <Icon className="size-5" strokeWidth={2} />
                <span className="text-[10px] font-semibold">{m.label}</span>
              </button>
            );
          })}
        </div>}

        {total > 0 && isCashOrMixed && (
          <>
            <div className="rounded-xl bg-bg-surface border border-border-subtle p-5">
              <div className="flex justify-between items-baseline mb-3">
                <span className="text-xs font-semibold text-text-secondary uppercase tracking-wider">{t(method === 'mixed' ? 'payment.cash' : 'payment.received')}</span>
                {receivedNum > 0 && isShort && (
                  <span className="text-xs font-bold text-danger">{t('payment.missing')} {formatMoney(total - receivedNum)}</span>
                )}
              </div>
              <div className={cn(
                'text-5xl font-bold tracking-tight tabular-nums',
                receivedNum <= 0 ? 'text-text-disabled' : 'text-text-primary',
              )}>
                <span className="text-text-tertiary mr-1 text-2xl font-medium">$</span>
                {received || '0'}
              </div>
              {method === 'cash' && receivedNum > 0 && change > 0 && !isShort && (
                <div className="mt-4 pt-4 border-t border-success/20">
                  <div className="rounded-lg bg-success-bg px-3 py-2 inline-flex items-center gap-2">
                    <Check className="size-4 text-success" />
                    <span className="text-sm font-bold tabular-nums text-success-text">
                      {t('payment.change')} {formatMoney(change)}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {method === 'cash' && <div className="flex gap-2 overflow-x-auto pb-1">
              <button
                onClick={exactAmount}
                disabled={submitLocked.current}
                className={cn(
                  'shrink-0 rounded-lg font-bold text-xs transition-all duration-150 flex items-center gap-1.5 px-4 py-2.5 press-effect',
                  isExactCash
                    ? 'bg-success text-white'
                    : 'bg-success-bg text-success-text border border-success/20 hover:bg-success/10',
                  submitLocked.current && 'opacity-50 cursor-not-allowed',
                )}
              >
                <Check className="size-3.5" /> {t('payment.exact')}
              </button>
              {quickAmounts.filter(a => Math.abs(a - total) > 0.01).map(amt => (
                <button
                  key={amt}
                  onClick={() => setReceived(amt.toString())}
                  disabled={submitLocked.current}
                  className={cn(
                    'shrink-0 rounded-lg text-xs font-semibold transition-all duration-100 px-4 py-2.5',
                    receivedNum === amt
                      ? 'bg-accent-bg text-accent-text border-2 border-accent/30'
                      : 'bg-bg-inset text-text-secondary border border-border-subtle hover:bg-bg-surface-hover',
                    submitLocked.current && 'opacity-50 cursor-not-allowed',
                  )}
                >
                  {formatMoney(amt)}
                </button>
              ))}
            </div>}

            <div className="grid grid-cols-3 gap-2 pb-1">
              {numpadKeys.map(k => (
                <button
                  key={k}
                  onClick={() => handleKeypress(k === 'DEL' ? 'DEL' : String(k))}
                  disabled={submitLocked.current}
                  className={cn(
                    'rounded-lg border text-lg font-semibold transition-all duration-100 flex items-center justify-center press-effect',
                    'min-h-[48px]',
                    k === 'DEL'
                      ? 'bg-danger-bg text-danger border-danger/20 hover:bg-danger/10'
                      : 'bg-bg-surface text-text-primary border-border-subtle hover:bg-bg-surface-hover active:bg-bg-surface-active',
                    submitLocked.current && 'opacity-40 cursor-not-allowed',
                  )}
                  aria-label={k === 'DEL' ? t('payment.clear') : String(k)}
                >
                  {k === 'DEL' ? '\u232B' : k}
                </button>
              ))}
            </div>
          </>
        )}

        {!isCashOrMixed && (
          <div className="flex flex-col items-center justify-center text-center py-12 rounded-xl bg-bg-surface border border-dashed border-border-default">
            <div className="size-16 rounded-xl bg-success-bg flex items-center justify-center mb-4">
              <Check className="size-8 text-success" />
            </div>
            <h3 className="text-sm font-semibold text-text-primary">
              {method === 'card' ? t('payment.cardPayment') : t('payment.transferPayment')}
            </h3>
            <p className="text-xs text-text-secondary font-medium mt-2">
              {method === 'card' ? t('payment.cardInstruction') : t('payment.transferInstruction')}
            </p>
            <p className="font-bold text-4xl mt-4 text-text-primary tabular-nums tracking-tight">
              {formatMoney(total)}
            </p>
          </div>
        )}

      </div>
    </Modal>
  );
});

export { PaymentModal };
