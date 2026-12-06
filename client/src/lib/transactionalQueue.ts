/// <reference types="vite/client" />

import {
  getDB,
  type QueueItem,
  type QueueItemStatus,
  type QueueItemType,
  type DeadLetterItem,
  type QueueCheckpoint,
  type QueueLock,
} from './db';
import type { OfflineSale } from './db';

import { isStaticEnv } from '../utils/env';

// ─── Configuration ───

export interface QueueConfig {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  lockDurationMs: number;
  lockRenewIntervalMs: number;
  batchSize: number;
  checkpointInterval: number;
  poisonThreshold: number;
  orphanTimeoutMs: number;
  networkLatencyThresholdMs: number;
  packetLossThreshold: number;
}

const DEFAULT_CONFIG: QueueConfig = {
  maxAttempts: 5,
  baseDelayMs: 500,
  maxDelayMs: 30000,
  lockDurationMs: 30000,
  lockRenewIntervalMs: 10000,
  batchSize: 10,
  checkpointInterval: 10,
  poisonThreshold: 3,
  orphanTimeoutMs: 300000,
  networkLatencyThresholdMs: 2000,
  packetLossThreshold: 0.1,
};

// ─── Network Quality ───

export interface NetworkQuality {
  latencyMs: number;
  packetLoss: number;
  quality: 'good' | 'degraded' | 'poor' | 'dead';
  timestamp: number;
}

export class NetworkQualityDetector {
  private samples: Array<{ latency: number; success: boolean }> = [];
  private readonly maxSamples = 20;
  private measuring = false;
  private forcedQuality: NetworkQuality['quality'] | null = null;

  forceQuality(q: NetworkQuality['quality'] | null): void {
    this.forcedQuality = q;
  }

  async measure(): Promise<NetworkQuality> {
    if (this.forcedQuality || this.measuring) return this.estimate();
    
    if (isStaticEnv) {
      return { latencyMs: 0, packetLoss: 0, quality: 'good', timestamp: Date.now() };
    }

    this.measuring = true;
    try {
      const start = performance.now();
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      try {
        const pingUrl = (import.meta.env.VITE_API_URL || 'http://localhost:3001/api') + '/health/ping';
        await fetch(pingUrl, {
          method: 'HEAD',
          signal: controller.signal,
          cache: 'no-store',
        });
        clearTimeout(timeout);
        const latency = performance.now() - start;
        this.samples.push({ latency, success: true });
      } catch {
        clearTimeout(timeout);
        if (this.samples.length > 0) {
          this.samples.push({ latency: 5000, success: false });
        }
      }
      if (this.samples.length > this.maxSamples) {
        this.samples = this.samples.slice(-this.maxSamples);
      }
    } finally {
      this.measuring = false;
    }
    return this.estimate();
  }

  private packetLossThreshold = 0.1;

  private estimate(): NetworkQuality {
    if (this.forcedQuality !== null) {
      return { latencyMs: 0, packetLoss: 0, quality: this.forcedQuality, timestamp: Date.now() };
    }
    if (this.samples.length === 0) {
      return { latencyMs: 0, packetLoss: 0, quality: 'good', timestamp: Date.now() };
    }
    const recent = this.samples.length > 10 ? this.samples.slice(-10) : this.samples;
    const avgLatency = recent.reduce((s, x) => s + x.latency, 0) / recent.length;
    const failures = recent.filter((x) => !x.success).length;
    const loss = failures / recent.length;
    let quality: NetworkQuality['quality'];
    if (loss > 0.5) quality = 'dead';
    else if (loss > this.packetLossThreshold || avgLatency > 3000) quality = 'poor';
    else if (avgLatency > 1000) quality = 'degraded';
    else quality = 'good';
    return { latencyMs: Math.round(avgLatency), packetLoss: loss, quality, timestamp: Date.now() };
  }

  getLatencyMs(): number {
    return this.estimate().latencyMs;
  }

  getQuality(): NetworkQuality['quality'] {
    return this.estimate().quality;
  }
}

// ─── Full Jitter Retry ───

function fullJitter(baseMs: number, capMs: number, attempt: number): number {
  const exponential = Math.min(capMs, baseMs * Math.pow(2, attempt));
  return Math.random() * exponential;
}

// ─── ID Generation ───

function uid(): string {
  return crypto.randomUUID
    ? crypto.randomUUID()
    : 'q-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10);
}

