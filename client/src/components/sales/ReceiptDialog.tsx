import { useTranslation } from 'react-i18next';
import { Printer, Plus, ReceiptText } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import type { Receipt, ReceiptBusinessProfile } from '../../lib/receipt';
import { formatMoney } from '../../utils/format';

export function ReceiptDialog({
  receipt,
  open,
  completed = false,
  fallbackProfile,
  onClose,
  onPrint,
  onNewSale,
}: {
  receipt: Receipt | null;
  open: boolean;
  completed?: boolean;
  fallbackProfile?: ReceiptBusinessProfile;
  onClose: () => void;
  onPrint: () => void;
  onNewSale?: () => void;
}) {
  const { t, i18n } = useTranslation();
  if (!receipt) return null;
  const profile = receipt.businessProfile ?? fallbackProfile;
  const date = new Date(receipt.date);
  const validDate = Number.isFinite(date.getTime());
  const regularDiscount = Math.max(0, receipt.totals.discount - (receipt.loyaltyDiscount || 0));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={completed ? t('sales.saleComplete') : t('sales.lastReceipt')}
      description={completed ? t('sales.receiptForSale') : undefined}
      size="sm"
      footer={(
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" size="lg" className="min-h-11" onClick={onClose}>{t('common.close')}</Button>
          {completed && onNewSale && <Button variant="secondary" size="lg" className="min-h-11" onClick={onNewSale}><Plus className="size-4" />{t('sales.newSale')}</Button>}
          <Button size="lg" className="min-h-11" onClick={onPrint}><Printer className="size-4" />{completed ? t('sales.printReceipt') : t('sales.reprintReceipt')}</Button>
        </div>
      )}
    >
      <section className="pos-receipt">
        <div className="flex items-center justify-center gap-2 text-xs font-semibold uppercase tracking-wide text-text-tertiary"><ReceiptText className="size-4" />{t('sales.printFolio')} #{receipt.id}</div>
        {profile?.logo && <img src={profile.logo} alt="" className="mx-auto max-h-14 max-w-40 object-contain" />}
        <header className="text-center">
          <strong>{profile?.businessName || t('businessSettings.defaultName')}</strong>
          {profile?.subtitle && <span>{profile.subtitle}</span>}
          {profile?.address && <span>{profile.address}</span>}
          {profile?.phone && <span>{profile.phone}</span>}
          {profile?.email && <span>{profile.email}</span>}
          {profile?.rfc && <span>{t('businessSettings.rfc')}: {profile.rfc}</span>}
          {receipt.customerName && <span>{t('customers.customer')}: {receipt.customerName}</span>}
          <time dateTime={receipt.date}>{validDate ? date.toLocaleString(i18n.resolvedLanguage || 'es') : t('sales.dateUnavailable')}</time>
        </header>
        <ul>{receipt.items.map((item, index) => <li key={`${item.name}-${index}`}><span>{item.quantity} × {item.name}</span><span>{formatMoney(item.price * item.quantity)}</span></li>)}</ul>
        <dl>
          <div><dt>{t('sales.printSubtotal')}</dt><dd>{formatMoney(receipt.totals.subtotal)}</dd></div>
          <div><dt>{t(receipt.totals.taxIncluded ? 'sales.includedTax' : 'sales.printTax')}</dt><dd>{formatMoney(receipt.totals.tax)}</dd></div>
          {regularDiscount > 0 && <div><dt>{t('sales.printDiscount')}</dt><dd>{formatMoney(regularDiscount)}</dd></div>}
          {(receipt.loyaltyDiscount || 0) > 0 && <div><dt>{t('sales.loyaltyDiscount')}</dt><dd>{formatMoney(receipt.loyaltyDiscount || 0)}</dd></div>}
          <div className="pos-receipt-total"><dt>{t('sales.printTotal')}</dt><dd>{formatMoney(receipt.totals.total)}</dd></div>
          {receipt.payments.map((payment, index) => <div key={`${payment.method}-${index}`}><dt>{t(`payment.${payment.method}`, { defaultValue: payment.method })}</dt><dd>{formatMoney(payment.amount)}</dd></div>)}
          <div><dt>{t('sales.printChange')}</dt><dd>{formatMoney(receipt.change)}</dd></div>
        </dl>
        {profile?.footer && <p className="border-t border-border-subtle pt-3 text-center text-sm text-text-secondary">{profile.footer}</p>}
      </section>
    </Modal>
  );
}
