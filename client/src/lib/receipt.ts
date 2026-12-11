export interface Receipt {
  id: string;
  date: string;
  items: { name: string; quantity: number; price: number }[];
  totals: { subtotal: number; tax: number; taxIncluded?: boolean; discount: number; total: number };
  payments: { method: string; amount: number }[];
  change: number;
}

const prefix = 'pos.lastReceipt.';

export function receiptKey(scope: string, sessionId: string) {
  return prefix + scope + '.' + sessionId;
}

export function clearDemoReceipts() {
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith(prefix + 'demo.') || key.startsWith('pos.cashScope.demo.')) localStorage.removeItem(key);
  }
}
