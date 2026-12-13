const express = require('express');
const prisma = require('../db');
const { auth, attachTokenRotation } = require('./auth');

const router = express.Router();
router.use(attachTokenRotation);

const OPTIONAL_TICKET_FIELDS = [
  ['business_logo', 'ticket_show_logo', 'logo'],
  ['business_rfc', 'ticket_show_rfc', 'rfc'],
  ['business_address', 'ticket_show_address', 'address'],
  ['business_phone', 'ticket_show_phone', 'phone'],
  ['business_email', 'ticket_show_email', 'email'],
];

router.get('/', auth, async (req, res) => {
  try {
    const storeId = Number(req.user.storeId);
    if (!Number.isInteger(storeId) || storeId <= 0) return res.jsonError('Tienda no válida', 403);
    if (req.query.store_id && Number(req.query.store_id) !== storeId) return res.jsonError('Tienda no autorizada', 403);

    const [rows, store] = await Promise.all([
      prisma.storeSetting.findMany({ where: { store_id: storeId } }),
      prisma.store.findUnique({ where: { id: storeId }, select: { name: true } }),
    ]);
    const settings = Object.fromEntries(rows.map((row) => [row.key, row.value]));
    const businessName = String(settings.business_name || '').trim();
    const profile = {
      businessName: businessName && businessName !== 'Punto de Venta' ? businessName : (store?.name || 'Punto de Venta'),
      subtitle: String(settings.ticket_subtitle || '').trim(),
      footer: String(settings.ticket_footer || '').trim(),
      width: settings.ticket_width === '58' ? 58 : 80,
    };

    for (const [valueKey, flagKey, outputKey] of OPTIONAL_TICKET_FIELDS) {
      profile[outputKey] = settings[flagKey] === '1' ? String(settings[valueKey] || '').trim() : '';
    }

    res.jsonResponse(profile);
  } catch (error) {
    console.error(error);
    res.jsonError('Error al obtener el perfil del negocio', 500);
  }
});

module.exports = router;