// ─── Queue Lock ───

export class QueueLockError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = 'QueueLockError';
  }
}

async function acquireLock(
  resourceId: string,
  owner: string,
  durationMs: number,
): Promise<string> {
  const db = await getDB();
  const tx = db.transaction('queueLocks', 'readwrite');
  const store = tx.store;
  const index = store.index('by-resource');
  const existing = await index.get(resourceId);
  const now = Date.now();
  if (existing) {
    if (existing.expiresAt > now && existing.owner !== owner) {
      throw new QueueLockError(`Resource locked by ${existing.owner} until ${new Date(existing.expiresAt).toISOString()}`);
    }
    if (existing.expiresAt > now && existing.owner === owner) {
      existing.expiresAt = now + durationMs;
      await store.put(existing);
      await tx.done;
      return existing.id;
    }
    await store.delete(existing.id);
  }
  const lock: QueueLock = {
    id: uid(),
    resourceId,
    expiresAt: now + durationMs,
    owner,
    createdAt: now,
  };
  await store.put(lock);
  await tx.done;
  return lock.id;
}

async function renewLock(lockId: string, durationMs: number): Promise<boolean> {
  const db = await getDB();
  const tx = db.transaction('queueLocks', 'readwrite');
  const lock = await tx.store.get(lockId);
  if (!lock) return false;
  if (lock.expiresAt < Date.now()) return false;
  lock.expiresAt = Date.now() + durationMs;
  await tx.store.put(lock);
  await tx.done;
  return true;
}

async function releaseLock(lockId: string): Promise<void> {
  const db = await getDB();
  await db.delete('queueLocks', lockId);
}

// ─── Poison Message Detector ───

export interface PoisonResult {
  isPoison: boolean;
  reason: string | null;
}

export class PoisonMessageDetector {
  private failurePatterns: Map<string, Array<{ error: string; timestamp: number }>> = new Map();
  private readonly patternWindowMs = 300000;
  private readonly maxPatternFailures = 5;

  recordFailure(itemId: string, error: string): void {
    const now = Date.now();
    const history = this.failurePatterns.get(itemId) || [];
    history.push({ error, timestamp: now });
    const recent = history.filter((h) => now - h.timestamp < this.patternWindowMs);
    this.failurePatterns.set(itemId, recent);
  }

  detect(item: QueueItem, lastError: string): PoisonResult {
    const history = this.failurePatterns.get(item.id) || [];
    if (history.length >= this.maxPatternFailures) {
      return { isPoison: true, reason: `Failed ${history.length} times in pattern window` };
    }
    const uniqueErrors = new Set(history.map((h) => h.error));
    if (uniqueErrors.size >= 3) {
      return { isPoison: true, reason: `Multiple error types: ${[...uniqueErrors].join(', ')}` };
    }
    if (lastError.includes('401') || lastError.includes('403')) {
      return { isPoison: true, reason: `Auth error: ${lastError}` };
    }
    if (lastError.includes('400') && item.attempts >= 2) {
      return { isPoison: true, reason: `Validation error after retries: ${lastError}` };
    }
    return { isPoison: false, reason: null };
  }

  clear(itemId: string): void {
    this.failurePatterns.delete(itemId);
  }
}

// ─── Adaptive Throttling ───

export class AdaptiveThrottler {
  private networkQuality: NetworkQualityDetector;
  private currentBatchSize: number;
  private currentDelayMs: number;
  private readonly config: QueueConfig;

  constructor(config: QueueConfig, detector: NetworkQualityDetector) {
    this.config = config;
    this.networkQuality = detector;
    this.currentBatchSize = config.batchSize;
    this.currentDelayMs = 0;
  }

  async adjust(): Promise<void> {
    const quality = this.networkQuality.getQuality();
    if (quality === 'dead') {
      this.currentBatchSize = 0;
      this.currentDelayMs = 30000;
    } else if (quality === 'poor') {
      this.currentBatchSize = Math.max(1, Math.floor(this.config.batchSize / 4));
      this.currentDelayMs = 5000;
    } else if (quality === 'degraded') {
      this.currentBatchSize = Math.max(1, Math.floor(this.config.batchSize / 2));
      this.currentDelayMs = 1000;
    } else {
      this.currentBatchSize = this.config.batchSize;
      this.currentDelayMs = 50;
    }
  }

