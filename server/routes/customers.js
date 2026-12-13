const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { customersCreateRules, customersUpdateRules } = require('../validators/customersValidator');
const { validationResult } = require('express-validator');
const { auth, attachTokenRotation } = require('./auth');
const { requirePermission, PERMISSIONS } = require('../middleware/permissions');
router.use(attachTokenRotation);

router.get('/', auth, requirePermission(PERMISSIONS.CUSTOMERS_VIEW), async (req, res) => {
  try {
    const q = String(req.query.q || req.query.search || '').trim();
    const where = { store_id: req.user.storeId };

    if (q) {
      where.OR = [
        { name: { contains: q } },
        { email: { contains: q } },
        { phone: { contains: q } }
      ];
    }

    // SQLite case-insensitive "contains" note:
    // By default in standard SQL "LIKE" is case-insensitive, but Prisma "contains" might not be depending on collation.
    // For now assuming standard behavior or acceptable limitations.
    const customers = await prisma.customer.findMany({
      where,
      orderBy: { id: 'desc' }
    });

    const customerIds = customers.map((customer) => customer.id);
    const [salesSummary, program] = await Promise.all([
      customerIds.length ? prisma.sale.groupBy({
        by: ['customer_id'],
        where: { store_id: req.user.storeId, customer_id: { in: customerIds } },
        _count: { _all: true },
        _sum: { total: true },
        _max: { created_at: true },
      }) : Promise.resolve([]),
      prisma.storeSetting.findMany({ where: { store_id: req.user.storeId, key: { in: ['loyalty_enabled', 'loyalty_threshold'] } } }),
    ]);
    const summaryByCustomer = new Map(salesSummary.map((summary) => [summary.customer_id, summary]));
    const settings = Object.fromEntries(program.map((row) => [row.key, row.value]));
    const threshold = [5, 10, 15].includes(Number(settings.loyalty_threshold)) ? Number(settings.loyalty_threshold) : 10;

    res.jsonResponse(customers.map((customer) => {
      const summary = summaryByCustomer.get(customer.id);
      return {
        ...customer,
        total_purchases: Number(summary?._count?._all || 0),
        total_spent: Number(summary?._sum?.total || 0),
        last_purchase: summary?._max?.created_at || null,
        loyalty_stamps: customer.loyalty_stamps || 0,
        rewards_available: settings.loyalty_enabled === '1' ? Math.floor((customer.loyalty_stamps || 0) / threshold) : 0,
      };
    }));
  } catch (e) {
    console.error(e);
    res.jsonError('Error al obtener clientes', 500);
  }
});

router.get('/:id', auth, requirePermission(PERMISSIONS.CUSTOMERS_VIEW), async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const customer = await prisma.customer.findFirst({
      where: { id, store_id: req.user.storeId }
    });

    if (!customer) return res.jsonError('No encontrado', 404);
    const where = { customer_id: id, store_id: req.user.storeId };
    const [summary, recentSales, settingRows] = await Promise.all([
      prisma.sale.aggregate({ where, _count: { _all: true }, _sum: { total: true }, _max: { created_at: true } }),
      prisma.sale.findMany({ where, orderBy: { created_at: 'desc' }, take: 20, include: { items: true, payments: true } }),
      prisma.storeSetting.findMany({ where: { store_id: req.user.storeId, key: { in: ['loyalty_enabled', 'loyalty_threshold'] } } }),
    ]);
    const settings = Object.fromEntries(settingRows.map((row) => [row.key, row.value]));
    const threshold = [5, 10, 15].includes(Number(settings.loyalty_threshold)) ? Number(settings.loyalty_threshold) : 10;
    res.jsonResponse({
      ...customer,
      total_purchases: Number(summary._count?._all || 0),
      total_spent: Number(summary._sum?.total || 0),
      last_purchase: summary._max?.created_at || null,
      rewards_available: settings.loyalty_enabled === '1' ? Math.floor((customer.loyalty_stamps || 0) / threshold) : 0,
      recent_sales: recentSales.map((sale) => ({
        id: sale.id,
        created_at: sale.created_at,
        total: Number(sale.total),
        discount: Number(sale.discount),
        loyalty_discount: Number(sale.loyalty_discount || 0),
        payment_method: sale.payment_method,
        items: sale.items.map((item) => ({ name: item.product_name || String(item.product_id), quantity: Number(item.quantity), unit_price: Number(item.unit_price), line_total: Number(item.line_total) })),
        payments: sale.payments.map((payment) => ({ method: payment.method, amount: Number(payment.amount) })),
      })),
    });
  } catch (e) {
    console.error(e);
    res.jsonError('Error al obtener cliente', 500);
  }
});

router.post('/', auth, requirePermission(PERMISSIONS.CUSTOMERS_CREATE), customersCreateRules, async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.jsonError(errors.array()[0].msg, 400);
  const { name, phone, email, rfc } = req.body;

  try {
    const customer = await prisma.customer.create({
      data: {
        store_id: req.user.storeId,
        name,
        phone: phone || null,
        email: email || null,
        rfc: rfc || null
      }
    });
    res.jsonResponse(customer, { status: 201 });
  } catch (e) {
    console.error(e);
    res.jsonError('Error al crear cliente', 400);
  }
});

router.put('/:id', auth, requirePermission(PERMISSIONS.CUSTOMERS_EDIT), customersUpdateRules, async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.jsonError(errors.array()[0].msg, 400);
  const { name, phone, email, rfc } = req.body;
  const id = parseInt(req.params.id);

  try {
    const current = await prisma.customer.findFirst({
      where: { id, store_id: req.user.storeId }
    });

    if (!current) return res.jsonError('No encontrado', 404);

    const updated = await prisma.customer.update({
      where: { id },
      data: {
        name: name ?? undefined,
        phone: phone !== undefined ? (phone || null) : undefined,
        email: email !== undefined ? (email || null) : undefined,
        rfc: rfc !== undefined ? (rfc || null) : undefined
      }
    });

    res.jsonResponse(updated);
  } catch (e) {
    console.error(e);
    res.jsonError('Error al actualizar cliente', 400);
  }
});

router.delete('/:id', auth, requirePermission(PERMISSIONS.CUSTOMERS_DELETE), async (req, res) => {
  const id = parseInt(req.params.id);
  try {
    const current = await prisma.customer.findFirst({ where: { id, store_id: req.user.storeId } });
    if (!current) return res.jsonError('No encontrado', 404);

    await prisma.customer.delete({ where: { id } });
    res.jsonResponse({ ok: true });
  } catch (e) {
    console.error(e);
    res.jsonError('Error al eliminar cliente', 500);
  }
});

module.exports = router;
