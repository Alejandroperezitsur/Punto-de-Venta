// Legacy sync manager — delegates to Sync Engine V2.
// Kept for backward compatibility with existing imports.

import {
  initSyncEngineV2,
  enqueueSale as enqueueSaleV2,
  getSyncStatusV2,
  forceSyncNow,
} from './syncEngineV2';
import {
  type OfflineSale,
  type OfflineInventoryMovement,
} from './db';

// Re-export legacy types
export type { OfflineSale, OfflineInventoryMovement };

// ─── Legacy API (delegates to v2) ───

export async function enqueueSale(sale: Omit<OfflineSale, 'synced' | 'id'>): Promise<void> {
  await enqueueSaleV2(
    {
      items: sale.items.map((item) => {
        const productId = Number(item.id);
        if (!Number.isSafeInteger(productId) || productId < 1) {
          throw new Error('Para guardar una venta sin conexión, usa productos del catálogo.');
        }
        return { product_id: productId, quantity: item.quantity, unit_price: item.price };
      }),
      discount: sale.discount,
      payment_method: sale.payment_method,
      payments: sale.payments ?? [{ method: sale.payment_method, amount: sale.total }],
      customer_id: sale.customer_id ?? null,
    },
    sale.idempotency_key,
    { ...sale, synced: false },
  );
}

export async function syncAll(): Promise<void> {
  // Legacy sync — marked as deprecated
  // Uses the v2 engine under the hood
  await forceSyncNow();
}

// ─── Status ───

export async function getSyncStatus(): Promise<{ isSyncing: boolean; pendingCount: number; queueDepth: number }> {
  const status = await getSyncStatusV2();
  return {
    isSyncing: status.queueRunning,
    pendingCount: status.queueStats.queueDepth,
    queueDepth: status.queueStats.queueDepth,
  };
}

// ─── Init ───

export function initSyncManager(): void {
  initSyncEngineV2();
}
