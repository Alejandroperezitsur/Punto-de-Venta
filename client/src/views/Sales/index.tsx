import { Button as AstryxButton } from '@astryxdesign/core/Button';
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { ProductSearch } from '../../components/sales/ProductSearch';
import { Cart } from '../../components/sales/Cart';
import { PaymentModal } from '../../components/sales/PaymentModal';
import { ReceiptDialog } from '../../components/sales/ReceiptDialog';
import { QuickProducts } from '../../components/sales/QuickProducts';
import { CustomerSearchModal, useCustomerSelector, CustomerBadge } from '../../components/sales/CustomerSelector';
import { useCartStore } from '../../store/cartStore';
import { calculateSaleTotals } from '../../lib/saleTotals';
import { receiptKey, type Receipt, type ReceiptBusinessProfile } from '../../lib/receipt';
import { useUserStore } from '../../store/userStore';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/Toast';
import { CommandCenter, ShortcutsOverlay, useKeyboardShortcuts } from '../../components/common/CommandPalette';
import { useScanSound } from '../../hooks/useScanSound';
import type { CartItem } from '../../store/cartStore';
import { useScannerFocusEngine } from '../../hooks/useScannerFocusEngine';
import { api } from '../../lib/api';
import { isStaticEnv } from '../../utils/env';
import { enqueueSale, getSyncStatus, initSyncManager } from '../../lib/syncManager';
import {
  Plus, Zap, Percent, XCircle, Check, ChevronUp,
  ReceiptText, Volume2, VolumeX, Lock, Wallet, UserPlus, X, Pause, Clock, Trash2,
} from 'lucide-react';
import { cn } from '../../utils/cn';
import { formatMoney } from '../../utils/format';
import { useNavigate } from 'react-router-dom';
import { useStoreProfile } from '../../lib/storeProfile';

type LoyaltyProgram = { enabled: boolean; threshold: number; rewardType: 'fixed' | 'percent'; rewardValue: number };
type QuickProductSelection = Pick<CartItem, 'id' | 'name' | 'price' | 'stock' | 'sku' | 'barcode'>;
type PaymentConfirmation = { method: string; amount: number; change?: number; payments?: Array<{ method: string; amount: number }> };

function loyaltyDiscountFor(total: number, program: LoyaltyProgram, maximum = total) {
  if (!program.enabled || total <= 0 || !Number.isFinite(program.rewardValue) || program.rewardValue <= 0) return 0;
  const value = program.rewardType === 'fixed' ? program.rewardValue : total * program.rewardValue / 100;
  return Math.round(Math.min(total, Math.max(0, maximum), value) * 100) / 100;
}

