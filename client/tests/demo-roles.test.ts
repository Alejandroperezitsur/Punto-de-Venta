import 'fake-indexeddb/auto';
import { webcrypto } from 'node:crypto';
import { beforeEach, expect, it, vi } from 'vitest';
import { getDB } from '../src/lib/db';
import { DEMO_ACCOUNTS, DEMO_USERS_KEY } from '../src/lib/demoAccounts';
import { handleOfflineRequest } from '../src/lib/offlineDB';
import { ROLE_PERMISSIONS } from '../src/lib/rolePermissions.js';

vi.mock('../src/utils/env', () => ({ isStaticEnv: true }));

beforeEach(async () => {
  localStorage.clear();
  vi.stubGlobal('crypto', webcrypto);
  const db = await getDB();
  const stores = Array.from(db.objectStoreNames);
  const transaction = db.transaction(stores, 'readwrite');
  await Promise.all(stores.map(store => transaction.objectStore(store).clear()));
  await transaction.done;
});

const enterAs = async (role: 'admin' | 'supervisor' | 'cajero') => {
  const session = await handleOfflineRequest('/auth/demo', { method: 'POST', body: { role } });
  localStorage.setItem('user', JSON.stringify(session.user));
  localStorage.setItem('token', session.token);
  return session.user;
};

it('seeds three distinct roles with working credentials and correct access boundaries', async () => {
  expect(DEMO_ACCOUNTS.map(account => account.role)).toEqual(['admin', 'supervisor', 'cajero']);
  expect(Object.keys(ROLE_PERMISSIONS)).toEqual(['admin', 'supervisor', 'cajero']);

  const admin = await enterAs('admin');
  expect(admin).toMatchObject({ username: 'admin-demo', role: 'admin' });
  await expect(handleOfflineRequest('/settings')).resolves.toHaveProperty('business_name');

  const users = await handleOfflineRequest('/auth/users');
  expect(users).toHaveLength(3);
  expect(users.every((user: { is_demo_account: boolean }) => user.is_demo_account)).toBe(true);
  expect(users.map((user: { role: string }) => user.role).sort()).toEqual(['admin', 'cajero', 'supervisor']);
  await expect(handleOfflineRequest(`/auth/users/${admin.id}`, { method: 'DELETE' })).rejects.toThrow(/solo lectura/);

  await enterAs('supervisor');
  expect(ROLE_PERMISSIONS.supervisor).toContain('inventory:adjust');
  await expect(handleOfflineRequest('/settings')).rejects.toThrow(/permiso/);
  await expect(handleOfflineRequest('/auth/users')).rejects.toThrow(/administrador/);

  const cashier = await enterAs('cajero');
  expect(cashier).toMatchObject({ username: 'cajero', role: 'cajero' });
  expect(ROLE_PERMISSIONS.cajero).toContain('sales:create');
  expect(ROLE_PERMISSIONS.cajero).not.toContain('settings:view');
  await expect(handleOfflineRequest('/settings')).rejects.toThrow(/permiso/);
}, 60_000);

it('authenticates using the displayed credentials for administrator and supervisor', async () => {
  for (const account of DEMO_ACCOUNTS.filter(({ role }) => role !== 'cajero')) {
    const session = await handleOfflineRequest('/auth/login', {
      method: 'POST',
      body: { username: account.username, password: account.password },
    });
    expect(session.user).toMatchObject({ username: account.username, role: account.role });
  }
  const stored = localStorage.getItem(DEMO_USERS_KEY) || '';
  expect(stored).not.toContain('DemoAdminPOS2026!');
  expect(stored).not.toContain('DemoSupervisorPOS2026!');
}, 60_000);

it('repairs an inactive or misassigned built-in sample role without changing its password', async () => {
  const savedAdminPasswordHash = `v2:${'a'.repeat(32)}:${'b'.repeat(64)}`;
  localStorage.setItem(DEMO_USERS_KEY, JSON.stringify([
    { id: 7, username: 'admin-demo', passwordHash: savedAdminPasswordHash, role: 'supervisor', active: 0 },
  ]));

  const admin = await enterAs('admin');
  expect(admin).toMatchObject({ username: 'admin-demo', role: 'admin' });
  const users = JSON.parse(localStorage.getItem(DEMO_USERS_KEY) || '[]');
  expect(users.find((user: { username: string }) => user.username === 'admin-demo')).toMatchObject({
    passwordHash: savedAdminPasswordHash,
    role: 'admin',
    active: 1,
  });
}, 60_000);

it('preserves existing sample data and custom cashier password while adding the new roles', async () => {
  localStorage.setItem(DEMO_USERS_KEY, JSON.stringify([
    { id: 1, username: 'cajero', passwordHash: 'caja-personal-2030', role: 'cajero', active: 1 },
    { id: 0, username: 'admin', passwordHash: 'admin123', role: 'admin', active: 1 },
  ]));
  localStorage.setItem('pos_offline_settings_v1', JSON.stringify({ business_name: 'Tienda existente' }));
  localStorage.setItem('pos_offline_customers_v1', JSON.stringify([{ id: 'customer-1', name: 'Cliente existente' }]));

  await enterAs('admin');
  await expect(handleOfflineRequest('/auth/login', {
    method: 'POST', body: { username: 'admin', password: 'admin123' },
  })).rejects.toThrow();
  await expect(handleOfflineRequest('/auth/login', {
    method: 'POST', body: { username: 'cajero', password: 'caja-personal-2030' },
  })).resolves.toHaveProperty('user.role', 'cajero');
  await expect(handleOfflineRequest('/auth/login', {
    method: 'POST', body: { username: 'cajero', password: 'cajero123' },
  })).rejects.toThrow();

  expect(JSON.parse(localStorage.getItem('pos_offline_settings_v1') || '{}').business_name).toBe('Tienda existente');
  expect(JSON.parse(localStorage.getItem('pos_offline_customers_v1') || '[]')).toEqual([{ id: 'customer-1', name: 'Cliente existente' }]);
  const users = JSON.parse(localStorage.getItem(DEMO_USERS_KEY) || '[]');
  expect(users.find((user: { username: string }) => user.username === 'admin').active).toBe(0);
  expect(users.map((user: { username: string }) => user.username)).toEqual(expect.arrayContaining(['admin-demo', 'supervisor-demo', 'cajero']));
}, 60_000);