  getBatchSize(): number {
    return this.currentBatchSize;
  }

  getDelayMs(): number {
    return this.currentDelayMs;
  }

  shouldProcess(): boolean {
    return this.currentBatchSize > 0;
  }
}

// ─── Transactional Queue ───

export type QueueProcessor = (
  items: QueueItem[],
) => Promise<Array<{ id: string; ok: boolean; error?: string }>>;

export interface QueueStats {
  pending: number;
  processing: number;
  dead: number;
  done: number;
  delivered: number;
  deadLetterCount: number;
  checkpointCount: number;
  queueDepth: number;
}

export class TransactionalQueue {
  private config: QueueConfig;
  private processor: QueueProcessor | null = null;
  private running = false;
  private starting: Promise<void> | null = null;
  private processing: Promise<void> | null = null;
  private generation = 0;
  private lockId: string | null = null;
  private renewTimer: ReturnType<typeof setInterval> | null = null;
  private readonly owner: string;
  private readonly detector: NetworkQualityDetector;
  private readonly poisonDetector: PoisonMessageDetector;
  private readonly throttler: AdaptiveThrottler;
  private currentCheckpoint = 0;

  constructor(config: Partial<QueueConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.owner = 'queue-' + uid();
    this.detector = new NetworkQualityDetector();
    this.poisonDetector = new PoisonMessageDetector();
    this.throttler = new AdaptiveThrottler(this.config, this.detector);
  }

  setProcessor(processor: QueueProcessor): void {
    this.processor = processor;
  }

  getNetworkDetector(): NetworkQualityDetector {
    return this.detector;
  }

  getPoisonDetector(): PoisonMessageDetector {
    return this.poisonDetector;
  }

  private canClaim: (item: QueueItem) => boolean = () => true;

  setClaimFilter(filter: (item: QueueItem) => boolean): void {
    this.canClaim = filter;
  }

  async enqueue(
    type: QueueItemType,
    payload: unknown,
    idempotencyKey: string,
    correlationId: string,
    priority = 0,
    offlineSale?: Omit<OfflineSale, 'id'>,
    scope?: QueueItem['scope'],
  ): Promise<string> {
    const db = await getDB();
    const id = uid();
    const item: QueueItem = {
      id,
      type,
      priority,
      payload,
      idempotencyKey,
      scope,
      correlationId,
      status: 'pending',
      attempts: 0,
      maxAttempts: this.config.maxAttempts,
      lastError: null,
      nextRetryAt: null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      checkpoint: 0,
      batchId: null,
    };
    if (offlineSale) {
      const tx = db.transaction(['queueItems', 'offlineSales'], 'readwrite');
      await tx.objectStore('queueItems').add(item);
      await tx.objectStore('offlineSales').add({ ...offlineSale, id });
      await tx.done;
    } else {
      await db.put('queueItems', item);
    }
    return id;
  }

  async enqueueBatch(
    items: Array<{
      type: QueueItemType;
      payload: unknown;
      idempotencyKey: string;
      correlationId: string;
      priority?: number;
    }>,
  ): Promise<string[]> {
    const db = await getDB();
    const batchId = uid();
    const ids: string[] = [];
    const tx = db.transaction('queueItems', 'readwrite');
    for (const item of items) {
      const id = uid();
      ids.push(id);
      tx.store.put({
        id,
        type: item.type,
        priority: item.priority ?? 0,
        payload: item.payload,
        idempotencyKey: item.idempotencyKey,
        correlationId: item.correlationId,
        status: 'pending',
        attempts: 0,
        maxAttempts: this.config.maxAttempts,
        lastError: null,
        nextRetryAt: null,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        checkpoint: 0,
        batchId,
      } as QueueItem);
    }
    await tx.done;
    return ids;
  }

  async getStats(): Promise<QueueStats> {
    const db = await getDB();
    const [pending, processing, dead, done, delivered, deadLetterCount, checkpointCount] = await Promise.all([
      db.countFromIndex('queueItems', 'by-status', 'pending'),
      db.countFromIndex('queueItems', 'by-status', 'processing'),
      db.countFromIndex('queueItems', 'by-status', 'dead'),
      db.countFromIndex('queueItems', 'by-status', 'done'),
      db.countFromIndex('queueItems', 'by-status', 'delivered'),
      db.count('deadLetters'),
      db.count('queueCheckpoints'),
    ]);
    return {
      pending,
      processing,
      dead,
      done,
      delivered,
      deadLetterCount,
      checkpointCount,
      queueDepth: pending + processing,
    };
  }

