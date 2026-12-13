const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test, after } = require('node:test');
const Database = require('better-sqlite3');

const serverRoot = path.resolve(__dirname, '..');
const migrationRoot = path.join(serverRoot, 'prisma', 'migrations');
const tempRoot = path.join(serverRoot, '.tmp');
const tempDatabase = `pos-loyalty-test-${process.pid}-${Date.now()}.sqlite`;
fs.mkdirSync(tempRoot, { recursive: true });
const sqlitePath = path.join(tempRoot, tempDatabase);
process.env.DATABASE_URL = `file:../.tmp/${tempDatabase}`;

const sqlite = new Database(sqlitePath);
for (const migration of fs.readdirSync(migrationRoot).filter((entry) => fs.statSync(path.join(migrationRoot, entry)).isDirectory()).sort()) {
  sqlite.exec(fs.readFileSync(path.join(migrationRoot, migration, 'migration.sql'), 'utf8'));
}
sqlite.close();

const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const servicePrisma = require('../db');
const { createSale, deleteSaleWithReversal } = require('../services/salesService');

after(async () => {
  await servicePrisma.$disconnect();
  await prisma.$disconnect();
  if (fs.existsSync(sqlitePath)) fs.rmSync(sqlitePath);
});

test('awards and redeems visit rewards once, isolates customers, and snapshots the receipt profile', async () => {
  const store = await prisma.store.create({ data: { name: 'Tienda de prueba', reseller_id: null } });
  const otherStore = await prisma.store.create({ data: { name: 'Otra tienda', reseller_id: null } });
  const customer = await prisma.customer.create({ data: { store_id: store.id, name: 'Cliente de prueba' } });
  const otherCustomer = await prisma.customer.create({ data: { store_id: otherStore.id, name: 'Cliente de otra tienda' } });
  const product = await prisma.product.create({
    data: { store_id: store.id, name: 'Café de muestra', sku: `LOYALTY-${store.id}`, price: 35, stock: 30, active: 1, tax_rate: 0, tax_exempt: true },
  });
  const settings = {
    loyalty_enabled: '1',
    loyalty_threshold: '5',
    loyalty_reward_type: 'percent',
    loyalty_reward_value: '10',
    tax_rate: '0',
    business_name: 'Café Norte',
    business_phone: '555 010 0000',
    ticket_show_phone: '0',
    ticket_width: '58',
  };
  await prisma.storeSetting.createMany({
    data: Object.entries(settings).map(([key, value]) => ({ store_id: store.id, key, value })),
  });

  const sale = (key, { customerId = customer.id, redeem = false, amount = 35 } = {}) => createSale({
    customer_id: customerId,
    items: [{ product_id: product.id, quantity: 1, unit_price: 35 }],
    payment_method: 'cash',
    payments: [{ method: 'cash', amount }],
    redeem_loyalty: redeem,
    storeId: store.id,
    idempotencyKey: key,
  });

  for (let index = 1; index <= 5; index += 1) await sale(`loyalty-${store.id}-${index}`);
  assert.equal((await prisma.customer.findUnique({ where: { id: customer.id } })).loyalty_stamps, 5);

  await assert.rejects(sale(`wrong-store-${store.id}`, { customerId: otherCustomer.id }), /does not belong to this store|no pertenece a esta tienda/i);

  const creditSale = await createSale({
    customer_id: customer.id,
    items: [{ product_id: product.id, quantity: 1, unit_price: 35 }],
    payment_method: 'credit',
    payments: [{ method: 'credit', amount: 35 }],
    storeId: store.id,
    idempotencyKey: `credit-${store.id}`,
  });
  assert.equal(Number(creditSale.loyalty_stamps), 5);

  await assert.rejects(createSale({
    customer_id: customer.id,
    items: [{ product_id: product.id, quantity: 1, unit_price: 35 }],
    payment_method: 'mixed',
    payments: [{ method: 'cash', amount: 17.5 }, { method: 'credit', amount: 14 }],
    redeem_loyalty: true,
    storeId: store.id,
    idempotencyKey: `credit-redemption-${store.id}`,
  }), /requires a paid sale|requiere una venta pagada/i);
  assert.equal((await prisma.customer.findUnique({ where: { id: customer.id } })).loyalty_stamps, 5);

  const redeemed = await sale(`loyalty-${store.id}-redeem`, { redeem: true, amount: 31.5 });
  assert.equal(Number(redeemed.loyalty_discount), 3.5);
  assert.equal(Number(redeemed.total), 31.5);
  assert.equal((await prisma.customer.findUnique({ where: { id: customer.id } })).loyalty_stamps, 1);
  assert.deepEqual(JSON.parse(redeemed.receipt_profile), {
    businessName: 'Café Norte', subtitle: '', logo: '', rfc: '', address: '', phone: '', email: '', footer: '', width: 58,
  });

  await prisma.storeSetting.update({
    where: { store_id_key: { store_id: store.id, key: 'business_name' } },
    data: { value: 'Café Centro' },
  });
  const historicalSale = await prisma.sale.findUnique({ where: { id: redeemed.id } });
  assert.equal(JSON.parse(historicalSale.receipt_profile).businessName, 'Café Norte');

  const raceCustomer = await prisma.customer.create({ data: { store_id: store.id, name: 'Cliente concurrente' } });
  for (let index = 1; index <= 5; index += 1) {
    await sale(`race-stamp-${store.id}-${index}`, { customerId: raceCustomer.id });
  }
  const concurrentRedemptions = await Promise.allSettled([
    sale(`race-redeem-a-${store.id}`, { customerId: raceCustomer.id, redeem: true, amount: 31.5 }),
    sale(`race-redeem-b-${store.id}`, { customerId: raceCustomer.id, redeem: true, amount: 31.5 }),
  ]);
  assert.equal(concurrentRedemptions.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal((await prisma.customer.findUnique({ where: { id: raceCustomer.id } })).loyalty_stamps, 1);

  await deleteSaleWithReversal(redeemed.id, null, store.id);
  assert.equal((await prisma.customer.findUnique({ where: { id: customer.id } })).loyalty_stamps, 5);
});
