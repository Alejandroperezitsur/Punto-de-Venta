const prisma = require('../db');

async function idempotency(req, res, next) {
  const key = req.headers['x-idempotency-key'];
  if (!key) return next();

  try {
    const existing = await prisma.sale.findFirst({
      where: { idempotency_key: key, store_id: req.user.storeId },
      select: { id: true, total: true, created_at: true }
    });

    if (existing) {
      return res.jsonResponse({
        id: existing.id,
        total: existing.total,
        created_at: existing.created_at,
        idempotent: true
      }, { status: 200 });
    }

    req.idempotencyKey = key;
    next();
  } catch (e) {
    next(e);
  }
}

module.exports = { idempotency };
