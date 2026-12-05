import 'fake-indexeddb/auto';
import { expect, it, vi } from 'vitest';
import { getUnsyncedSales } from '../src/lib/db';
import { enqueueSale } from '../src/lib/syncManager';
import { getTransactionQueue, initSyncEngineV2 } from '../src/lib/syncEngineV2';

it('reconnects with the original customer and split payments, then clears the pending sale', async () => {
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const queue = getTransactionQueue();
  await queue.clearAll();
  await initSyncEngineV2();

  const fetchBatch = vi.fn(async (url: string, request: RequestInit) => {
    if (!url.endsWith('/sales/batch')) return new Response(null, { status: 200 });
    const { operations } = JSON.parse(String(request.body));
    expect(operations).toHaveLength(1);
    expect(operations[0]).toMatchObject({
      idempotency_key: 'test-offline-sale',
      payload: {
        customer_id: 11,
        items: [{ product_id: 12, quantity: 2, unit_price: 100 }],
        payments: [{ method: 'cash', amount: 100 }, { method: 'card', amount: 132 }],
      },
    });
    expect(new Headers(request.headers).get('authorization')).toBe('Bearer test-session');
    return {
      ok: true,
      json: async () => ({
        data: { results: [{ client_id: operations[0].client_id, ok: true, server_id: 3 }] },
      }),
    };
  });
  vi.stubGlobal('fetch', fetchBatch);

  try {
    await enqueueSale({
      items: [{ id: '12', name: 'Producto ficticio', price: 100, quantity: 2 }],
      total: 232, tax: 32, discount: 0, payment_method: 'mixed',
      payments: [{ method: 'cash', amount: 100 }, { method: 'card', amount: 132 }],
      customer_id: 11, created_at: new Date(), idempotency_key: 'test-offline-sale',
    });
    expect(await getUnsyncedSales()).toHaveLength(1);
    expect(fetchBatch).not.toHaveBeenCalled();

    localStorage.setItem('token', 'test-session');
    localStorage.setItem('user', JSON.stringify({ id: 4, storeId: 5 }));
    online.mockReturnValue(true);
    window.dispatchEvent(new Event('online'));

    await vi.waitFor(async () => {
      expect(await getUnsyncedSales()).toHaveLength(0);
      expect((await queue.getStats()).delivered).toBe(1);
    }, { timeout: 4000 });
    expect(fetchBatch.mock.calls.filter(([url]) => url.endsWith('/sales/batch'))).toHaveLength(1);
  } finally {
    window.dispatchEvent(new Event('beforeunload'));
    await queue.stop();
    online.mockRestore();
    vi.unstubAllGlobals();
    localStorage.clear();
  }
});
