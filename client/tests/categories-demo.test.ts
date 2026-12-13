import 'fake-indexeddb/auto';
import { webcrypto } from 'node:crypto';
import { beforeEach, expect, it, vi } from 'vitest';
import { getDB } from '../src/lib/db';
import { handleOfflineRequest } from '../src/lib/offlineDB';

vi.mock('../src/utils/env', () => ({ isStaticEnv: true }));

beforeEach(async () => {
  localStorage.clear();
  vi.stubGlobal('crypto', webcrypto);
  const db = await getDB();
  const transaction = db.transaction(Array.from(db.objectStoreNames), 'readwrite');
  await Promise.all(Array.from(db.objectStoreNames, store => transaction.objectStore(store).clear()));
  await transaction.done;
});

async function enterAs(role: 'admin' | 'cajero') {
  const session = await handleOfflineRequest('/auth/demo', { method: 'POST', body: { role } });
  localStorage.setItem('user', JSON.stringify(session.user));
}

it('creates unique categories, protects assigned categories and applies role permissions', async () => {
  await enterAs('admin');
  const category = await handleOfflineRequest('/categories', {
    method: 'POST', body: { name: 'Bebidas frías' },
  });
  await expect(handleOfflineRequest('/categories', {
    method: 'POST', body: { name: ' bebidas FRÍAS ' },
  })).rejects.toThrow('Ya existe una categoría');

  const child = await handleOfflineRequest('/categories', {
    method: 'POST', body: { name: 'Limonadas', parent_id: category.id },
  });
  expect(child.parent_id).toBe(category.id);
  await handleOfflineRequest(`/categories/${child.id}`, { method: 'DELETE' });

  const db = await getDB();
  const products = await db.getAll('products') as Array<Record<string, unknown>>;
  expect(products.length).toBeGreaterThan(0);
  await db.put('products', { ...products[0], category_id: category.id });
  const categories = await handleOfflineRequest('/categories') as Array<{ id: number; _count: { products: number } }>;
  expect(categories.find(item => item.id === category.id)?._count.products).toBe(1);
  await expect(handleOfflineRequest(`/categories/${category.id}`, { method: 'DELETE' })).rejects.toThrow('Mueve primero');

  await enterAs('cajero');
  await expect(handleOfflineRequest('/categories', { method: 'POST', body: { name: 'Restringida' } }))
    .rejects.toThrow('No tienes permiso');
});
