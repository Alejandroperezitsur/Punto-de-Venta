import { getDB, markMovementSynced, markQueuedSalesSynced } from './db';
import type { OfflineSale, QueueItem } from './db';
import { TransactionalQueue, type QueueProcessor } from './transactionalQueue';
import { createLogger } from './structuredLogger';
import { isStaticEnv } from '../utils/env';

const logger = createLogger('SyncEngineV2');

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:3001/api';

// ─── Token Management (passthrough to worker) ───

let currentToken: string | null = null;
let currentStoreId: number | null = null;
let currentUserId: number | null = null;

export function setAuth(token: string, storeId: number, userId: number): void {
  currentToken = token;
  currentStoreId = storeId;
  currentUserId = userId;
}

export function getAuth(): { token: string | null; storeId: number | null; userId: number | null } {
  return { token: currentToken, storeId: currentStoreId, userId: currentUserId };
}

function refreshStoredAuth(): void {
  const storedToken = localStorage.getItem('token');
  const storedUser = (() => {
    try {
      return JSON.parse(localStorage.getItem('user') || 'null');
    } catch {
      return null;
    }
  })();

  if (storedToken && storedUser) {
    setAuth(storedToken, storedUser.storeId || 1, storedUser.id || 0);
  } else {
    currentToken = null;
    currentStoreId = null;
    currentUserId = null;
  }
}

// ─── Backend Communication ───

interface BatchResult {
  id: string;
  ok: boolean;
  error?: string;
  serverId?: number;
}

