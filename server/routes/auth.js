const express = require('express');
const router = express.Router();
const prisma = require('../db');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const { JWT_SECRET } = require('../config');
const { requirePermission, PERMISSIONS } = require('../middleware/permissions');

// Helper to get active store for user
const getActiveStore = async (userId, storeId) => {
  const where = { user_id: userId };
  if (storeId) where.store_id = parseInt(storeId);

  // Find user associations
  const userStores = await prisma.userStore.findMany({
    where: { user_id: userId },
    include: { store: true }
  });

  if (userStores.length === 0) return null;

  // If storeId requested, verify access
  if (storeId) {
    return userStores.find(us => us.store_id === parseInt(storeId)) || null;
  }

  // Default to first store if only one exists
  // SaaS: If multiple, frontend should handle selection, but here we can default to first
  // For now, return first. Ideally strict SaaS requires selection.
  return userStores[0];
};

function validPassword(password) {
  return typeof password === 'string' && password.length >= 10 && Buffer.byteLength(password) <= 72;
}

const passwordLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiados intentos. Inténtalo de nuevo en unos minutos.' }
});

router.post('/password', passwordLimit, async (req, res, next) => {
  try {
    const { username, password, newPassword } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string' || !validPassword(newPassword)) {
      return res.jsonError('La contraseña nueva debe tener 10 caracteres como mínimo y 72 bytes como máximo', 400);
    }
    const user = await prisma.user.findUnique({ where: { username: username.trim() } });
    if (!user?.active || !await bcrypt.compare(password, user.password_hash)) {
      return res.jsonError('Credenciales inválidas', 401);
    }
    const password_hash = await bcrypt.hash(newPassword, 12);
    const changed = await prisma.$transaction(async tx => {
      const result = await tx.user.updateMany({
        where: { id: user.id, password_hash: user.password_hash, active: 1 }, data: { password_hash }
      });
      if (result.count !== 1) return false;
      await tx.session.updateMany({ where: { user_id: user.id }, data: { revoked: true } });
      return true;
    });
    if (!changed) return res.jsonError('La cuenta cambió durante la operación. Vuelve a iniciar sesión.', 409);
    res.jsonResponse({ ok: true });
  } catch (error) {
    next(error);
  }
});

router.post('/login', async (req, res) => {
  try {
    const { username, password, storeId } = req.body || {};

    const user = await prisma.user.findUnique({
      where: { username }
    });

    if (!user) return res.jsonError('Credenciales inválidas', 401);
    if (user.active === 0) return res.jsonError('Usuario desactivado', 401);

    const ok = await bcrypt.compare(password || '', user.password_hash);
    if (!ok) return res.jsonError('Credenciales inválidas', 401);

    // Multi-tenant check
    const userStores = await prisma.userStore.findMany({
      where: { user_id: user.id },
      include: { store: true }
    });

    const activeStores = userStores.filter(membership => membership.store.active);
    if (activeStores.length === 0) {
      return res.jsonError('Usuario no asignado a ninguna tienda', 403);
    }

    let selectedStore = null;

    // If storeId provided, use it
    if (storeId) {
      selectedStore = activeStores.find(us => us.store_id === parseInt(storeId));
      if (!selectedStore) return res.jsonError('Acceso denegado a esta tienda', 403);
    } else if (activeStores.length === 1) {
      selectedStore = activeStores[0];
    } else {
      // Multiple stores: Return list for selection
      return res.jsonResponse({
        requireStoreSelection: true,
        stores: activeStores.map(us => ({
          id: us.store.id,
          name: us.store.name,
          role: us.role
        })),
        tempToken: jwt.sign({ uid: user.id, partial: true }, JWT_SECRET, { expiresIn: '5m' })
      });
    }

    // Update last login
    await prisma.user.update({
      where: { id: user.id },
      data: { last_login: new Date() }
    });

    const jti = crypto.randomUUID();
    await prisma.session.create({
      data: {
        jti,
        user_id: user.id,
        store_id: selectedStore.store_id,
        device_fingerprint: req.headers['x-device-fingerprint'] || null,
        ip_address: req.ip,
        last_activity: new Date(),
      }
    });

    const token = jwt.sign({
      uid: user.id,
      storeId: selectedStore.store_id,
      role: selectedStore.role,
      username: user.username,
      is_super_admin: user.is_super_admin,
      jti
    }, JWT_SECRET, { expiresIn: '12h' });

    res.jsonResponse({
      token,
      user: {
        id: user.id,
        username: user.username,
        role: selectedStore.role,
        storeId: selectedStore.store_id,
        storeName: selectedStore.store.name,
        is_super_admin: user.is_super_admin // Added
      }
    });

  } catch (error) {
    console.error(error);
    res.jsonError('Error al iniciar sesión', 500);
  }
});

