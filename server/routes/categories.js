const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { auth, attachTokenRotation } = require('./auth');
const { requirePermission, PERMISSIONS } = require('../middleware/permissions');

router.use(attachTokenRotation);

function parseParentId(value) {
  if (value === undefined || value === null || value === '') return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : Number.NaN;
}

function validName(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 64;
}

async function parentBelongsToStore(parentId, storeId) {
  if (parentId === null) return true;
  if (!Number.isInteger(parentId)) return false;
  return Boolean(await prisma.category.findFirst({
    where: { id: parentId, store_id: storeId },
    select: { id: true },
  }));
}

router.get('/', auth, requirePermission(PERMISSIONS.PRODUCTS_VIEW), async (req, res) => {
  try {
    const categories = await prisma.category.findMany({
      where: { store_id: req.user.storeId },
      orderBy: { name: 'asc' },
      include: { _count: { select: { products: true, children: true } } },
    });
    res.jsonResponse(categories);
  } catch (e) {
    console.error(e);
    res.jsonError('Error al obtener categorías', 500);
  }
});

router.post('/', auth, requirePermission(PERMISSIONS.PRODUCTS_CREATE), async (req, res) => {
  const { name, image_url } = req.body || {};
  const parentId = parseParentId(req.body?.parent_id);
  if (!validName(name)) return res.jsonError('El nombre de categoría es obligatorio y debe tener hasta 64 caracteres.', 400);
  if (!Number.isInteger(parentId) && parentId !== null) return res.jsonError('Categoría superior inválida.', 400);
  try {
    if (!await parentBelongsToStore(parentId, req.user.storeId)) return res.jsonError('La categoría superior no pertenece a este negocio.', 400);
    const category = await prisma.category.create({
      data: {
        store_id: req.user.storeId,
        name: name.trim(),
        parent_id: parentId,
        image_url: typeof image_url === 'string' && image_url.trim() ? image_url.trim() : null,
      },
      include: { _count: { select: { products: true, children: true } } },
    });
    res.jsonResponse(category, { status: 201 });
  } catch (e) {
    if (e.code === 'P2002') return res.jsonError('Ya existe una categoría con ese nombre en este negocio.', 409);
    console.error(e);
    res.jsonError('Error al crear categoría', 500);
  }
});

router.put('/:id', auth, requirePermission(PERMISSIONS.PRODUCTS_EDIT), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.jsonError('ID inválido.', 400);
  const { name, image_url } = req.body || {};
  const parentRequested = Object.hasOwn(req.body || {}, 'parent_id');
  const parentId = parentRequested ? parseParentId(req.body.parent_id) : undefined;
  if (name !== undefined && !validName(name)) return res.jsonError('El nombre debe tener hasta 64 caracteres.', 400);
  if (parentRequested && !Number.isInteger(parentId) && parentId !== null) return res.jsonError('Categoría superior inválida.', 400);

  try {
    const current = await prisma.category.findFirst({ where: { id, store_id: req.user.storeId } });
    if (!current) return res.jsonError('Categoría no encontrada.', 404);
    if (parentRequested) {
      if (parentId === id) return res.jsonError('Una categoría no puede ser superior de sí misma.', 400);
      if (!await parentBelongsToStore(parentId, req.user.storeId)) return res.jsonError('La categoría superior no pertenece a este negocio.', 400);
      const categories = await prisma.category.findMany({ where: { store_id: req.user.storeId }, select: { id: true, parent_id: true } });
      const parentById = new Map(categories.map(item => [item.id, item.parent_id]));
      let ancestorId = parentId;
      while (ancestorId !== null && ancestorId !== undefined) {
        if (ancestorId === id) return res.jsonError('La categoría superior crearía un ciclo.', 400);
        ancestorId = parentById.get(ancestorId) ?? null;
      }
    }

    const updated = await prisma.category.update({
      where: { id },
      data: {
        name: name !== undefined ? name.trim() : undefined,
        parent_id: parentRequested ? parentId : undefined,
        image_url: image_url !== undefined ? (image_url || null) : undefined,
      },
      include: { _count: { select: { products: true, children: true } } },
    });
    res.jsonResponse(updated);
  } catch (e) {
    if (e.code === 'P2002') return res.jsonError('Ya existe una categoría con ese nombre en este negocio.', 409);
    console.error(e);
    res.jsonError('Error al actualizar categoría', 500);
  }
});

router.delete('/:id', auth, requirePermission(PERMISSIONS.PRODUCTS_DELETE), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.jsonError('ID inválido.', 400);
  try {
    const current = await prisma.category.findFirst({
      where: { id, store_id: req.user.storeId },
      include: { _count: { select: { products: true, children: true } } },
    });
    if (!current) return res.jsonError('Categoría no encontrada.', 404);
    if (current._count.products > 0 || current._count.children > 0) {
      return res.jsonError('No se puede eliminar: mueve primero sus productos y subcategorías.', 409);
    }
    await prisma.category.delete({ where: { id } });
    res.jsonResponse({ ok: true });
  } catch (e) {
    console.error(e);
    res.jsonError('Error al eliminar categoría', 500);
  }
});

module.exports = router;