async function sendBatch(endpoint: string, items: Array<{ id: string; payload: unknown; idempotencyKey: string }>): Promise<BatchResult[]> {
  const results: BatchResult[] = [];
  if (items.length === 0) return results;

  if (isStaticEnv) {
    return items.map(i => ({ id: i.id, ok: true }));
  }

  refreshStoredAuth();
  if (!currentToken) {
    return items.map((item) => ({ id: item.id, ok: false, error: 'No active session' }));
  }

  const correlationId = crypto.randomUUID?.() || 'corr-' + Date.now();

  try {
    const response = await fetch(`${API_BASE}${endpoint}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(currentToken ? { Authorization: `Bearer ${currentToken}` } : {}),
        'X-Correlation-ID': correlationId,
        'X-Store-ID': String(currentStoreId ?? 1),
      },
      body: JSON.stringify({
        operations: items.map((i) => ({
          client_id: i.id,
          idempotency_key: i.idempotencyKey,
          payload: i.payload,
        })),
        store_id: currentStoreId ?? 1,
        user_id: currentUserId ?? null,
      }),
    });

    if (!response.ok) {
      const text = await response.text().catch(() => 'Unknown error');
      if (response.status >= 500) {
        return items.map((i) => ({ id: i.id, ok: false, error: `Server error ${response.status}` }));
      }
      return items.map((i) => ({ id: i.id, ok: false, error: text }));
    }

    const json = await response.json().catch(() => ({}));
    const batchResults = json.data?.results || json.results || [];
    const resultMap = new Map<string, { ok: boolean; error?: string; serverId?: number }>();
    for (const r of batchResults) {
      resultMap.set(r.client_id || r.id, { ok: r.ok === true, error: r.error, serverId: r.server_id });
    }
    for (const item of items) {
      const r = resultMap.get(item.id);
      if (r) {
        results.push({ id: item.id, ...r });
      } else {
        results.push({ id: item.id, ok: false, error: 'Item not found in server response' });
      }
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Network error';
    return items.map((i) => ({ id: i.id, ok: false, error: msg }));
  }

  return results;
}

// ─── Worker Communication ───

let worker: Worker | null = null;
let workerReady = false;
let pendingWorkerResolves: Map<
  string,
  (result: { ok: boolean; error?: string; data?: unknown }) => void
> = new Map();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('../workers/syncWorker.ts', import.meta.url), { type: 'module' });
    worker.addEventListener('message', handleWorkerMessage);
    worker.addEventListener('error', (e) => {
      logger.error('Worker error', e);
    });
  }
  return worker;
}

function handleWorkerMessage(event: MessageEvent): void {
  const msg = event.data;
  if (msg.type === 'WORKER_READY') {
    workerReady = true;
    if (currentToken) {
      getWorker().postMessage({ type: 'AUTH_UPDATE', token: currentToken, storeId: currentStoreId, userId: currentUserId });
    }
    return;
  }
  if (msg.type === 'LOG') {
    logger.info(`[Worker] ${msg.level}: ${msg.message}`);
    return;
  }
  if (msg.type === 'TASK_RESULT' || msg.type === 'SYNC_SALE_RESULT' || msg.type === 'SYNC_MOVEMENT_RESULT') {
    const resolve = pendingWorkerResolves.get(msg.id);
    if (resolve) {
      resolve({ ok: msg.ok, error: msg.error, data: msg.data });
      pendingWorkerResolves.delete(msg.id);
    }
  }
}

async function postWorkerAndWait(msg: Record<string, unknown>, timeoutMs = 30000): Promise<{ ok: boolean; error?: string; data?: unknown }> {
  const id = crypto.randomUUID?.() || String(Date.now());
  return new Promise((resolve) => {
    pendingWorkerResolves.set(id, resolve);
    getWorker().postMessage({ ...msg, id });
    setTimeout(() => {
      if (pendingWorkerResolves.has(id)) {
        pendingWorkerResolves.delete(id);
        resolve({ ok: false, error: 'Worker timeout' });
      }
    }, timeoutMs);
  });
}

// ─── Queue Processor ───

const queue = new TransactionalQueue({
  batchSize: 10,
  maxAttempts: 5,
  baseDelayMs: 500,
  maxDelayMs: 30000,
  poisonThreshold: 3,
});

function belongsToSession(item: QueueItem) {
  refreshStoredAuth();
  return isStaticEnv || !!currentToken && (!item.scope ||
    item.scope.storeId === currentStoreId && item.scope.userId === currentUserId);
}

const processor: QueueProcessor = async (items) => {
  const eligible = items.filter(belongsToSession);
  const sales = eligible.filter(item => item.type === 'sale');
  const movements = eligible.filter(item => item.type === 'inventory_movement');
  const results: Array<{ id: string; ok: boolean; error?: string; deferred?: boolean }> =
    items.filter(item => !eligible.includes(item)).map(item => ({ id: item.id, ok: false, deferred: true }));

  if (sales.length > 0) {
    const saleResults = await sendBatch(
      '/sales/batch',
      sales.map((s) => ({
        id: s.id,
        idempotencyKey: s.idempotencyKey,
        payload: s.payload,
      })),
    );
    const acknowledgedIds = new Set(saleResults.filter((result) => result.ok).map((result) => result.id));
    const acknowledgedKeys = sales.filter((sale) => acknowledgedIds.has(sale.id)).map((sale) => sale.idempotencyKey);
    await markQueuedSalesSynced(new Set(acknowledgedKeys));
    results.push(...saleResults);
  }

  if (movements.length > 0) {
    const movResults = await sendBatch(
      '/inventory/batch-move',
      movements.map((m) => ({
        id: m.id,
        idempotencyKey: m.idempotencyKey,
        payload: m.payload,
      })),
    );
    for (const movement of movements) {
      if (!movResults.find((result) => result.id === movement.id)?.ok) continue;
      const payload = movement.payload as { idempotency_key?: string };
      await markMovementSynced(payload.idempotency_key || movement.idempotencyKey);
    }
    results.push(...movResults);
  }

  return results;
};

// ─── Public API ───

let initialized = false;

export async function initSyncEngineV2(): Promise<void> {
  if (initialized) return;
  initialized = true;
  queue.setProcessor(processor);
  queue.setClaimFilter(belongsToSession);

  refreshStoredAuth();

  if (worker) {
    getWorker().postMessage({
      type: 'AUTH_UPDATE',
      token: currentToken,
      storeId: currentStoreId,
      userId: currentUserId,
    });
  }

  const startWithSession = () => {
    refreshStoredAuth();
    if (navigator.onLine && (currentToken || isStaticEnv)) void queue.start();
  };
  window.addEventListener('online', startWithSession);

  window.addEventListener('offline', () => {
    logger.info('Network offline, stopping queue');
    queue.stop();
  });

  const tokenCheck = setInterval(() => {
    const previousToken = currentToken;
    startWithSession();
    if (!currentToken && !isStaticEnv) void queue.stop();
    if (workerReady && currentToken !== previousToken) {
      getWorker().postMessage({ type: 'AUTH_UPDATE', token: currentToken, storeId: currentStoreId, userId: currentUserId });
    }
  }, 5000);

  window.addEventListener('beforeunload', () => {
    clearInterval(tokenCheck);
    queue.stop();
  });

  if (navigator.onLine) {
    setTimeout(startWithSession, 3000);
  }

  logger.info('Sync Engine V2 initialized');
}

export async function enqueueSale(
  salePayload: unknown,
  idempotencyKey: string,
  offlineSale?: Omit<OfflineSale, 'id'>,
): Promise<string> {
  const correlationId = crypto.randomUUID?.() || 'corr-' + Date.now();
  if (offlineSale) {
    const db = await getDB();
    const tx = db.transaction('offlineMovements', 'readwrite');
    for (const [index, item] of offlineSale.items.entries()) {
      const key = `${idempotencyKey}:product:${item.id}:${index}`;
      await tx.store.put({
        id: key,
        idempotency_key: key,
        product_id: String(item.id),
        change: -Math.abs(Number(item.quantity) || 0),
        reason: 'Venta en espera de sincronización',
        created_at: new Date(offlineSale.created_at),
        synced: false,
      });
    }
    await tx.done;
  }
  return queue.enqueue('sale', salePayload, idempotencyKey, correlationId, 1, offlineSale, currentScope());
}

function currentScope() {
  refreshStoredAuth();
  if (isStaticEnv || currentStoreId === null || currentUserId === null) return undefined;
  return { storeId: currentStoreId, userId: currentUserId };
}

export async function enqueueMovement(
  productId: string,
  change: number,
  reason = 'Ajuste manual',
  idempotencyKey?: string,
  createdAt: Date | string = new Date(),
): Promise<string> {
  const stableKey = idempotencyKey || `mov-${crypto.randomUUID?.() || `${productId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`}`;
  const correlationId = crypto.randomUUID?.() || 'corr-' + Date.now();
  const db = await getDB();
  await db.put('offlineMovements', {
    id: stableKey,
    idempotency_key: stableKey,
    product_id: String(productId),
    change,
    reason,
    created_at: new Date(createdAt),
    synced: false,
  });
  return queue.enqueue(
    'inventory_movement',
    { product_id: productId, change, reason, idempotency_key: stableKey },
    stableKey,
    correlationId,
    0, undefined, currentScope(),
  );
}

export async function getSyncStatusV2(): Promise<{
  queueStats: Awaited<ReturnType<typeof queue.getStats>>;
  networkQuality: string;
  queueRunning: boolean;
}> {
  const stats = await queue.getStats();
  const nq = queue.getNetworkDetector().getQuality();
  return { queueStats: stats, networkQuality: nq, queueRunning: queueRunning };
}

let queueRunning = false;

export async function forceSyncNow(): Promise<void> {
  if (!navigator.onLine) return;
  logger.info('Forcing sync');
  if (!queueRunning) {
    queueRunning = true;
    await queue.start();
  }
}

export function getTransactionQueue(): TransactionalQueue {
  return queue;
}