  async getPendingItems(): Promise<QueueItem[]> {
    const db = await getDB();
    const all = await db.getAll('queueItems');
    return all.filter(
      (i) =>
        (i.status === 'pending' || i.status === 'processing') &&
        (i.nextRetryAt === null || i.nextRetryAt <= Date.now()),
    );
  }

  private async recoverOrphans(): Promise<void> {
    const db = await getDB();
    const all = await db.getAllFromIndex('queueItems', 'by-status', 'processing');
    const now = Date.now();
    for (const item of all) {
      if (item.status === 'processing') {
        item.status = 'pending';
        item.attempts += 1;
        item.lastError = 'Orphan detected (processing timeout)';
        const delay = fullJitter(this.config.baseDelayMs, this.config.maxDelayMs, item.attempts);
        item.nextRetryAt = now + delay;
        item.updatedAt = now;
        await db.put('queueItems', item);
        await db.put('orphanLog', {
          id: uid(),
          operationId: item.id,
          type: 'orphan_recovery',
          detectedAt: now,
          resolution: 'reverted_to_pending',
        });
      }
    }
  }

  private async saveCheckpoint(lastId: string): Promise<void> {
    this.currentCheckpoint += 1;
    if (this.currentCheckpoint % this.config.checkpointInterval !== 0) return;
    const db = await getDB();
    const existing = await db.get('queueCheckpoints', 'main');
    const cp: QueueCheckpoint = {
      id: 'main',
      lastProcessedId: lastId,
      itemCount: this.currentCheckpoint,
      createdAt: existing?.createdAt ?? Date.now(),
      updatedAt: Date.now(),
    };
    await db.put('queueCheckpoints', cp);
  }

  private async moveToDeadLetter(
    item: QueueItem,
    errorHistory: Array<{ attempt: number; error: string; timestamp: number }>,
  ): Promise<void> {
    const db = await getDB();
    const dl: DeadLetterItem = {
      id: uid(),
      originalId: item.id,
      type: item.type,
      payload: item.payload,
      errorHistory,
      poisonedAt: Date.now(),
      correlationId: item.correlationId,
    };
    await db.put('deadLetters', dl);
    item.status = 'dead';
    item.updatedAt = Date.now();
    await db.put('queueItems', item);
  }

  async start(): Promise<void> {
    if (this.starting) return this.starting;
    if (this.running || this.processing) return;
    const generation = ++this.generation;
    this.starting = this.claim(generation).finally(() => { this.starting = null; });
    return this.starting;
  }

  private async claim(generation: number): Promise<void> {
    await this.detector.measure();
    if (generation !== this.generation) return;

    try {
      this.lockId = await acquireLock('queue-processor', this.owner, this.config.lockDurationMs);
    } catch (e) {
      if (e instanceof QueueLockError) {
        console.warn('[Queue] Another instance owns the lock');
        this.running = false;
        return;
      }
      throw e;
    }

    if (generation !== this.generation) {
      await releaseLock(this.lockId);
      this.lockId = null;
      return;
    }
    await this.recoverOrphans();
    if (generation !== this.generation) {
      await releaseLock(this.lockId);
      this.lockId = null;
      return;
    }
    this.running = true;
    this.renewTimer = setInterval(async () => {
      if (this.lockId) {
        const ok = await renewLock(this.lockId, this.config.lockDurationMs);
        if (!ok) {
          console.warn('[Queue] Lock expired, releasing processor');
          this.running = false;
        }
      }
    }, this.config.lockRenewIntervalMs);

    void this.processLoop(generation);
  }

  private async processLoop(generation: number): Promise<void> {
    while (this.running && generation === this.generation) {
      try {
        this.processing = this.processBatch();
        await this.processing;
      } catch (e) {
        console.error('[Queue] Process error:', e);
      } finally {
        this.processing = null;
      }
      await new Promise((r) => setTimeout(r, this.throttler.getDelayMs()));
    }
  }

