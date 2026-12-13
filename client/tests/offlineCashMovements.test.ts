import 'fake-indexeddb/auto';
import { webcrypto } from 'node:crypto';
import { beforeEach, expect, it, vi } from 'vitest';
import { handleOfflineRequest } from '../src/lib/offlineDB';

vi.mock('../src/utils/env', () => ({ isStaticEnv: true }));

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('crypto', webcrypto);
});

it('keeps a readable reason and valid local timestamp for cash movements', async () => {
  await handleOfflineRequest('/auth/demo', { method: 'POST' });
  await handleOfflineRequest('/cash/open', { method: 'POST', body: { opening_balance: 100 } });
  await handleOfflineRequest('/cash/deposit', {
    method: 'POST',
    body: { amount: 25, reason: 'Cambio para caja' },
  });

  const movements = await handleOfflineRequest('/cash/movements');
  expect(movements).toHaveLength(2);
  expect(movements[0]).toMatchObject({ type: 'deposit', reason: 'Cambio para caja' });
  expect(Number.isFinite(Date.parse(movements[0].created_at))).toBe(true);
});
