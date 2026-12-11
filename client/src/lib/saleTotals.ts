export const DEMO_SETTINGS_KEY = 'pos_offline_settings_v1';

function money(amount: number) {
  return Math.round(amount * 100) / 100;
}

export function demoTaxConfig() {
  try {
    const config = JSON.parse(localStorage.getItem(DEMO_SETTINGS_KEY) || '{}');
    const rate = Number(config?.tax_rate ?? 0.16);
    return { rate: Number.isFinite(rate) && rate >= 0 ? rate : 0.16, included: config?.tax_included !== '0' };
  } catch {
    return { rate: 0.16, included: true };
  }
}

export function calculateSaleTotals(subtotal: number, discount: number, demo: boolean) {
  const safeDiscount = Math.min(subtotal, Math.max(0, Number(discount) || 0));
  const net = subtotal - safeDiscount;
  const { rate, included } = demo ? demoTaxConfig() : { rate: 0.16, included: false };
  const tax = included ? net - net / (1 + rate) : (demo ? net : subtotal) * rate;
  return {
    subtotal: money(subtotal), tax: money(tax), discount: money(safeDiscount),
    total: money(included ? net : net + tax), taxIncluded: included,
  };
}