// Select store with partial token
router.post('/select-store', async (req, res) => {
  try {
    const { storeId, tempToken } = req.body;
    if (!tempToken) return res.jsonError('Token requerido', 400);

    let payload;
    try {
      payload = jwt.verify(tempToken, JWT_SECRET);
    } catch {
      return res.jsonError('Token inválido o expirado', 401);
    }

    if (!payload.partial) return res.jsonError('Token inválido', 401);

    const userStore = await prisma.userStore.findUnique({
      where: {
        user_id_store_id: {
          user_id: payload.uid,
          store_id: parseInt(storeId)
        }
      },
      include: { store: true, user: true }
    });

    if (!userStore?.user.active || !userStore.store.active) return res.jsonError('Acceso denegado', 403);

    const jti = crypto.randomUUID();
    await prisma.session.create({
      data: {
        jti,
        user_id: payload.uid,
        store_id: userStore.store_id,
        device_fingerprint: req.headers['x-device-fingerprint'] || null,
        ip_address: req.ip,
        last_activity: new Date(),
      }
    });

    const token = jwt.sign({
      uid: payload.uid,
      storeId: userStore.store_id,
      role: userStore.role,
      username: userStore.user.username,
      is_super_admin: userStore.user.is_super_admin,
      jti
    }, JWT_SECRET, { expiresIn: '12h' });

    res.jsonResponse({
      token,
      user: {
        id: payload.uid,
        username: userStore.user.username,
        role: userStore.role,
        storeId: userStore.store_id,
        storeName: userStore.store.name,
        is_super_admin: userStore.user.is_super_admin // Added
      }
    });

  } catch (error) {
    console.error(error);
    res.jsonError('Error al seleccionar tienda', 500);
  }
});

async function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const m = h.match(/^Bearer\s+(.*)$/);
  if (!m) return res.jsonError('No autenticado', 401);
  try {
    req.user = jwt.verify(m[1], JWT_SECRET);
    const { uid, storeId, jti } = req.user;
    if (!uid || !storeId || !jti || req.user.partial) return res.jsonError('Token inválido', 401);
    const [session, membership] = await Promise.all([
      prisma.session.findUnique({ where: { jti } }),
      prisma.userStore.findUnique({
        where: { user_id_store_id: { user_id: uid, store_id: storeId } },
        include: { user: true, store: true }
      })
    ]);
    if (!session || session.revoked || session.user_id !== uid || session.store_id !== storeId ||
        !membership?.user.active || !membership.store.active || membership.role !== req.user.role) {
      return res.jsonError('Sesión revocada', 401);
    }
    req.user.is_super_admin = membership.user.is_super_admin;
    next();
  } catch (e) {
    if (e.name === 'TokenExpiredError') {
      return res.jsonError('Sesión expirada', 401);
    }
    res.jsonError('Token inválido', 401);
  }
}

// Middleware placed AFTER routes to rotate JWT on every response
function attachTokenRotation(req, res, next) {
  if (!req.user || !req.user.jti) return next();
  const originalJson = res.json.bind(res);
  res.json = function (body) {
    const newToken = jwt.sign(
      { uid: req.user.uid, storeId: req.user.storeId, role: req.user.role, username: req.user.username, is_super_admin: req.user.is_super_admin, jti: req.user.jti },
      JWT_SECRET,
      { expiresIn: '12h' }
    );
    res.setHeader('X-New-Token', newToken);
    return originalJson(body);
  };
  next();
}

function optionalAuth(req, res, next) {
  const h = req.headers.authorization || '';
  const m = h.match(/^Bearer\s+(.*)$/);
  if (!m) return next();
  try {
    req.user = jwt.verify(m[1], JWT_SECRET);
    next();
  } catch (e) {
    if (e.name === 'TokenExpiredError') {
      return res.jsonError('Sesión expirada', 401);
    }
    res.jsonError('Token inválido', 401);
  }
}

function requireSuperAdmin(req, res, next) {
  if (!req.user || !req.user.is_super_admin) {
    return res.jsonError('Requiere privilegios de Super Admin', 403);
  }
  next();
}

// User Management Endpoints
router.get('/users', auth, requirePermission(PERMISSIONS.USERS_VIEW), async (req, res) => {
  try {
    const userStores = await prisma.userStore.findMany({
      where: { store_id: req.user.storeId },
      include: { user: true }
    });

    const users = userStores.map(us => ({
      id: us.user.id,
      username: us.user.username,
      role: us.role,
      active: us.user.active,
      created_at: us.user.created_at,
      last_login: us.user.last_login
    }));

    res.jsonResponse(users);
  } catch (e) {
    console.error(e);
    res.jsonError('Error al obtener usuarios', 500);
  }
});