  private async processBatch(): Promise<void> {
    if (!this.processor) return;

    await this.throttler.adjust();
    if (!this.throttler.shouldProcess()) return;

    const db = await getDB();
    const tx = db.transaction(['queueItems', 'queueLocks'], 'readwrite');
    const lease = this.lockId && await tx.objectStore('queueLocks').get(this.lockId);
    if (!lease || lease.owner !== this.owner || lease.expiresAt <= Date.now()) return;
    const store = tx.objectStore('queueItems');
    const batch: QueueItem[] = [];
    let cursor = await store.index('by-status').openCursor('pending');
    while (cursor && batch.length < this.throttler.getBatchSize()) {
      const item = cursor.value;
      if (this.canClaim(item) && (!item.nextRetryAt || item.nextRetryAt <= Date.now())) {
        item.status = 'processing';
        item.updatedAt = Date.now();
        await cursor.update(item);
        batch.push(item);
      }
      cursor = await cursor.continue();
    }
    await tx.done;
    if (batch.length === 0) {
      await new Promise((r) => setTimeout(r, 500));
      return;
    }

    let results: Awaited<ReturnType<QueueProcessor>>;
    try {
      results = await this.processor(batch);
    } catch (error) {
      results = batch.map(item => ({ id: item.id, ok: false, error: String(error) }));
    }
    const resultsById = new Map(results.map(result => [result.id, result]));
    const acknowledged: QueueItem[] = [];
    for (const item of batch) {
      const result = resultsById.get(item.id) ?? { ok: false, error: 'Missing processor result' };

      if ('deferred' in result && result.deferred) {
        item.status = 'pending';
        await db.put('queueItems', item);
        continue;
      }
      if (result.ok) {
        item.status = 'delivered';
        item.lastError = null;
        item.updatedAt = Date.now();
        acknowledged.push(item);
        this.poisonDetector.clear(item.id);
      } else {
        item.attempts += 1;
        item.lastError = result.error ?? 'Unknown error';
        item.updatedAt = Date.now();
        this.poisonDetector.recordFailure(item.id, result.error ?? '');

        const poison = this.poisonDetector.detect(item, result.error ?? '');
        if (poison.isPoison) {
          await this.moveToDeadLetter(item, [
            { attempt: item.attempts, error: result.error ?? '', timestamp: Date.now() },
          ]);
          continue;
        }

        if (item.attempts >= item.maxAttempts) {
          await this.moveToDeadLetter(item, [
            { attempt: item.attempts, error: result.error ?? '', timestamp: Date.now() },
          ]);
          continue;
        }

        const delay = fullJitter(this.config.baseDelayMs, this.config.maxDelayMs, item.attempts);
        item.status = 'pending';
        item.nextRetryAt = Date.now() + delay;
        await db.put('queueItems', item);
      }
    }
    if (acknowledged.length > 0) {
      const delivery = db.transaction('queueItems', 'readwrite');
      await Promise.all(acknowledged.map(item => delivery.store.put(item)));
      await delivery.done;
      for (const item of acknowledged) await this.saveCheckpoint(item.id);
    }
  }

  async stop(): Promise<void> {
    this.running = false;
    ++this.generation;
    if (this.renewTimer) {
      clearInterval(this.renewTimer);
      this.renewTimer = null;
    }
    await this.starting?.catch(() => undefined);
    await this.processing?.catch(() => undefined);
    if (this.lockId) {
      await releaseLock(this.lockId);
      this.lockId = null;
    }
  }

  async retryDeadLetters(): Promise<number> {
    const db = await getDB();
    const deadLetters = await db.getAll('deadLetters');
    let count = 0;
    for (const dl of deadLetters) {
      const existing = await db.get('queueItems', dl.originalId);
      if (existing) {
        existing.status = 'pending';
        existing.attempts = 0;
        existing.lastError = null;
        existing.nextRetryAt = Date.now() + 1000;
        existing.updatedAt = Date.now();
        await db.put('queueItems', existing);
      }
      await db.delete('deadLetters', dl.id);
      count++;
    }
    return count;
  }

  async clearAll(): Promise<void> {
    const db = await getDB();
    const tx = db.transaction(['queueItems', 'deadLetters', 'queueCheckpoints', 'queueLocks'], 'readwrite');
    await tx.objectStore('queueItems').clear();
    await tx.objectStore('deadLetters').clear();
    await tx.objectStore('queueCheckpoints').clear();
    await tx.objectStore('queueLocks').clear();
    await tx.done;
  }

  getConfig(): QueueConfig {
    return { ...this.config };
  }
}

export function createDefaultQueue(): TransactionalQueue {
  return new TransactionalQueue();
}
