import 'fake-indexeddb/auto';
import { webcrypto } from 'node:crypto';
import { beforeEach, expect, it, vi } from 'vitest';
import { DEMO_SETTINGS_KEY } from '../src/lib/saleTotals';
import { handleOfflineRequest } from '../src/lib/offlineDB';

vi.mock('../src/utils/env', () => ({ isStaticEnv: true }));

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('crypto', webcrypto);
});

it('keeps customer purchases and visit rewards idempotent through a discounted redemption', async () => {
  await handleOfflineRequest('/auth/demo', { method: 'POST' });
  localStorage.setItem(DEMO_SETTINGS_KEY, JSON.stringify({
    loyalty_enabled: '1',
    loyalty_threshold: '5',
    loyalty_reward_type: 'percent',
    loyalty_reward_value: '10',
    business_name: 'Café Norte',
    business_phone: '555 010 0000',
    ticket_show_phone: '0',
    tax_included: '1',
    tax_rate: '0.16',
  }));

  for (let index = 1; index <= 5; index += 1) {
    await handleOfflineRequest('/sales', {
      method: 'POST',
      headers: { 'X-Idempotency-Key': `visit-${index}` },
      body: {
        customer_id: 'cust-1',
        items: [{ product_id: 'prod-1', quantity: 1 }],
        payment_method: 'cash',
        payments: [{ method: 'cash', amount: 35 }],
      },
    });
  }

  const before = await handleOfflineRequest('/customers/cust-1');
  expect(before).toMatchObject({ total_purchases: 5, total_spent: 175, loyalty_stamps: 5, rewards_available: 1 });
  const firstSale = (await handleOfflineRequest('/sales', { method: 'GET' })).data[0];
  expect(firstSale.business_profile).toMatchObject({ businessName: 'Café Norte', phone: '' });

  const redemptionOptions = {
    method: 'POST',
    headers: { 'X-Idempotency-Key': 'visit-redeem-6' },
    body: {
      customer_id: 'cust-1',
      items: [{ product_id: 'prod-1', quantity: 1 }],
      payment_method: 'cash',
      redeem_loyalty: true,
      payments: [{ method: 'cash', amount: 31.5 }],
    },
  };
  const first = await handleOfflineRequest('/sales', redemptionOptions);
  const retry = await handleOfflineRequest('/sales', redemptionOptions);
  expect(first.id).toBe(retry.id);
  expect(first).toMatchObject({ loyalty_discount: 3.5, loyalty_stamp_delta: -4, total: 31.5, loyalty_stamps: 1 });

  const after = await handleOfflineRequest('/customers/cust-1');
  expect(after).toMatchObject({ total_purchases: 6, total_spent: 206.5, loyalty_stamps: 1, rewards_available: 0 });

  localStorage.setItem(DEMO_SETTINGS_KEY, JSON.stringify({ business_name: 'Café Centro', ticket_show_phone: '1', business_phone: '555 222 3333' }));
  const history = await handleOfflineRequest('/sales', { method: 'GET' });
  expect(history.data.find((sale: { id: string }) => sale.id === firstSale.id).business_profile)
    .toMatchObject({ businessName: 'Café Norte', phone: '' });
});

it('does not award a visit for a sale made on credit', async () => {
  await handleOfflineRequest('/auth/demo', { method: 'POST' });
  localStorage.setItem(DEMO_SETTINGS_KEY, JSON.stringify({ loyalty_enabled: '1', loyalty_threshold: '5', loyalty_reward_type: 'fixed', loyalty_reward_value: '20' }));
  await handleOfflineRequest('/sales', {
    method: 'POST',
    headers: { 'X-Idempotency-Key': 'credit-sale' },
    body: {
      customer_id: 'cust-2',
      items: [{ product_id: 'prod-1', quantity: 1 }],
      payment_method: 'credit',
      payments: [{ method: 'credit', amount: 35 }],
    },
  });
  expect(await handleOfflineRequest('/customers/cust-2')).toMatchObject({ total_purchases: 1, loyalty_stamps: 0 });
});

it('rejects a reward redemption when the selected customer has not earned one', async () => {
  await handleOfflineRequest('/auth/demo', { method: 'POST' });
  localStorage.setItem(DEMO_SETTINGS_KEY, JSON.stringify({ loyalty_enabled: '1', loyalty_threshold: '5', loyalty_reward_type: 'fixed', loyalty_reward_value: '20' }));
  await expect(handleOfflineRequest('/sales', {
    method: 'POST',
    headers: { 'X-Idempotency-Key': 'not-earned' },
    body: {
      customer_id: 'cust-1',
      items: [{ product_id: 'prod-1', quantity: 1 }],
      payment_method: 'cash',
      redeem_loyalty: true,
      payments: [{ method: 'cash', amount: 15 }],
    },
  })).rejects.toThrow(/no está disponible/);
});