const SalesView = React.memo(function SalesView() {
  const { t, i18n } = useTranslation();
  const { profile } = useStoreProfile();
  const navigate = useNavigate();
  const user = useUserStore(s => s.user);
  const canViewReceipt = useUserStore(s => s.hasPermission('sales:view'));
  const scope = user && user.storeId != null ? (isStaticEnv ? 'demo' : 'connected') + '.' + user.storeId + '.' + user.id : null;
  const [cashContext, setCashContext] = useState<{ scope: string; id: string } | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [completedReceipt, setCompletedReceipt] = useState<Receipt | null>(null);
  const [latestReceipt, setLatestReceipt] = useState<{ key: string; receipt: Receipt } | null>(null);
  const currentReceiptKey = scope ? receiptKey(scope, 'latest') : null;
  const lastReceipt = currentReceiptKey && latestReceipt?.key === currentReceiptKey ? latestReceipt.receipt : null;
  const items = useCartStore(s => s.items);
  const { enabled: soundEnabled, toggle: toggleSound, play } = useScanSound();
  const [ticketExpanded, setTicketExpanded] = useState(false);
  const ticketHeadingRef = useRef<HTMLHeadingElement>(null);
  const addItem = useCallback((product: CartItem) => {
    const before = useCartStore.getState().items;
    useCartStore.getState().addItem(product);
    const added = useCartStore.getState().items !== before;
    play(added ? 'added' : 'rejected');
    return added;
  }, [play]);
  const clearCart = useCartStore(s => s.clearCart);
  const updateQuantity = useCartStore(s => s.updateQuantity);
  const validateStock = useCartStore(s => s.validateStock);
  const generateCheckoutId = useCartStore(s => s.generateCheckoutId);
  const hydrate = useCartStore(s => s.hydrate);
  const setDiscount = useCartStore(s => s.setDiscount);
  const discount = useCartStore(s => s.discount);
  const heldTickets = useCartStore(s => s.heldTickets);
  const holdCurrentTicket = useCartStore(s => s.holdCurrentTicket);
  const recallTicket = useCartStore(s => s.recallTicket);
  const removeHeldTicket = useCartStore(s => s.removeHeldTicket);

  const [isPayModalOpen, setPayModalOpen] = useState(false);
  const [isProcessing, setProcessing] = useState(false);
  const [isManualModalOpen, setManualModalOpen] = useState(false);
  const [isCmdPaletteOpen, setCmdPaletteOpen] = useState(false);
  const [isShortcutsOpen, setShortcutsOpen] = useState(false);
  const [isDiscountOpen, setDiscountOpen] = useState(false);
  const [discountValue, setDiscountValue] = useState('');
  const [manualForm, setManualForm] = useState({ name: '', price: '' });
  const [payError, setPayError] = useState('');
  const [loyaltyProgram, setLoyaltyProgram] = useState<{ enabled: boolean; threshold: number; rewardType: 'fixed' | 'percent'; rewardValue: number }>({ enabled: false, threshold: 10, rewardType: 'percent', rewardValue: 0 });
  const [redeemLoyalty, setRedeemLoyalty] = useState(false);
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [cashOpen, setCashOpen] = useState<boolean | null>(null);
  const [productQuery, setProductQuery] = useState('');
  const [showHeldTickets, setShowHeldTickets] = useState(false);

  const { selectedCustomer, isModalOpen: isCustomerModalOpen, setModalOpen: setCustomerModalOpen, selectCustomer, clearCustomer } = useCustomerSelector();

  const toast = useToast();
  const { forceFocusToScanner, restoreAfterModal, restoreAfterSaleComplete } = useScannerFocusEngine();
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const focusSearch = useCallback(() => {
    const input = document.querySelector('[data-scan-input]');
    if (input instanceof HTMLElement) input.focus();
  }, []);

  const handleQuickProductSelect = useCallback((product: QuickProductSelection) => {
    if (!addItem({ ...product, quantity: 1 })) { toast(t('sales.insufficientStock'), 'warning'); return; }
    setProductQuery('');
    if (window.matchMedia('(pointer: coarse)').matches) {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    } else {
      focusSearch();
    }
  }, [addItem, focusSearch, toast, t]);

  const handleShortcutAction = useCallback((action: string) => {
    switch (action) {
      case 'checkout': if (itemsRef.current.length > 0) setPayModalOpen(true); break;
      case 'focus-search': focusSearch(); break;
      case 'manual-product': setManualModalOpen(true); break;
      case 'clear-cart': if (itemsRef.current.length > 0) { clearCart(); toast(t('sales.cartCleared'), 'info'); focusSearch(); } break;
      case 'discount': setDiscountOpen(true); break;
      case 'customer': setCustomerModalOpen(true); break;
      case 'hold-ticket': holdCurrentTicket(); toast(t('sales.ticketHeld'), 'info'); break;
      case 'command-palette': setCmdPaletteOpen(true); break;
      case 'show-shortcuts': setShortcutsOpen(true); break;
      case 'escape': setCmdPaletteOpen(false); setShortcutsOpen(false); setDiscountOpen(false); setCustomerModalOpen(false); break;
    }
  }, [clearCart, focusSearch, toast, t]);

  useKeyboardShortcuts(handleShortcutAction);

  useEffect(() => {
    const handleManual = () => setManualModalOpen(true);
    const handleCheckout = () => { if (itemsRef.current.length > 0) setPayModalOpen(true); };
    const handleClearCart = () => { if (itemsRef.current.length > 0) { clearCart(); toast(t('sales.cartCleared'), 'info'); focusSearch(); } };
    const handleShortcuts = () => setShortcutsOpen(true);
    const handleCommands = () => setCmdPaletteOpen(true);
    const handleLogout = () => { useUserStore.getState().logout(); navigate('/login'); };
    const handleDiscount = () => setDiscountOpen(true);

    document.addEventListener('trigger-manual-product', handleManual);
    document.addEventListener('trigger-checkout', handleCheckout);
    document.addEventListener('trigger-clear-cart', handleClearCart);
    document.addEventListener('show-shortcuts', handleShortcuts);
    document.addEventListener('trigger-command-palette', handleCommands);
    document.addEventListener('trigger-logout', handleLogout);
    document.addEventListener('trigger-discount', handleDiscount);
    return () => {
      document.removeEventListener('trigger-manual-product', handleManual);
      document.removeEventListener('trigger-checkout', handleCheckout);
      document.removeEventListener('trigger-clear-cart', handleClearCart);
      document.removeEventListener('show-shortcuts', handleShortcuts);
      document.removeEventListener('trigger-command-palette', handleCommands);
      document.removeEventListener('trigger-logout', handleLogout);
      document.removeEventListener('trigger-discount', handleDiscount);
    };
  }, [clearCart, focusSearch, toast, navigate, t]);

  useEffect(() => {
    hydrate();
    initSyncManager();
    if (!window.matchMedia('(pointer: coarse)').matches) focusSearch();
  }, []);

  useEffect(() => {
    if (!scope) return;
    let active = true;
    const scopeKey = 'pos.cashScope.' + scope;
    const checkCash = async () => {
      let id: string | null = null;
      try {
        const result = await api('/cash/status', { offlineFallback: false });
        id = result.session?.id != null && result.session.status !== 'closed' ? String(result.session.id) : null;
        if (!active) return;
        try {
          if (id) localStorage.setItem(scopeKey, id);
          else localStorage.removeItem(scopeKey);
        } catch { /* Cash remains available in this view. */ }
      } catch {
        if (!navigator.onLine) {
          try { id = localStorage.getItem(scopeKey); } catch { /* Local storage is unavailable. */ }
        }
      }
      if (!active) return;
      setCashContext(id ? { scope, id } : null);
      setCashOpen(!!id);
    };
    void checkCash();
    window.addEventListener('cash-status', checkCash);
    window.addEventListener('online', checkCash);
    return () => {
      active = false;
      window.removeEventListener('cash-status', checkCash);
      window.removeEventListener('online', checkCash);
    };
  }, [scope]);

  useEffect(() => {
    if (!currentReceiptKey) return;
    try {
      const stored = localStorage.getItem(currentReceiptKey);
      if (stored) {
        setLatestReceipt({ key: currentReceiptKey, receipt: JSON.parse(stored) });
        return;
      }
      if (scope && cashContext?.scope === scope) {
        const legacyKey = receiptKey(scope, cashContext.id);
        const legacy = localStorage.getItem(legacyKey);
        if (legacy) {
          localStorage.setItem(currentReceiptKey, legacy);
          setLatestReceipt({ key: currentReceiptKey, receipt: JSON.parse(legacy) });
        }
      }
    } catch { /* This device may block local storage. */ }
  }, [currentReceiptKey, scope, cashContext]);

  useEffect(() => {
    let active = true;
    const refresh = () => { void api('/loyalty/program').then((result) => {
      if (!active || !result || typeof result !== 'object') return;
      setLoyaltyProgram({
        enabled: result.enabled === true,
        threshold: [5, 10, 15].includes(Number(result.threshold)) ? Number(result.threshold) : 10,
        rewardType: result.rewardType === 'fixed' ? 'fixed' : 'percent',
        rewardValue: Number(result.rewardValue) || 0,
      });
    }).catch(() => { if (active) setLoyaltyProgram((current) => ({ ...current, enabled: false })); }); };
    refresh();
    window.addEventListener('store-profile-updated', refresh);
    return () => { active = false; window.removeEventListener('store-profile-updated', refresh); };
  }, []);

  useEffect(() => {
    const online = () => setIsOnline(true);
    const offline = () => setIsOnline(false);
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    return () => { window.removeEventListener('online', online); window.removeEventListener('offline', offline); };
  }, []);

  useEffect(() => { if (!selectedCustomer) setRedeemLoyalty(false); }, [selectedCustomer]);

  const handleApplyDiscount = useCallback(() => {
    const val = parseFloat(discountValue);
    if (isNaN(val) || val < 0) return;
    const currentItems = itemsRef.current;
    const subtotal = currentItems.reduce((acc, item) => acc + (Number(item.price) || 0) * (Number(item.quantity) || 0), 0);
    if (val > subtotal) { toast(t('sales.discountExceedsSubtotal', { amount: formatMoney(subtotal) }), 'warning'); return; }
    setDiscount(val);
    setDiscountOpen(false);
    setDiscountValue('');
    if (val > 0) toast(t('sales.discountApplied', { amount: formatMoney(val) }), 'info');
    restoreAfterModal();
  }, [discountValue, setDiscount, toast, restoreAfterModal, t]);

  const paymentLabel = (method: string) => t('payment.' + method, { defaultValue: method });

  function printReceipt(receipt: Receipt) {
    const frame = document.createElement('iframe');
    frame.title = t('sales.lastReceipt');
    frame.style.cssText = 'position:fixed;width:1px;height:1px;left:-10000px;top:0;border:0';
    document.body.appendChild(frame);
    const target = frame.contentWindow;
    if (!target) { frame.remove(); return; }
    try {
      const business = receipt.businessProfile ?? profile;
      const width = business.width === 58 ? 58 : 80;
      const content = target.document.createElement('pre');
      content.style.cssText = `white-space:pre-wrap;overflow-wrap:anywhere;font:12px monospace;width:${width - 6}mm;max-width:${width - 6}mm;margin:0 auto`;
      const style = target.document.createElement('style');
      style.textContent = `@page{size:${width}mm auto;margin:3mm}body{margin:0;color:#000;background:#fff;font-family:monospace}`;
      target.document.head.appendChild(style);
      if (typeof business.logo === 'string' && /^data:image\/(png|jpeg|webp);base64,/i.test(business.logo)) {
        const logo = target.document.createElement('img');
        logo.src = business.logo;
        logo.alt = '';
        logo.style.cssText = 'max-width:48mm;max-height:22mm;display:block;margin:0 auto 3mm;object-fit:contain';
        target.document.body.appendChild(logo);
      }
      const receiptDate = new Date(receipt.date);
      const formattedDate = Number.isFinite(receiptDate.getTime()) ? receiptDate.toLocaleString(i18n.resolvedLanguage || 'es') : t('sales.dateUnavailable');
      content.textContent = [
        business.businessName || t('businessSettings.defaultName'),
        business.subtitle || '', business.address || '', business.phone || '', business.email || '', business.rfc ? `${t('businessSettings.rfc')}: ${business.rfc}` : '',
        receipt.customerName ? `${t('customers.customer')}: ${receipt.customerName}` : '',
        '', `${t('sales.printFolio')} #${receipt.id}`, formattedDate, '',
        ...receipt.items.map(item => `${item.quantity} × ${item.name} · ${formatMoney(item.price)} = ${formatMoney(item.price * item.quantity)}`),
        '', t('sales.printSubtotal') + ' ' + formatMoney(receipt.totals.subtotal),
        t(receipt.totals.taxIncluded ? 'sales.includedTax' : 'sales.printTax') + ' ' + formatMoney(receipt.totals.tax),
        t('sales.printDiscount') + ' ' + formatMoney(Math.max(0, receipt.totals.discount - (receipt.loyaltyDiscount || 0))),
        ...(receipt.loyaltyDiscount ? [t('sales.loyaltyDiscount') + ' ' + formatMoney(receipt.loyaltyDiscount)] : []),
        t('sales.printTotal') + ' ' + formatMoney(receipt.totals.total),
        '', ...receipt.payments.map(payment => paymentLabel(payment.method) + ' ' + formatMoney(payment.amount)),
        t('sales.printChange') + ' ' + formatMoney(receipt.change), '', business.footer || '',
      ].join('\n');
      target.document.body.appendChild(content);
      target.addEventListener('afterprint', () => frame.remove(), { once: true });
      target.print();
    } catch {
      toast(t('sales.printFailed'), 'error');
    } finally {
      window.setTimeout(() => frame.remove(), 60_000);
    }
  }

  const handleCheckout = useCallback(async (paymentData: PaymentConfirmation) => {
    setProcessing(true);
    setPayError('');
    const currentItems = itemsRef.current;
    const validation = validateStock();
    if (!validation.valid) { play('rejected'); setPayError(validation.message || t('sales.insufficientStock')); setProcessing(false); throw new Error(validation.message || 'Stock invalid'); }
    try {
      if (redeemLoyalty && !isStaticEnv && !isOnline) throw new Error(t('customers.rewardOffline'));
      const subtotal = currentItems.reduce((acc, item) => acc + (Number(item.price) || 0) * (Number(item.quantity) || 0), 0);
      const manualDiscount = useCartStore.getState().discount;
      const beforeReward = calculateSaleTotals(subtotal, manualDiscount, isStaticEnv);
      const maxLoyaltyDiscount = Math.max(0, beforeReward.subtotal - beforeReward.discount);
      const loyaltyDiscount = redeemLoyalty ? loyaltyDiscountFor(beforeReward.total, loyaltyProgram, maxLoyaltyDiscount) : 0;
      const computedTotals = calculateSaleTotals(subtotal, manualDiscount + loyaltyDiscount, isStaticEnv);
      const payments = paymentData.payments || [{ method: paymentData.method, amount: computedTotals.total }];
      const customerId = selectedCustomer ? (isStaticEnv ? selectedCustomer.id : Number(selectedCustomer.id)) : null;
      const payload = { items: currentItems.map(i => ({ product_id: i.id, quantity: i.quantity, unit_price: i.price })), discount: manualDiscount, redeem_loyalty: redeemLoyalty, payment_method: paymentData.method, payments, customer_id: customerId };
      const idempotencyKey = generateCheckoutId();
      const receipt: Receipt = {
        id: idempotencyKey,
        date: new Date().toISOString(),
        customerName: selectedCustomer?.name,
        items: currentItems.map(({ name, price, quantity }) => ({ name, price, quantity })),
        totals: computedTotals,
        payments,
        change: paymentData.change || 0,
        loyaltyDiscount,
        businessProfile: profile,
      };
      let offlineMode = false;
      try {
        if (!isStaticEnv && !navigator.onLine) throw new Error('offline');
        const res = await api('/sales', {
          method: 'POST',
          body: JSON.stringify(payload),
          headers: { 'X-Idempotency-Key': idempotencyKey },
          offlineFallback: false,
        });
        receipt.id = String(res.id ?? idempotencyKey);
        receipt.date = res.created_at ?? receipt.date;
        const recorded = res.totals ?? res;
        for (const field of ['total', 'subtotal', 'tax', 'discount'] as const) {
          if (recorded[field] != null) receipt.totals[field] = Number(recorded[field]);
        }
        if (res.payments?.length) {
          receipt.payments = res.payments.map(({ method, amount }: Receipt['payments'][number]) => ({ method, amount: Number(amount) }));
        }
        if (res.loyalty_discount != null) receipt.loyaltyDiscount = Number(res.loyalty_discount);
        if (res.business_profile && typeof res.business_profile === 'object') receipt.businessProfile = res.business_profile as ReceiptBusinessProfile;
      } catch (e) {
        const connectionFailed = !navigator.onLine || e instanceof TypeError || (e instanceof Error && e.name === 'AbortError');
        if (isStaticEnv || !connectionFailed) throw e;
        if (redeemLoyalty) throw new Error(t('customers.rewardOffline'));

        await enqueueSale({
          items: currentItems.map((item) => ({ id: item.id, name: item.name, price: item.price, quantity: item.quantity })),
          total: computedTotals.total,
          tax: computedTotals.tax,
          discount: payload.discount,
          payment_method: payload.payment_method,
          payments: payload.payments,
          customer_id: selectedCustomer ? Number(selectedCustomer.id) : null,
          created_at: new Date(),
          idempotency_key: idempotencyKey,
        });
        offlineMode = true;
      }
      play('charged');
      setTicketExpanded(false);
      if (currentReceiptKey) {
        setLatestReceipt({ key: currentReceiptKey, receipt });
        try { localStorage.setItem(currentReceiptKey, JSON.stringify(receipt)); } catch { /* This receipt remains available here. */ }
      }
      setCompletedReceipt(receipt);
      clearCart();
      setRedeemLoyalty(false);
      if (offlineMode) toast(t('sales.saleSavedOffline'), 'info');
    } catch (e) {
      play('rejected');
      const msg = t('sales.saleError') + ' ' + (e instanceof Error ? e.message : '');
      setPayError(msg);
      toast(msg, 'error');
      throw e;
    } finally { setProcessing(false); }
  }, [play, validateStock, generateCheckoutId, currentReceiptKey, clearCart, toast, selectedCustomer, profile, i18n.resolvedLanguage, loyaltyProgram, redeemLoyalty, isOnline, t]);

  const handleAddManual = useCallback((e: React.FormEvent) => {
    e.preventDefault();
    if (!manualForm.name || !manualForm.price) return;
    addItem({ id: crypto.randomUUID?.() || 'manual-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8), name: manualForm.name || t('sales.product'), price: parseFloat(manualForm.price || '0'), quantity: 1, stock: 999999, isManual: true });
    setManualForm({ name: '', price: '' });
    setManualModalOpen(false);
    toast(`"${manualForm.name}" ${t('sales.productAdded')}`, 'success');
    restoreAfterModal();
  }, [manualForm, addItem, toast, restoreAfterModal, t]);

  const openPayModal = useCallback(() => {
    const validation = validateStock();
    if (!validation.valid) { play('rejected'); setPayError(validation.message ?? t('sales.insufficientStock')); toast(validation.message ?? t('sales.insufficientStock'), 'warning'); return; }
    setPayError('');
    setPayModalOpen(true);
  }, [play, validateStock, toast, t]);

  const totals = useMemo(() => {
    const subtotal = items.reduce((acc, item) => acc + (Number(item.price) || 0) * (Number(item.quantity) || 0), 0);
    const base = calculateSaleTotals(subtotal, discount, isStaticEnv);
    const maximum = isStaticEnv ? Math.max(0, base.subtotal - base.discount) : base.total;
    const loyaltyDiscount = redeemLoyalty ? loyaltyDiscountFor(base.total, loyaltyProgram, maximum) : 0;
    return calculateSaleTotals(subtotal, discount + loyaltyDiscount, isStaticEnv);
  }, [items, discount, redeemLoyalty, loyaltyProgram]);

  const hasLoyaltyReward = loyaltyProgram.enabled && Boolean(selectedCustomer) && Number(selectedCustomer?.loyaltyStamps || 0) >= loyaltyProgram.threshold;
  const currentSubtotal = items.reduce((sum, item) => sum + (Number(item.price) || 0) * (Number(item.quantity) || 0), 0);
  const beforeRewardTotals = calculateSaleTotals(currentSubtotal, discount, isStaticEnv);
  const loyaltyDiscount = redeemLoyalty ? loyaltyDiscountFor(beforeRewardTotals.total, loyaltyProgram, Math.max(0, beforeRewardTotals.subtotal - beforeRewardTotals.discount)) : 0;

  const [pendingSync, setPendingSync] = useState(0);

  useEffect(() => {
    if (isStaticEnv) return;
    let active = true;
    const refresh = () => {
      void getSyncStatus().then(({ pendingCount }) => {
        if (active) setPendingSync(pendingCount);
      }).catch(() => {});
    };
    refresh();
    const timer = window.setInterval(refresh, 3000);
    window.addEventListener('sync-end', refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('sync-end', refresh);
    };
  }, []);

  const hasItems = items.length > 0;
  const receiptToShow = completedReceipt || (receiptOpen ? lastReceipt : null);

  const closeReceipt = () => {
    if (completedReceipt) {
      setCompletedReceipt(null);
      restoreAfterSaleComplete();
    } else {
      setReceiptOpen(false);
      restoreAfterModal();
    }
  };

  const startNextSale = () => {
    setCompletedReceipt(null);
    setReceiptOpen(false);
    restoreAfterSaleComplete();
  };

  useEffect(() => {
    if (ticketExpanded) ticketHeadingRef.current?.focus({ preventScroll: true });
  }, [ticketExpanded]);

  return (
    <div className="pos-register" data-ticket-expanded={ticketExpanded}>
      <div className="pos-catalog flex min-w-0 flex-col gap-3 sm:gap-4">
        <div className="pos-register-status">
          <div className="grid min-w-0 gap-0.5">
            <span className="text-sm font-semibold text-text-primary">{t(cashOpen === null ? 'sales.checkingRegister' : cashOpen ? 'sales.registerOpen' : 'sales.cashClosed')}</span>
            <span>{isStaticEnv ? t('sales.demoStorage') : t('sales.pendingSync', { count: pendingSync })}</span>
          </div>
          {canViewReceipt && lastReceipt && <button type="button" className="pos-receipt-link" onClick={() => setReceiptOpen(true)}><ReceiptText size={17} />{t('sales.lastReceipt')}</button>}
          <button className="pos-sound" aria-pressed={soundEnabled} onClick={toggleSound}>{soundEnabled ? <Volume2 size={17} /> : <VolumeX size={17} />}{t('sales.sound')}</button>
        </div>
        <div className="flex shrink-0 gap-2">
          <div className="min-w-0 flex-1"><ProductSearch query={productQuery} onQueryChange={setProductQuery} onAdd={addItem} onReject={() => play('rejected')} /></div>
          <button
            onClick={() => setManualModalOpen(true)}
            className="flex h-12 min-w-12 shrink-0 items-center justify-center gap-2 rounded-lg border border-border-default bg-bg-surface px-3 text-sm font-medium text-text-secondary transition-colors hover:bg-bg-surface-hover hover:text-text-primary"
            aria-label={t('shortcuts.manual')}
            title={t('sales.manualProductHint')}
          >
            <Zap className="size-4" />
            <span className="hidden lg:inline">{t('shortcuts.manual')}</span>
          </button>
        </div>

        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pb-1">
          <QuickProducts query={productQuery} onSelect={handleQuickProductSelect}
            onClear={() => { setProductQuery(''); focusSearch(); }} />
        </div>
      </div>

      <div id="register-ticket" className="pos-ticket flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border-default bg-bg-surface">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-2 border-b border-border-subtle px-3 py-2.5 sm:px-4">
          <h2 className="flex min-h-8 items-center gap-2.5 text-sm font-semibold" id="cart-heading" tabIndex={-1} ref={ticketHeadingRef}>
            <span>{t('sales.cart')}</span>
            <span className="bg-bg-inset text-text-secondary text-xs font-bold px-2 py-0.5 rounded-full min-w-[24px] text-center tabular-nums" aria-live="polite">
              {items.length}
            </span>
          </h2>

          <div className="pos-ticket-tools flex items-center">
            {heldTickets.length > 0 && (
              <button onClick={() => setShowHeldTickets(!showHeldTickets)} className="size-8 rounded-md text-text-secondary hover:text-text-primary hover:bg-bg-surface-hover transition-colors flex items-center justify-center" aria-label={`${t('sales.holdTickets')} (${heldTickets.length})`}>
                <Clock className="size-4" />
              </button>
            )}
            <button onClick={() => { if (hasItems) { holdCurrentTicket(); toast(t('sales.ticketPaused'), 'info'); } }} disabled={!hasItems} className="size-8 rounded-md text-text-secondary hover:text-text-primary hover:bg-bg-surface-hover transition-colors disabled:opacity-30 flex items-center justify-center" aria-label={t('sales.holdTicket')}>
              <Pause className="size-4" />
            </button>
            <button onClick={() => setDiscountOpen(true)} disabled={!hasItems} className="size-8 rounded-md text-text-secondary hover:text-text-primary hover:bg-bg-surface-hover transition-colors disabled:opacity-30 flex items-center justify-center" aria-label={t('sales.discount')}>
              <Percent className="size-4" />
            </button>
            <button onClick={() => setCustomerModalOpen(true)} className="size-8 rounded-md text-text-secondary hover:text-text-primary hover:bg-bg-surface-hover transition-colors flex items-center justify-center" aria-label={t('sales.addCustomerShort')}>
              <UserPlus className="size-4" />
            </button>
            <div className="w-px h-4 bg-border-subtle mx-0.5" />
            <button onClick={() => { if (hasItems) { clearCart(); toast(t('sales.cartCleared'), 'info'); focusSearch(); } }} disabled={!hasItems} className="size-8 rounded-md text-text-tertiary hover:text-danger hover:bg-danger-bg transition-colors disabled:opacity-30 flex items-center justify-center" aria-label={t('sales.clearCart')}>
              <Trash2 className="size-4" />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2" role="region" aria-labelledby="cart-heading">
          {showHeldTickets && heldTickets.length > 0 && (
            <div className="mb-2 border border-border-subtle rounded-lg bg-bg-surface overflow-hidden">
              <div className="px-3 py-2 border-b border-border-subtle flex items-center justify-between">
                <span className="text-xs font-bold text-text-secondary uppercase tracking-wider">{t('sales.onHold')}</span>
                <button onClick={() => setShowHeldTickets(false)} className="text-text-tertiary hover:text-text-primary" aria-label={t('common.close')}><X className="size-3" /></button>
              </div>
              {heldTickets.map(ticket => (
                <div key={ticket.id} className="px-3 py-2.5 flex items-center justify-between border-b border-border-subtle last:border-0">
                  <button onClick={() => { recallTicket(ticket.id); setShowHeldTickets(false); toast(`${t('sales.ticketRestored')} ${ticket.label}`, 'success'); }} className="flex-1 text-left min-w-0">
                    <p className="text-xs font-semibold text-text-primary truncate">{ticket.label}</p>
                    <p className="text-[10px] text-text-tertiary">{ticket.items.length} items · {new Date(ticket.heldAt).toLocaleTimeString()}</p>
                  </button>
                  <button onClick={() => { removeHeldTicket(ticket.id); toast(t('sales.ticketDiscarded'), 'info'); }} className="text-danger/50 hover:text-danger ml-2 shrink-0" aria-label={t('sales.discardTicket')}>
                    <XCircle className="size-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
          <Cart />
        </div>

        {discount > 0 && (
          <div className="px-4 py-2 bg-accent-bg border-t border-accent/15 flex items-center justify-between text-sm">
            <span className="font-semibold text-accent-text flex items-center gap-1.5"><Percent className="size-3" />{t('sales.discount')}</span>
            <span className="font-bold text-accent-text tabular-nums">-{formatMoney(discount)}</span>
          </div>
        )}

        {payError && (
          <div className="px-3 py-2 bg-danger-bg border-t border-danger/20 flex items-center gap-1.5" role="alert">
            <span className="text-sm font-medium text-danger-text">{payError}</span>
          </div>
        )}

        <div className="pos-ticket-footer shrink-0 space-y-3 border-t border-border-subtle bg-bg-surface-raised p-4 sm:p-5">
          <div className="flex items-center gap-2">
            {selectedCustomer ? (
              <CustomerBadge customer={selectedCustomer} onRemove={clearCustomer} />
            ) : (
              <button onClick={() => setCustomerModalOpen(true)} className="flex min-h-11 flex-1 items-center gap-2 rounded-lg border border-border-default bg-bg-surface px-3 py-2 text-sm text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary">
                <UserPlus className="size-4" />
                <span>{t('sales.addCustomer')}</span>
              </button>
            )}
          </div>

          {selectedCustomer && loyaltyProgram.enabled && <section className="rounded-xl border border-border-subtle bg-bg-surface p-3" aria-label={t('customers.loyaltyCard')}>
            <div className="mb-2 flex items-center justify-between gap-3">
              <strong className="text-xs font-semibold text-text-primary">{t('customers.loyaltyCard')}</strong>
              {Number(selectedCustomer.rewardsAvailable || 0) > 0 && <span className="rounded-full bg-success-bg px-2 py-1 text-[11px] font-semibold text-success-text">{t('customers.rewardAvailable')}</span>}
            </div>
            <div className="mb-2 h-2 overflow-hidden rounded-full bg-bg-inset" role="progressbar" aria-valuemin={0} aria-valuemax={loyaltyProgram.threshold} aria-valuenow={Math.min(Number(selectedCustomer.loyaltyStamps || 0), loyaltyProgram.threshold)}>
              <div className="h-full rounded-full bg-accent transition-[width] duration-200 motion-reduce:transition-none" style={{ width: `${Math.min(100, Number(selectedCustomer.loyaltyStamps || 0) / loyaltyProgram.threshold * 100)}%` }} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary">
              <span>{t('customers.loyaltyProgress', { stamps: Number(selectedCustomer.loyaltyStamps || 0) % loyaltyProgram.threshold, threshold: loyaltyProgram.threshold })}</span>
              {hasLoyaltyReward && <button type="button" className="min-h-11 rounded-lg px-3 font-semibold text-accent-text hover:bg-accent-bg disabled:cursor-not-allowed disabled:opacity-50" aria-pressed={redeemLoyalty} disabled={!isStaticEnv && !isOnline} onClick={() => setRedeemLoyalty((value) => !value)}>
                {redeemLoyalty ? `${t('customers.rewardRedeemed')} · -${formatMoney(loyaltyDiscount)}` : t('customers.redeemReward')}
              </button>}
            </div>
            {!isStaticEnv && !isOnline && hasLoyaltyReward && <p className="mt-1 text-xs text-text-tertiary">{t('customers.rewardOffline')}</p>}
          </section>}

          <div className="space-y-2">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="text-text-secondary font-medium">{t('sales.subtotal')}</span>
                <span className="font-semibold text-text-primary tabular-nums">{formatMoney(totals.subtotal)}</span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-text-secondary font-medium">{t('sales.vat')}</span>
                <span className="font-semibold text-text-primary tabular-nums">{formatMoney(totals.tax)}</span>
              </div>
              {totals.discount > 0 && (
                <div className="flex items-center justify-between text-sm">
                  <span className="text-accent-text font-medium">{t('sales.discount')}</span>
                  <span className="font-semibold text-accent-text tabular-nums">-{formatMoney(totals.discount)}</span>
                </div>
              )}
            </div>
            <div className="flex items-baseline justify-between gap-2 border-t border-border-default pt-3">
              <span className="text-sm font-semibold text-text-primary">{t('sales.total')}</span>
              <span className="text-2xl font-bold leading-none tracking-tight tabular-nums text-text-primary">
                {formatMoney(totals.total)}
              </span>
            </div>
          </div>

          <AstryxButton
            label={isProcessing ? t('sales.processing') : t('sales.checkout') + ' ' + formatMoney(totals.total)}
            aria-label={hasItems ? t('sales.charge') : t('sales.addProductsFirst')}
            isDisabled={!hasItems || isProcessing}
            isLoading={isProcessing}
            onClick={openPayModal}
            icon={<Wallet size={19} />}
            variant="primary"
            size="lg"
            width="100%"
            className="pos-control pos-primary pos-charge"
          />
        </div>
      </div>

      <div className="pos-mobile-summary">
        <button type="button" className="flex items-center gap-2 rounded-md px-2" aria-expanded={ticketExpanded} aria-controls="register-ticket" onClick={() => setTicketExpanded(!ticketExpanded)}>
          <ChevronUp className={cn('size-4 shrink-0 transition-transform motion-reduce:transition-none', ticketExpanded && 'rotate-180')} aria-hidden="true" />
          <span className="text-xs text-text-secondary">{t('sales.cart')} · {items.reduce((count, item) => count + item.quantity, 0)}<strong className="text-base text-text-primary">{formatMoney(totals.total)}</strong></span>
        </button>
        <AstryxButton label={t('sales.checkout')} aria-label={hasItems ? t('sales.charge') : t('sales.addProductsFirst')} isDisabled={!hasItems || isProcessing} onClick={openPayModal} className="pos-control pos-primary pos-charge" />
      </div>
      {receiptToShow && (completedReceipt || canViewReceipt) && <ReceiptDialog
        receipt={receiptToShow}
        open={Boolean(receiptToShow)}
        completed={Boolean(completedReceipt)}
        fallbackProfile={profile}
        onClose={closeReceipt}
        onPrint={() => printReceipt(receiptToShow)}
        onNewSale={startNextSale}
      />}

      <Modal open={isManualModalOpen} onClose={() => { setManualModalOpen(false); restoreAfterModal(); }} title={t('sales.manualProduct')} size="sm">
        <form onSubmit={handleAddManual} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-text-tertiary uppercase tracking-wider">{t('sales.name')}</label>
            <Input placeholder={t('sales.name') + '...'} value={manualForm.name} onChange={e => setManualForm({ ...manualForm, name: e.target.value })} autoFocus required />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-text-tertiary uppercase tracking-wider">{t('sales.price')}</label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 font-medium text-text-tertiary text-sm">$</span>
              <Input className="pl-7" type="number" step="0.01" min="0" placeholder="0.00" value={manualForm.price} onChange={e => setManualForm({ ...manualForm, price: e.target.value })} required />
            </div>
          </div>
          <Button type="submit" size="lg" className="w-full">{t('sales.addToCart')}</Button>
        </form>
      </Modal>

      <Modal open={isDiscountOpen} onClose={() => { setDiscountOpen(false); restoreAfterModal(); }} title={t('sales.discount')} size="sm">
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-text-tertiary uppercase tracking-wider">{t('sales.discountAmount')}</label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 font-medium text-text-tertiary text-sm">$</span>
              <Input className="pl-7" type="number" step="0.01" min="0" placeholder="0.00" value={discountValue} onChange={e => setDiscountValue(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') handleApplyDiscount(); }} autoFocus />
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => { setDiscountOpen(false); restoreAfterModal(); }}>{t('common.cancel')}</Button>
            <Button className="flex-1" onClick={handleApplyDiscount} disabled={!discountValue || parseFloat(discountValue) <= 0}>{t('sales.apply')}</Button>
          </div>
          {discount > 0 && (
            <button onClick={() => { setDiscount(0); setDiscountOpen(false); toast(t('sales.discountRemoved'), 'info'); restoreAfterModal(); }} className="w-full text-xs font-semibold text-danger hover:bg-danger-bg py-2.5 rounded-lg transition-colors">
              {t('sales.removeDiscount')} ({formatMoney(discount)})
            </button>
          )}
        </div>
      </Modal>

      {isPayModalOpen && (
        <PaymentModal total={totals.total} items={items} onClose={() => { setPayModalOpen(false); setPayError(''); restoreAfterModal(); }} onConfirm={handleCheckout} isLoading={isProcessing} />
      )}

      <CommandCenter open={isCmdPaletteOpen} onClose={() => { setCmdPaletteOpen(false); restoreAfterModal(); }} />
      <ShortcutsOverlay open={isShortcutsOpen} onClose={() => { setShortcutsOpen(false); restoreAfterModal(); }} />

      <CustomerSearchModal open={isCustomerModalOpen} onClose={() => { setCustomerModalOpen(false); restoreAfterModal(); }} onSelect={selectCustomer} />

      {cashOpen === false && (
        <div className="fixed inset-0 z-[var(--z-overlay)] flex items-center justify-center bg-black/40">
          <div className="bg-bg-surface rounded-xl shadow-dialog p-8 text-center max-w-sm animate-scale-in">
            <div className="size-14 rounded-xl bg-danger-bg flex items-center justify-center mx-auto mb-4">
              <Lock className="size-7 text-danger" />
            </div>
            <h3 className="text-lg font-bold text-text-primary mb-2">{t('sales.cashClosed')}</h3>
            <p className="text-sm text-text-secondary mb-6">{t('sales.openCashFirst')}</p>
            <button onClick={() => navigate('/caja')} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-action-primary text-[var(--bg-surface)] font-semibold text-sm hover:bg-action-primary-hover transition-colors">
              <Wallet className="size-4" /> {t('sales.openCash')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
});

export default SalesView;
