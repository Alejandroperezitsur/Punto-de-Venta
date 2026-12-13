import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeInventoryMovements } from '../src/lib/inventoryMovements';
import { handleOfflineRequest } from '../src/lib/offlineDB';
import { DEMO_SETTINGS_KEY } from '../src/lib/saleTotals';

vi.mock('../src/utils/env', () => ({ isStaticEnv: true }));

describe('inventory movement history', () => {
  beforeEach(() => localStorage.clear());

  it('normalizes signed server changes and legacy dates without emitting Invalid Date', () => {
    const result = normalizeInventoryMovements([
      { id: 1, product_id: 7, change: 4, created_at: '2026-12-12T10:00:00.000Z', reason: 'Restock' },
      { id: 'legacy', productId: '7', type: 'out', quantity: 2, timestamp: 1_797_084_000_000 },
      { id: 'missing', product_id: 7, change: -1, created_at: 'not-a-date' },
      { id: 'unrelated-product', name: 'Not a movement' },
    ]);

    expect(result).toHaveLength(3);
    expect(result.find((movement) => movement.id === 'legacy')).toMatchObject({ change: -2, type: 'out', quantity: 2 });
    expect(result.find((movement) => movement.id === 'legacy')?.created_at).toBeInstanceOf(Date);
    expect(result.find((movement) => movement.id === '1')).toMatchObject({ change: 4, type: 'in', reason: 'Restock' });
    expect(result.find((movement) => movement.id === 'missing')?.created_at).toBeNull();
    expect(result.some((movement) => String(movement.created_at).includes('Invalid Date'))).toBe(false);
  });

  it('returns an empty movement list instead of the product list for the nested Pages route', async () => {
    const productId = `movement-route-${crypto.randomUUID()}`;
    await handleOfflineRequest('/products', {
      method: 'POST',
      body: { id: productId, name: 'Producto de prueba', price: 10, stock: 0 },
    });

    await expect(handleOfflineRequest(`/products/${productId}/movements`)).resolves.toEqual([]);

    await handleOfflineRequest(`/products/${productId}`, {
      method: 'PUT',
      body: { stock: 3, movement_idempotency_key: `${productId}-restock` },
    });
    const history = await handleOfflineRequest(`/products/${productId}/movements`);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ change: 3, type: 'in', quantity: 3, reason: 'Ajuste manual' });
    expect(new Date(history[0].created_at).getTime()).toBeGreaterThan(0);
  });

  it('keeps settings restricted and exposes only selected receipt details in the business profile', async () => {
    localStorage.setItem('user', JSON.stringify({ id: 1, role: 'cajero', storeId: 1, storeName: 'Caja de muestra' }));
    localStorage.setItem(DEMO_SETTINGS_KEY, JSON.stringify({
      business_name: 'Tienda de prueba',
      business_phone: '5551234567',
      business_email: 'private@example.test',
      ticket_show_phone: '1',
      ticket_show_email: '0',
    }));

    await expect(handleOfflineRequest('/settings')).rejects.toThrow(/permiso/);
    const profile = await handleOfflineRequest('/store/profile?store_id=1');
    expect(profile).toMatchObject({ businessName: 'Tienda de prueba', phone: '5551234567', email: '' });
    expect(profile).not.toHaveProperty('business_email');
  });
});
