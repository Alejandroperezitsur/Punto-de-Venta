const express = require('express');
const prisma = require('../db');
const { auth, attachTokenRotation } = require('./auth');
const { requirePermission, PERMISSIONS } = require('../middleware/permissions');

const router = express.Router();
router.use(attachTokenRotation);

router.get('/program', auth, requirePermission(PERMISSIONS.CUSTOMERS_VIEW), async (req, res) => {
  try {
    const storeId = Number(req.user.storeId);
    const rows = await prisma.storeSetting.findMany({
      where: { store_id: storeId, key: { in: ['loyalty_enabled', 'loyalty_threshold', 'loyalty_reward_type', 'loyalty_reward_value'] } },
    });
    const settings = Object.fromEntries(rows.map((row) => [row.key, row.value]));
    const threshold = [5, 10, 15].includes(Number(settings.loyalty_threshold)) ? Number(settings.loyalty_threshold) : 10;
    const rewardType = settings.loyalty_reward_type === 'fixed' ? 'fixed' : 'percent';
    const rewardValue = Number(settings.loyalty_reward_value);
    const validReward = Number.isFinite(rewardValue) && rewardValue > 0 && (rewardType !== 'percent' || rewardValue <= 100);
    res.jsonResponse({
      enabled: settings.loyalty_enabled === '1' && validReward,
      threshold,
      rewardType,
      rewardValue: validReward ? rewardValue : 0,
    });
  } catch (error) {
    console.error(error);
    res.jsonError('No se pudo obtener el programa de visitas', 500);
  }
});

module.exports = router;