router.post('/users', auth, requirePermission(PERMISSIONS.USERS_CREATE), async (req, res) => {
  const { username, password, role = 'cajero' } = req.body || {};
  if (typeof username !== 'string' || !username.trim() || !validPassword(password)) return res.jsonError('Usuario o contraseña inválidos', 400);
  if (!['admin', 'supervisor', 'cajero'].includes(role)) return res.jsonError('Rol inválido', 400);

  try {
    const hash = await bcrypt.hash(password, 12);

    // Check if user exists globally
    let user = await prisma.user.findUnique({ where: { username } });

    if (user) {
      // Check if already in this store
      const existingLink = await prisma.userStore.findUnique({
        where: { user_id_store_id: { user_id: user.id, store_id: req.user.storeId } }
      });
      if (existingLink) return res.jsonError('El usuario ya existe en esta tienda', 400);

      // Link existing user
      await prisma.userStore.create({
        data: {
          user_id: user.id,
          store_id: req.user.storeId,
          role
        }
      });
    } else {
      // Create new user and link
      user = await prisma.user.create({
        data: {
          username,
          password_hash: hash,
          active: 1,
          stores: {
            create: {
              store_id: req.user.storeId,
              role
            }
          }
        }
      });
    }

    // Audit
    await prisma.audit.create({
      data: {
        store_id: req.user.storeId,
        event: 'user_create',
        user_id: req.user.uid,
        ref_type: 'user',
        ref_id: user.id,
        data: JSON.stringify({ username, role })
      }
    });

    res.jsonResponse({ id: user.id, username, role }, { status: 201 });
  } catch (e) {
    console.error(e);
    res.jsonError('Error al crear usuario', 500);
  }
});

router.put('/users/:id', auth, requirePermission(PERMISSIONS.USERS_EDIT), async (req, res) => {
  const { id } = req.params;
  const { role, password, active } = req.body || {};
  const userId = parseInt(id);

  // Verify user exists in this store
  const userStore = await prisma.userStore.findUnique({
    where: { user_id_store_id: { user_id: userId, store_id: req.user.storeId } }
  });

  if (!userStore) return res.jsonError('Usuario no encontrado', 404);

  if (role !== undefined && !['admin', 'supervisor', 'cajero'].includes(role)) {
    return res.jsonError('Rol inválido', 400);
  }
  if (active !== undefined && typeof active !== 'boolean' && active !== 0 && active !== 1) {
    return res.jsonError('Estado inválido', 400);
  }
  if (password !== undefined && !validPassword(password)) return res.jsonError('Contraseña inválida', 400);
  if (userId === req.user.uid && ((role && role !== req.user.role) || active === 0 || active === false)) {
    return res.jsonError('No puedes quitar tus propios permisos', 400);
  }

  try {
    const changingAccount = password !== undefined || active !== undefined;
    const userUpdates = {};
    if (password !== undefined) userUpdates.password_hash = await bcrypt.hash(password, 12);
    if (active !== undefined) userUpdates.active = active ? 1 : 0;
    const updated = await prisma.$transaction(async tx => {
      if (changingAccount && !req.user.is_super_admin) {
        const shared = await tx.userStore.count({ where: { user_id: userId, store_id: { not: req.user.storeId } } });
        const person = await tx.user.findUnique({ where: { id: userId } });
        if (shared || person?.is_super_admin) return false;
      }
      if (role && role !== userStore.role) {
        await tx.userStore.update({ where: { id: userStore.id }, data: { role } });
      }
      if (changingAccount) await tx.user.update({ where: { id: userId }, data: userUpdates });
      if (changingAccount || (role && role !== userStore.role)) {
        const where = changingAccount ? { user_id: userId } : { user_id: userId, store_id: req.user.storeId };
        await tx.session.updateMany({ where, data: { revoked: true } });
      }
      return true;
    });
    if (!updated) return res.jsonError('La cuenta compartida debe gestionar sus credenciales directamente', 403);

    await prisma.audit.create({
      data: {
        store_id: req.user.storeId,
        event: 'user_update',
        user_id: req.user.uid,
        ref_type: 'user',
        ref_id: userId,
        data: JSON.stringify({ role, active })
      }
    });

    res.jsonResponse({ ok: true });
  } catch (e) {
    console.error(e);
    res.jsonError('Error al actualizar usuario', 500);
  }
});

router.delete('/users/:id', auth, requirePermission(PERMISSIONS.USERS_DELETE), async (req, res) => {
  const { id } = req.params;
  const userId = parseInt(id);

  if (userId === req.user.uid) return res.jsonError('No puedes eliminar tu propia cuenta', 400);

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (user && user.username === 'admin') return res.jsonError('No se puede eliminar el super admin', 400);

  try {
    // Unlink from store
    await prisma.userStore.deleteMany({
      where: { user_id: userId, store_id: req.user.storeId }
    });

    // Check if has other stores
    const remaining = await prisma.userStore.count({ where: { user_id: userId } });
    if (remaining === 0) {
      // Delete user globally (optional, maybe keep?)
      // If we delete user, we lose audit logs linked to user_id (unless set null).
      // Schema: audits.user_id -> User(id).
      // Let's keep user inactive or delete?
      // "Partiendo del estado actual" -> deleted.
      // await prisma.user.delete({ where: { id: userId } });
    }

    await prisma.audit.create({
      data: {
        store_id: req.user.storeId,
        event: 'user_delete',
        user_id: req.user.uid,
        ref_type: 'user',
        ref_id: userId,
        data: JSON.stringify({ username: user?.username })
      }
    });

    res.jsonResponse({ ok: true });
  } catch (e) {
    console.error(e);
    res.jsonError('Error al eliminar usuario', 500);
  }
});

module.exports = { router, auth, attachTokenRotation, optionalAuth, requireSuperAdmin };
