import 'fake-indexeddb/auto';
import { webcrypto } from 'node:crypto';
import { beforeEach, expect, it, vi } from 'vitest';
import { getDB } from '../src/lib/db';
import { DEMO_ACCOUNTS } from '../src/lib/demoAccounts';
import { handleOfflineRequest } from '../src/lib/offlineDB';

vi.mock('../src/utils/env', () => ({ isStaticEnv: true }));

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('crypto', webcrypto);
});

it('opens a demo session and records an idempotent mixed-payment ticket offline', async () => {
  const login = await handleOfflineRequest('/auth/demo', { method: 'POST' });
  expect(login.user).toMatchObject({ username: 'cajero', role: 'cajero' });

  await handleOfflineRequest('/cash/open', { method: 'POST', body: { opening_balance: 100 } });
  const storage = await getDB();
  const product = await storage.get('products', 'prod-1');
  const payments = [{ method: 'cash', amount: 10 }, { method: 'card', amount: 25 }];
  const options = {
    method: 'POST',
    headers: { 'X-Idempotency-Key': 'demo-ticket' },
    body: {
      items: [{ product_id: 'prod-1', quantity: 1 }],
      payment_method: 'mixed',
      payments,
    },
  };

  const [first, replay] = await Promise.all([
    handleOfflineRequest('/sales', options),
    handleOfflineRequest('/sales', options),
  ]);
  expect(replay.id).toBe(first.id);
  expect(first.payments).toEqual(payments);
  expect(first.totals).toMatchObject({ total: 35, subtotal: 35, tax: 4.83, taxIncluded: true });
  await expect(handleOfflineRequest('/sales', { ...options, headers: {}, body: { ...options.body, payments: [{ method: 'cash', amount: 99 }] } })).rejects.toThrow(/suma de los pagos/);
  expect(await storage.get('products', 'prod-1')).toMatchObject({ stock: Number(product?.stock) - 1 });
  expect((await handleOfflineRequest('/sales')).data).toHaveLength(1);

  const cashMovements = await handleOfflineRequest('/cash/movements');
  expect(cashMovements.filter((movement: { type: string }) => movement.type === 'sale'))
    .toMatchObject([{ amount: 10 }]);
  const status = await handleOfflineRequest('/cash/status');
  expect(status.summary.expected).toBe(110);
  const closed = await handleOfflineRequest('/cash/close', { method: 'POST', body: { counted_cash: 110 } });
  expect(closed).toMatchObject({ expected_cash: 110, counted_cash: 110, difference: 0 });
});

it('migrates legacy demo credentials and only lets the signed-in administrator change the password', async () => {
  const key = 'pos_offline_users_v1';
  localStorage.setItem(key, JSON.stringify([
    { id: 1, username: 'cajero', passwordHash: 'cajero123', role: 'cajero', active: 1 },
    { id: 0, username: 'admin', passwordHash: 'admin123', role: 'admin', active: 1 },
  ]));
  const post = (path: string, body?: Record<string, string>) => handleOfflineRequest(path, { method: 'POST', body });
  const adminSession = await post('/auth/demo', { role: 'admin' });
  localStorage.setItem('user', JSON.stringify(adminSession.user));
  localStorage.setItem('token', adminSession.token);
  expect(localStorage.getItem(key)).not.toContain('cajero123');
  expect(localStorage.getItem(key)).not.toContain('admin123');
  await expect(post('/auth/login', { username: 'admin', password: 'admin123' })).rejects.toThrow();
  const adminPassword = DEMO_ACCOUNTS.find(account => account.role === 'admin')!.password;
  await post('/auth/password', { currentPassword: adminPassword, newPassword: 'admin-demo-2030' });
  const cashierSession = await post('/auth/demo', { role: 'cajero' });
  localStorage.setItem('user', JSON.stringify(cashierSession.user));
  localStorage.setItem('token', cashierSession.token);
  await expect(post('/auth/password', { currentPassword: 'cajero123', newPassword: 'caja-demo-2030' }))
    .rejects.toThrow(/administrador/);
  await expect(post('/auth/login', { username: 'admin-demo', password: 'admin-demo-2030' }))
    .resolves.toHaveProperty('user.role', 'admin');
  // Quick-entry buttons are intentional for the fictional, local-only role demo.
  await expect(post('/auth/demo')).resolves.toHaveProperty('user.role', 'cajero');
  await post('/auth/demo/reset');
  await expect(post('/auth/demo')).resolves.toHaveProperty('user.role', 'cajero');
}, 60_000);
