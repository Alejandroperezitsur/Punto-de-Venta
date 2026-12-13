import { DEMO_SETTINGS_KEY as SETTINGS_KEY, calculateSaleTotals } from './saleTotals';
import { clearDemoReceipts } from './receipt';
import { getDB } from './db';
import { isStaticEnv } from '../utils/env';
import { normalizeCashMovements } from './cashMovements';
import { normalizeInventoryMovements } from './inventoryMovements';
import { ROLE_PERMISSIONS } from './rolePermissions.js';

// Interfaces y Claves de LocalStorage
import {
  DEMO_ACCOUNTS, DEMO_USERS_KEY, hashDemoPassword, isBuiltInDemoAccount, loadDemoUsers,
  validDemoRole, verifyDemoPassword, type DemoUser,
} from './demoAccounts';
const CUSTOMERS_KEY = 'pos_offline_customers_v1';
const CATEGORIES_KEY = 'pos_offline_categories_v1';
const CASH_SESSION_KEY = 'pos_offline_cash_session_v1';
const CASH_MOVEMENTS_KEY = 'pos_offline_cash_movements_v1';
const CASH_HISTORY_KEY = 'pos_offline_cash_history_v1';
const STORE_PROFILE_CACHE_PREFIX = 'pos_store_profile_cache_v1_';

function currentSettingsKey() {
  if (isStaticEnv) return SETTINGS_KEY;
  try {
    const user = JSON.parse(localStorage.getItem('user') || 'null');
    return user?.storeId ? `${SETTINGS_KEY}.store.${user.storeId}` : `${SETTINGS_KEY}.unscoped`;
  } catch {
    return `${SETTINGS_KEY}.unscoped`;
  }
}

export interface OfflineCustomer {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  rfc?: string;
  created_at?: string;
}

interface OfflineSaleRecord {
  id: string;
  customer_id?: string | number | null;
  total?: number;
  subtotal?: number;
  discount?: number;
  loyalty_discount?: number;
  loyalty_stamp_delta?: number;
  created_at?: string | Date;
  date?: string | Date;
  items?: Array<{ product_id?: string; name?: string; price?: number; quantity?: number }>;
  payments?: Array<{ method: string; amount: number }>;
  business_profile?: Record<string, unknown>;
  [key: string]: unknown;
}

interface OfflineProductRecord {
  id: string;
  name: string;
  price: number;
  stock: number;
  active?: number;
  deleted_at?: string;
  [key: string]: unknown;
}

interface OfflinePaymentRecord {
  method: string;
  amount: number;
}

function offlineReceiptProfile(settings: Record<string, string>): Record<string, unknown> {
  return {
    businessName: String(settings.business_name || '').trim() || (isStaticEnv ? 'Cafetería de muestra' : 'Mi negocio'),
    subtitle: String(settings.ticket_subtitle || '').trim(),
    logo: settings.ticket_show_logo === '1' ? String(settings.business_logo || '') : '',
    rfc: settings.ticket_show_rfc === '1' ? String(settings.business_rfc || '').trim() : '',
    address: settings.ticket_show_address === '1' ? String(settings.business_address || '').trim() : '',
    phone: settings.ticket_show_phone === '1' ? String(settings.business_phone || '').trim() : '',
    email: settings.ticket_show_email === '1' ? String(settings.business_email || '').trim() : '',
    footer: String(settings.ticket_footer || '').trim(),
    width: settings.ticket_width === '58' ? 58 : 80,
  };
}

function saleTimestamp(sale: OfflineSaleRecord): number {
  const timestamp = new Date(sale.created_at || sale.date || 0).getTime();
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function demoCategories(): Array<{ id: number; name: string; parent_id: number | null }> {
  try { return JSON.parse(localStorage.getItem(CATEGORIES_KEY) || '[]'); } catch { return []; }
}

export function cacheOfflineCategories(categories: unknown) {
  if (!Array.isArray(categories)) return;
  try { localStorage.setItem(CATEGORIES_KEY, JSON.stringify(categories)); } catch { /* Keep the in-memory category list available. */ }
}

function withDemoCategory<T extends Record<string, unknown>>(product: T) {
  const category = demoCategories().find(item => item.id === Number(product.category_id));
  return { ...product, category: category?.name ?? (typeof product.category === 'string' ? product.category : null) };
}

// 1. Semillado inicial
const MOCK_CATEGORIES = [
  { id: 1, name: 'Bebidas', parent_id: null, image_url: null },
  { id: 2, name: 'Panadería', parent_id: null, image_url: null },
  { id: 3, name: 'Alimentos', parent_id: null, image_url: null },
];

const MOCK_PRODUCTS = [
  { id: 'prod-1', name: 'Café Americano Organico', price: 35.00, stock: 150, sku: '11111', category_id: 1, image_url: null, active: 1 },
  { id: 'prod-2', name: 'Capuchino Vainilla Caliente', price: 45.00, stock: 100, sku: '22222', category_id: 1, image_url: null, active: 1 },
  { id: 'prod-3', name: 'Croissant de Mantequilla Calientito', price: 28.00, stock: 45, sku: '33333', category_id: 2, image_url: null, active: 1 },
  { id: 'prod-4', name: 'Muffin de Arándanos y Nuez', price: 32.00, stock: 30, sku: '44444', category_id: 2, image_url: null, active: 1 },
  { id: 'prod-5', name: 'Botella de Agua Purificada 600ml', price: 15.00, stock: 200, sku: '55555', category_id: 1, image_url: null, active: 1 },
  { id: 'prod-6', name: 'Refresco de Cola Frío 355ml', price: 22.00, stock: 120, sku: '66666', category_id: 1, image_url: null, active: 1 },
  { id: 'prod-7', name: 'Sandwich Gourmet de Jamón de Pavo', price: 55.00, stock: 25, sku: '77777', category_id: 3, image_url: null, active: 1 },
  { id: 'prod-8', name: 'Rebanada de Tarta de Chocolate', price: 48.00, stock: 15, sku: '88888', category_id: 2, image_url: null, active: 1 },
  { id: 'prod-9', name: 'Galleta de Avena y Chispas', price: 18.00, stock: 80, sku: '99999', category_id: 2, image_url: null, active: 1 },
  { id: 'prod-10', name: 'Bagel con Queso Crema Doble', price: 65.00, stock: 12, sku: '10101', category_id: 2, image_url: null, active: 1 },
];

const MOCK_CUSTOMERS: OfflineCustomer[] = [
  { id: 'cust-1', name: 'Alejandro Pérez', email: 'alejandro@example.com', phone: '555-123-4567', rfc: 'PERA880101XX1' },
  { id: 'cust-2', name: 'María Gómez Flores', email: 'maria.gomez@example.com', phone: '555-987-6543', rfc: 'GOMM900512YY2' },
  { id: 'cust-3', name: 'Juan Carlos Rodríguez', email: 'juan.rod@example.com', phone: '555-456-7890', rfc: 'RODJ851123ZZ3' },
];

const DEFAULT_SETTINGS = {
  business_name: isStaticEnv ? 'Cafetería de muestra' : 'Mi negocio',
  business_rfc: '',
  business_address: '',
  business_phone: '',
  business_email: '',
  business_logo: '',
  ticket_show_logo: '0',
  ticket_show_rfc: '0',
  ticket_show_address: '0',
  ticket_show_phone: '0',
  ticket_show_email: '0',
  ticket_subtitle: '',
  currency: 'MXN',
  tax_name: 'IVA',
  tax_rate: '0.16',
  tax_included: '1',
  ticket_width: '80',
  ticket_footer: '¡Gracias por su compra! Vuelva pronto.',
  app_version: '1.1.6',
  sound_enabled: '1',
  compact_mode: '0',
  theme_primary: '#3b82f6',
  low_stock_threshold: '5',
  require_customer: '0',
  loyalty_enabled: '0',
  loyalty_threshold: '10',
  loyalty_reward_type: 'percent',
  loyalty_reward_value: ''
};

export async function seedOfflineDB() {
  try {
    const db = await getDB();
    if (!localStorage.getItem(CATEGORIES_KEY)) localStorage.setItem(CATEGORIES_KEY, JSON.stringify(MOCK_CATEGORIES));
    // 1. Semillar Productos en IndexedDB si está vacío
    const prodCount = await db.count('products');
    if (prodCount === 0) {
      console.log('[OfflineDB] Se semillan productos de prueba en IndexedDB...');
      const tx = db.transaction('products', 'readwrite');
      for (const p of MOCK_PRODUCTS) {
        await tx.store.put(p);
      }
      await tx.done;
    }
    const categories = demoCategories();
    const categoryNames = new Map(categories.map(category => [category.name.toLocaleLowerCase(), category.id]));
    let nextCategoryId = Math.max(0, ...categories.map(category => category.id)) + 1;
    const existingProducts = await db.getAll('products') as Array<Record<string, unknown>>;
    for (const product of existingProducts) {
      if (product.category_id === undefined && typeof product.category === 'string') {
        const name = product.category.trim();
        let categoryId = categoryNames.get(name.toLocaleLowerCase());
        if (!categoryId && name) {
          categoryId = nextCategoryId++;
          categories.push({ id: categoryId, name, parent_id: null });
          categoryNames.set(name.toLocaleLowerCase(), categoryId);
        }
        if (categoryId) await db.put('products', { ...product, category_id: categoryId });
      }
    }
    cacheOfflineCategories(categories);

    // 3. Semillar Configuración en LocalStorage
    const settingsKey = currentSettingsKey();
    const savedSettings = (() => {
      try { return JSON.parse(localStorage.getItem(settingsKey) || '{}'); } catch { return {}; }
    })();
    const settings = { ...DEFAULT_SETTINGS, ...savedSettings };
    delete (settings as Record<string, unknown>).app_name;
    delete (settings as Record<string, unknown>).app_copyright;
    const legacyBranding = (() => {
      try { return JSON.parse(localStorage.getItem('app_branding') || '{}'); } catch { return {}; }
    })();
    if ((!savedSettings.business_name || savedSettings.business_name === 'Punto de Venta') && typeof legacyBranding.businessName === 'string' && legacyBranding.businessName.trim()) {
      settings.business_name = legacyBranding.businessName.trim().slice(0, 64);
    }
    if (!settings.business_logo && typeof legacyBranding.logo === 'string' && /^data:image\/(png|jpeg|webp);base64,/i.test(legacyBranding.logo)) {
      settings.business_logo = legacyBranding.logo;
    }
    if (settings.business_rfc === 'XAXX010101000') settings.business_rfc = '';
    if (settings.business_address === 'Av. de la Reforma 123, Col. Centro, CP 06000') settings.business_address = '';
    if (settings.business_phone === '+52 55 1234 5678') settings.business_phone = '';
    if (settings.business_email === 'contacto@mitienda.com') settings.business_email = '';
    if (settings.ticket_width !== '58' && settings.ticket_width !== '80') settings.ticket_width = '80';
    localStorage.setItem(settingsKey, JSON.stringify(settings));

    // 4. Semillar Clientes en LocalStorage
    if (!localStorage.getItem(CUSTOMERS_KEY)) {
      console.log('[OfflineDB] Se inicializan clientes locales...');
      localStorage.setItem(CUSTOMERS_KEY, JSON.stringify(MOCK_CUSTOMERS));
    }
  } catch (err) {
    console.error('[OfflineDB] Error al semillar base de datos local:', err);
  }
}

// 2. Interceptor de Peticiones Offline
export async function handleOfflineRequest(path: string, options: any = {}): Promise<any> {
  await seedOfflineDB();
  
  const method = (options.method || 'GET').toUpperCase();
  const body = options.body ? (typeof options.body === 'string' ? JSON.parse(options.body) : options.body) : null;
  const db = await getDB();

  if (path === '/auth/demo/reset' && method === 'POST') {
    if (!isStaticEnv) throw new Error('La demo solo está disponible en la versión estática.');
    const transaction = db.transaction(['products', 'sales', 'cartPersist', 'inventoryMovements', 'offlineMovements'], 'readwrite');
    await Promise.all([
      transaction.objectStore('products').clear(),
      transaction.objectStore('sales').clear(),
      transaction.objectStore('cartPersist').clear(),
      transaction.objectStore('inventoryMovements').clear(),
      transaction.objectStore('offlineMovements').clear(),
      transaction.done,
    ]);
    for (const key of [DEMO_USERS_KEY, SETTINGS_KEY, CUSTOMERS_KEY, CATEGORIES_KEY, CASH_SESSION_KEY, CASH_MOVEMENTS_KEY, CASH_HISTORY_KEY]) {
      localStorage.removeItem(key);
    }
    localStorage.removeItem(STORE_PROFILE_CACHE_PREFIX + '1');
    clearDemoReceipts();
    return { ok: true };
  }

  if (path.startsWith('/store/profile') && method === 'GET') {
    const url = new URL(path, 'http://localhost');
    const user = (() => { try { return JSON.parse(localStorage.getItem('user') || 'null'); } catch { return null; } })();
    const storeId = url.searchParams.get('store_id') || String(user?.storeId || 'demo');
    const cached = !isStaticEnv ? localStorage.getItem(STORE_PROFILE_CACHE_PREFIX + storeId) : null;
    if (cached) {
      try { return JSON.parse(cached); } catch { /* Fall back to a safe local identity. */ }
    }
    const settings = JSON.parse(localStorage.getItem(currentSettingsKey()) || '{}');
    const businessName = String(settings.business_name || '').trim();
    const profile: Record<string, unknown> = {
      businessName: businessName && businessName !== 'Punto de Venta' ? businessName : (user?.storeName || (isStaticEnv ? 'Cafetería de muestra' : 'Mi negocio')),
      subtitle: String(settings.ticket_subtitle || '').trim(),
      footer: String(settings.ticket_footer || '').trim(),
      width: settings.ticket_width === '58' ? 58 : 80,
      logo: settings.ticket_show_logo === '1' ? settings.business_logo || '' : '',
      rfc: settings.ticket_show_rfc === '1' ? settings.business_rfc || '' : '',
      address: settings.ticket_show_address === '1' ? settings.business_address || '' : '',
      phone: settings.ticket_show_phone === '1' ? settings.business_phone || '' : '',
      email: settings.ticket_show_email === '1' ? settings.business_email || '' : '',
    };
    return profile;
  }

  if (path.startsWith('/loyalty/program') && method === 'GET') {
    const settings = JSON.parse(localStorage.getItem(currentSettingsKey()) || '{}');
    const threshold = [5, 10, 15].includes(Number(settings.loyalty_threshold)) ? Number(settings.loyalty_threshold) : 10;
    const rewardType = settings.loyalty_reward_type === 'fixed' ? 'fixed' : 'percent';
    const rewardValue = Number(settings.loyalty_reward_value);
    const validReward = Number.isFinite(rewardValue) && rewardValue > 0 && (rewardType !== 'percent' || rewardValue <= 100);
    return { enabled: settings.loyalty_enabled === '1' && validReward, threshold, rewardType, rewardValue: validReward ? rewardValue : 0 };
  }

  if (path === '/auth/demo' || path === '/auth/login') {
    if (!isStaticEnv) throw new Error('La cuenta de prueba solo funciona en la versión estática.');
    const users = await loadDemoUsers();
    const quickEntry = path === '/auth/demo';
    const role = quickEntry ? (body?.role ?? 'cajero') : undefined;
    if (quickEntry && !validDemoRole(role)) throw new Error('Perfil de prueba inválido.');
    const demoAccount = quickEntry ? DEMO_ACCOUNTS.find(account => account.role === role) : undefined;
    const username = quickEntry ? demoAccount?.username : body?.username?.trim();
    const password = body?.password;
    const person = users.find(user => user.active && user.username === username);
    const validQuickEntry = quickEntry && person?.role === role;
    const validPassword = !quickEntry && person && typeof password === 'string' &&
      await verifyDemoPassword(person.passwordHash, password);
    if (!person || (!validQuickEntry && !validPassword)) {
      throw new Error('Usuario o contraseña incorrectos.');
    }
    return {
      token: `offline-token-${crypto.randomUUID()}`,
      user: { id: person.id, username: person.username, role: person.role, storeId: 1, storeName: 'Caja de demostración' },
    };
  }

  if (path === '/auth/password' && method === 'POST') {
    if (!isStaticEnv) throw new Error('El cambio de contraseña requiere conexión.');
    const userSession = (() => { try { return JSON.parse(localStorage.getItem('user') || 'null'); } catch { return null; } })();
    const token = localStorage.getItem('token');
    const users = await loadDemoUsers();
    const admin = users.find(user => user.id === userSession?.id && user.username === userSession?.username && user.active && user.role === 'admin');
    if (!token || !admin) throw new Error('Inicia sesión con el administrador de la demo para cambiar la contraseña.');
    if (typeof body?.currentPassword !== 'string' || !await verifyDemoPassword(admin.passwordHash, body.currentPassword)) {
      throw new Error('La contraseña actual es incorrecta.');
    }
    if (typeof body?.newPassword !== 'string' || body.newPassword.length < 10 || new TextEncoder().encode(body.newPassword).length > 72) {
      throw new Error('La contraseña nueva debe tener entre 10 caracteres y 72 bytes.');
    }
    admin.passwordHash = await hashDemoPassword(body.newPassword);
    localStorage.setItem(DEMO_USERS_KEY, JSON.stringify(users));
    return { ok: true };
  }

  const userMatch = /^\/(?:auth\/)?users(?:\/(\d+))?$/.exec(path);
  if (userMatch) {
    if (!isStaticEnv) throw new Error('La administración de usuarios requiere conexión.');
    const users = await loadDemoUsers();
    const session = JSON.parse(localStorage.getItem('user') || 'null');
    const admin = users.find(user => user.id === session?.id && user.active && user.role === 'admin');
    if (!admin) throw new Error('La administración de usuarios requiere el rol administrador.');
    if (method === 'GET') return users.map(({ id, username, role, active }) => ({
      id, username, role, active, is_demo_account: isBuiltInDemoAccount(username),
    }));
    if (method === 'POST') {
      const { username, password, role = 'cajero' } = body;
      if (typeof username !== 'string' || !username.trim() || !validDemoRole(role) ||
          typeof password !== 'string' || password.length < 10) throw new Error('Usuario, rol o contraseña inválidos.');
      if (users.some(user => user.username === username.trim())) throw new Error('El nombre de usuario ya existe.');
      const user: DemoUser = {
        id: Date.now(), username: username.trim(), role, active: 1,
        passwordHash: await hashDemoPassword(password),
      };
      users.push(user);
    } else {
      const id = Number(userMatch[1]);
      const user = users.find(item => item.id === id);
      if (!user) throw new Error('Usuario no encontrado.');
      if (user.id === admin.id || isBuiltInDemoAccount(user.username)) throw new Error('Las cuentas de demostración son de solo lectura.');
      if (method === 'PUT') {
        const { role, password, active } = body;
        if (role !== undefined && !validDemoRole(role)) throw new Error('Rol inválido.');
        if (role) user.role = role;
        if (typeof active === 'boolean') user.active = Number(active);
        if (password) {
          if (typeof password !== 'string' || password.length < 10) throw new Error('Usa una contraseña de al menos 10 caracteres.');
          user.passwordHash = await hashDemoPassword(password);
        }
      } else if (method === 'DELETE') {
        users.splice(users.indexOf(user), 1);
      }
    }
    localStorage.setItem(DEMO_USERS_KEY, JSON.stringify(users));
    return { ok: true };
  }

  // ─── CONFIGURACIONES (SETTINGS) ───
  if (path.startsWith('/settings')) {
    const session = (() => {
      try { return JSON.parse(localStorage.getItem('user') || 'null'); } catch { return null; }
    })();
    const requiredPermission = method === 'GET' ? 'settings:view' : 'settings:edit';
    const permissions = session?.role ? ROLE_PERMISSIONS[session.role as keyof typeof ROLE_PERMISSIONS] : null;
    if (!session || !permissions?.includes(requiredPermission)) {
      throw new Error('No tienes permiso para consultar o modificar la configuración del negocio.');
    }
    if (method === 'GET') {
      const settings = JSON.parse(localStorage.getItem(currentSettingsKey()) || '{}');
      delete settings.app_name;
      delete settings.app_copyright;
      return settings;
    }
    if (method === 'PUT') {
      const settingsKey = currentSettingsKey();
      const current = JSON.parse(localStorage.getItem(settingsKey) || '{}');
      const allowedUpdates = { ...body };
      delete allowedUpdates.app_name;
      delete allowedUpdates.app_copyright;
      const updated = { ...current, ...allowedUpdates };
      localStorage.setItem(settingsKey, JSON.stringify(updated));
      return updated;
    }
  }

  // ─── CATEGORÍAS (DEMO LOCAL AISLADA) ───
  if (path === '/categories' || path.startsWith('/categories/')) {
    if (!isStaticEnv) throw new Error('La administración local de categorías solo está disponible en la demo.');
    const users = await loadDemoUsers();
    const session = (() => { try { return JSON.parse(localStorage.getItem('user') || 'null'); } catch { return null; } })();
    const user = users.find(item => item.id === session?.id && item.active);
    const permissions = user ? ROLE_PERMISSIONS[user.role as keyof typeof ROLE_PERMISSIONS] : null;
    const requiredPermission = method === 'GET' ? 'products:view' : method === 'POST' ? 'products:create' : method === 'PUT' ? 'products:edit' : 'products:delete';
    if (!permissions?.includes(requiredPermission)) throw new Error('No tienes permiso para administrar categorías.');

    const categories: Array<{ id: number; name: string; parent_id: number | null; image_url?: string | null }> = JSON.parse(localStorage.getItem(CATEGORIES_KEY) || '[]');
    const getProducts = async () => await db.getAll('products') as Array<Record<string, unknown>>;
    const url = new URL(path, 'http://localhost');
    const id = Number(url.pathname.split('/').pop());
    if (method === 'GET') {
      const products = await getProducts();
      return categories.map(category => ({
        ...category,
        _count: {
          products: products.filter(product => Number(product.category_id) === category.id && product.active !== 0).length,
          children: categories.filter(child => child.parent_id === category.id).length,
        },
      }));
    }

    if (method === 'POST' || method === 'PUT') {
      const current = method === 'PUT' ? categories.find(category => category.id === id) : undefined;
      if (method === 'PUT' && !current) throw new Error('Categoría no encontrada.');
      const name = typeof body?.name === 'string' ? body.name.trim() : current?.name;
      if (!name || name.length > 64) throw new Error('El nombre es obligatorio y debe tener hasta 64 caracteres.');
      if (categories.some(category => category.name.toLocaleLowerCase() === name.toLocaleLowerCase() && category.id !== current?.id)) throw new Error('Ya existe una categoría con ese nombre.');
      const parentId = Object.prototype.hasOwnProperty.call(body || {}, 'parent_id') ? (body.parent_id ? Number(body.parent_id) : null) : current?.parent_id ?? null;
      if (parentId !== null && (!Number.isInteger(parentId) || !categories.some(category => category.id === parentId))) throw new Error('Categoría superior inválida.');
      if (current && parentId === current.id) throw new Error('Una categoría no puede ser superior de sí misma.');
      if (current) {
        let ancestorId = parentId;
        while (ancestorId !== null) {
          if (ancestorId === current.id) throw new Error('La categoría superior crearía un ciclo.');
          ancestorId = categories.find(category => category.id === ancestorId)?.parent_id ?? null;
        }
      }
      const saved = { ...current, id: current?.id ?? Math.max(0, ...categories.map(category => category.id)) + 1, name, parent_id: parentId, image_url: body?.image_url ?? current?.image_url ?? null };
      const next = current ? categories.map(category => category.id === id ? saved : category) : [...categories, saved];
      localStorage.setItem(CATEGORIES_KEY, JSON.stringify(next));
      return saved;
    }

    if (method === 'DELETE') {
      const current = categories.find(category => category.id === id);
      if (!current) throw new Error('Categoría no encontrada.');
      const products = await getProducts();
      if (products.some(product => Number(product.category_id) === id) || categories.some(category => category.parent_id === id)) {
        throw new Error('Mueve primero sus productos y subcategorías.');
      }
      localStorage.setItem(CATEGORIES_KEY, JSON.stringify(categories.filter(category => category.id !== id)));
      return { ok: true };
    }
  }

  // ─── PRODUCTOS (INVENTARIO) ───
  if (path.startsWith('/products')) {
    const movementMatch = path.match(/^\/products\/([^/?]+)\/movements(?:\?|$)/);
    if (movementMatch && method === 'GET') {
      const productId = decodeURIComponent(movementMatch[1]);
      const [movementRows, legacyRows] = await Promise.all([
        db.getAll('offlineMovements'),
        db.getAll('inventoryMovements'),
      ]);
      const rows = [...movementRows, ...legacyRows]
        .map((movement) => movement as unknown as Record<string, unknown>)
        .filter((movement) => String(movement.product_id ?? movement.productId) === productId);
      return normalizeInventoryMovements(rows).slice(0, 100).map((movement) => ({
        ...movement,
        created_at: movement.created_at?.toISOString() ?? null,
      }));
    }

    // GET /products/scan/:sku
    if (path.startsWith('/products/scan/')) {
      const code = decodeURIComponent(path.split('/').pop() || '');
      const products = await db.getAll('products');
      const prod = products.find(p => 
        p.sku === code || 
        (p.barcodes && Array.isArray(p.barcodes) && p.barcodes.includes(code))
      );
      if (!prod && options.allowMissing) return null;
      if (!prod) throw new Error('Producto no encontrado por código de barras.');
      return withDemoCategory(prod as unknown as Record<string, unknown>);
    }

    // GET /products y búsqueda
    if (method === 'GET') {
      const url = new URL(path, 'http://localhost');
      const q = url.searchParams.get('q') || '';
      const products = await db.getAll('products');
      
      let filtered = products;
      if (q) {
        const query = q.toLowerCase();
        filtered = products.filter(p => 
          (p.name && p.name.toLowerCase().includes(query)) || 
          (p.sku && p.sku.toLowerCase().includes(query)) ||
          (p.barcodes && Array.isArray(p.barcodes) && p.barcodes.some((b: string) => b.includes(query)))
        );
      }
      
      // Simular paginación para evitar colapso visual (layout bounds)
      return {
        data: filtered.map(product => withDemoCategory(product as unknown as Record<string, unknown>)),
        pagination: {
          nextCursor: null,
          hasMore: false,
          total: filtered.length
        }
      };
    }

    // POST /products
    if (method === 'POST') {
      const barcodeValue = body.barcodes && Array.isArray(body.barcodes) && body.barcodes.length > 0 ? body.barcodes : [];
      const newProd = {
        id: body.id || `prod-${Date.now()}`,
        name: body.name,
        price: Number(body.price) || 0,
        stock: Number(body.stock) || 0,
        sku: body.sku || `SKU-${Date.now()}`,
        barcodes: barcodeValue,
        category_id: body.category_id ? Number(body.category_id) : null,
        image_url: body.image_url || null,
        active: 1
      };
      const category = demoCategories().find(item => item.id === newProd.category_id);
      if (newProd.category_id && !category) throw new Error('Selecciona una categoría válida.');
      Object.assign(newProd, { category: category?.name ?? null });
      
      // Evitar SKU duplicado
      const products = await db.getAll('products');
      if (products.some(p => p.sku === newProd.sku)) {
        throw new Error('Ya existe un producto con este código de barras (SKU).');
      }

      await db.put('products', newProd);
      if (isStaticEnv && newProd.stock > 0) {
        const movementKey = `initial-stock-${newProd.id}`;
        await db.put('offlineMovements', {
          id: movementKey, idempotency_key: movementKey, product_id: String(newProd.id),
          change: newProd.stock, reason: 'Inventario inicial', created_at: new Date(), synced: true,
        });
      }
      return newProd;
    }

    // PUT /products/:id
    if (method === 'PUT') {
      const id = path.split('/').pop() || '';
      const existing = await db.get('products', id);
      if (!existing) throw new Error('Producto no encontrado.');

      const newPrice = body.price !== undefined ? Number(body.price) : existing.price;
      if (newPrice !== undefined && (isNaN(newPrice) || newPrice < 0)) {
        throw new Error('Precio inválido.');
      }

      const newStock = body.stock !== undefined ? Math.max(0, Number(body.stock)) : existing.stock;

      const updated = {
        ...existing,
        name: body.name !== undefined ? body.name : existing.name,
        price: newPrice,
        stock: newStock,
        sku: body.sku !== undefined ? body.sku : existing.sku,
        barcodes: body.barcodes !== undefined ? body.barcodes : (existing.barcodes || []),
        category_id: body.category_id !== undefined ? (body.category_id ? Number(body.category_id) : null) : existing.category_id ?? null,
        image_url: body.image_url !== undefined ? body.image_url : existing.image_url,
      };
      const category = demoCategories().find(item => item.id === updated.category_id);
      if (updated.category_id && !category) throw new Error('Selecciona una categoría válida.');
      const categorized = { ...updated, category: category?.name ?? null };

      await db.put('products', categorized);
      const stockChange = newStock - (Number(existing.stock) || 0);
      if (Math.abs(stockChange) > 0.001) {
        const movementKey = body.movement_idempotency_key || `offline-adjustment-${crypto.randomUUID?.() || Date.now()}`;
        const createdAt = new Date();
        if (isStaticEnv) {
          await db.put('offlineMovements', {
            id: movementKey, idempotency_key: movementKey, product_id: String(id),
            change: stockChange, reason: 'Ajuste manual', created_at: createdAt, synced: true,
          });
        } else {
          const { enqueueMovement } = await import('./syncEngineV2');
          await enqueueMovement(String(id), stockChange, 'Ajuste manual', movementKey, createdAt);
        }
      }
      return categorized;
    }

    // DELETE /products/:id
    if (method === 'DELETE') {
      const id = path.split('/').pop() || '';
      const existing = await db.get('products', id);
      if (!existing) throw new Error('Producto no encontrado.');
      const softDeleted = { ...existing, active: 0, deleted_at: new Date().toISOString() };
      await db.put('products', softDeleted);
      return { success: true };
    }
  }

  // ─── CLIENTES ───
  if (path.startsWith('/customers') && !path.startsWith('/auth/')) {
    const customers: OfflineCustomer[] = JSON.parse(localStorage.getItem(CUSTOMERS_KEY) || '[]');
    
    if (method === 'GET') {
      const url = new URL(path, 'http://localhost');
      const customerId = url.pathname.split('/')[2];
      const query = (url.searchParams.get('q') || url.searchParams.get('search') || '').trim().toLocaleLowerCase();
      const sales = await db.getAll('sales') as OfflineSaleRecord[];
      const settings = JSON.parse(localStorage.getItem(currentSettingsKey()) || '{}');
      const threshold = [5, 10, 15].includes(Number(settings.loyalty_threshold)) ? Number(settings.loyalty_threshold) : 10;
      const summarize = (customer: OfflineCustomer) => {
        const customerSales = sales.filter((sale) => String(sale.customer_id || '') === String(customer.id));
        const stamps = customerSales.reduce((sum, sale) => sum + (Number(sale.loyalty_stamp_delta) || 0), 0);
        const totalSpent = customerSales.reduce((sum, sale) => sum + (Number(sale.total) || 0), 0);
        const lastSale = customerSales.slice().sort((a, b) => saleTimestamp(b) - saleTimestamp(a))[0];
        return {
          ...customer,
          total_purchases: customerSales.length,
          total_spent: Math.round(totalSpent * 100) / 100,
          last_purchase: lastSale?.created_at || null,
          loyalty_stamps: stamps,
          rewards_available: settings.loyalty_enabled === '1' ? Math.floor(stamps / threshold) : 0,
        };
      };
      if (customerId) {
        const customer = customers.find((entry) => String(entry.id) === decodeURIComponent(customerId));
        if (!customer) throw new Error('Cliente no encontrado.');
        const summary = summarize(customer);
        const recentSales = sales.filter((sale) => String(sale.customer_id || '') === String(customer.id))
          .sort((a, b) => saleTimestamp(b) - saleTimestamp(a))
          .slice(0, 20);
        return { ...summary, recent_sales: recentSales };
      }
      return customers
        .filter((customer) => !query || [customer.name, customer.email, customer.phone].some((value) => String(value || '').toLocaleLowerCase().includes(query)))
        .map(summarize);
    }

    if (method === 'POST') {
      const newCust: OfflineCustomer = {
        id: body.id || `cust-${Date.now()}`,
        name: body.name,
        email: body.email,
        phone: body.phone,
        rfc: body.rfc,
        created_at: new Date().toISOString(),
      };
      customers.push(newCust);
      localStorage.setItem(CUSTOMERS_KEY, JSON.stringify(customers));
      return newCust;
    }

    if (method === 'PUT') {
      const id = path.split('/').pop() || '';
      const idx = customers.findIndex(c => c.id === id);
      if (idx === -1) throw new Error('Cliente no encontrado.');
      customers[idx] = { ...customers[idx], ...body };
      localStorage.setItem(CUSTOMERS_KEY, JSON.stringify(customers));
      return customers[idx];
    }

    if (method === 'DELETE') {
      const id = path.split('/').pop() || '';
      const filtered = customers.filter(c => c.id !== id);
      localStorage.setItem(CUSTOMERS_KEY, JSON.stringify(filtered));
      return { success: true };
    }
  }

  // ─── CONTROL DE CAJA ───
  if (path.startsWith('/cash')) {
    // GET /cash/status
    if (path.startsWith('/cash/status')) {
      const session = JSON.parse(localStorage.getItem(CASH_SESSION_KEY) || 'null');
      const movements = JSON.parse(localStorage.getItem(CASH_MOVEMENTS_KEY) || '[]');
      
      let summary = null;
      if (session && session.status === 'open') {
        const salesTotal = movements.filter((m: any) => m.type === 'sale').reduce((acc: number, m: any) => acc + m.amount, 0);
        const depositsTotal = movements.filter((m: any) => m.type === 'deposit').reduce((acc: number, m: any) => acc + m.amount, 0);
        const withdrawalsTotal = movements.filter((m: any) => m.type === 'withdraw').reduce((acc: number, m: any) => acc + Math.abs(m.amount), 0);
        const expected = session.opening_balance + salesTotal + depositsTotal - withdrawalsTotal;
        
        summary = {
          sales: salesTotal,
          deposits: depositsTotal,
          withdrawals: withdrawalsTotal,
          expected
        };
      }
      
      return { session, summary, movements };
    }

    // POST /cash/open
    if (path.startsWith('/cash/open')) {
      const activeSession = JSON.parse(localStorage.getItem(CASH_SESSION_KEY) || 'null');
      if (activeSession && activeSession.status === 'open') {
        throw new Error('La caja ya está abierta.');
      }
      
      const newSession = {
        id: `session-${Date.now()}`,
        opened_at: new Date().toISOString(),
        opening_balance: Number(body.opening_balance ?? body.initial_amount) || 0,
        status: 'open'
      };
      
      const initialMovement = {
        id: `mov-${Date.now()}`,
        type: 'opening',
        reason: 'Apertura de Caja',
        reference: 'Apertura de Caja',
        amount: newSession.opening_balance,
        created_at: new Date().toISOString()
      };
      
      localStorage.setItem(CASH_SESSION_KEY, JSON.stringify(newSession));
      localStorage.setItem(CASH_MOVEMENTS_KEY, JSON.stringify([initialMovement]));
      
      // Emitir evento
      try { window.dispatchEvent(new CustomEvent('cash-status')); } catch {}
      return { success: true, session: newSession };
    }

    // POST /cash/close
    if (path.startsWith('/cash/close')) {
      const session = JSON.parse(localStorage.getItem(CASH_SESSION_KEY) || 'null');
      if (!session || session.status !== 'open') {
        throw new Error('No hay ninguna caja abierta para cerrar.');
      }

      const movements = JSON.parse(localStorage.getItem(CASH_MOVEMENTS_KEY) || '[]');
      const salesTotal = movements.filter((m: any) => m.type === 'sale').reduce((acc: number, m: any) => acc + m.amount, 0);
      const depositsTotal = movements.filter((m: any) => m.type === 'deposit').reduce((acc: number, m: any) => acc + m.amount, 0);
      const withdrawalsTotal = movements.filter((m: any) => m.type === 'withdraw').reduce((acc: number, m: any) => acc + Math.abs(m.amount), 0);
      const expected = session.opening_balance + salesTotal + depositsTotal - withdrawalsTotal;
      
      const counted = Number(body.counted_cash) || 0;
      const difference = counted - expected;
      
      const historyRecord = {
        id: session.id,
        closed_at: new Date().toISOString(),
        user: JSON.parse(localStorage.getItem('user') || 'null')?.username ?? null,
        expected_cash: expected,
        counted_cash: counted,
        difference,
        status: Math.abs(difference) < 0.01 ? 'closed' : 'discrepancy'
      };

      // Guardar en el historial
      const history = JSON.parse(localStorage.getItem(CASH_HISTORY_KEY) || '[]');
      history.unshift(historyRecord);
      localStorage.setItem(CASH_HISTORY_KEY, JSON.stringify(history));

      // Limpiar sesión activa
      localStorage.removeItem(CASH_SESSION_KEY);
      localStorage.removeItem(CASH_MOVEMENTS_KEY);

      // Emitir evento
      try { window.dispatchEvent(new CustomEvent('cash-status')); } catch {}
      return historyRecord;
    }

    // POST /cash/deposit y POST /cash/withdraw
    if (path.startsWith('/cash/deposit') || path.startsWith('/cash/withdraw')) {
      const session = JSON.parse(localStorage.getItem(CASH_SESSION_KEY) || 'null');
      if (!session || session.status !== 'open') {
        throw new Error('La caja debe estar abierta para registrar movimientos.');
      }
      
      const type = path.endsWith('deposit') ? 'deposit' : 'withdraw';
      const amount = Number(body.amount) || 0;
      
      if (amount <= 0) throw new Error('El monto debe ser mayor a cero.');

      if (type === 'withdraw') {
        const movements = JSON.parse(localStorage.getItem(CASH_MOVEMENTS_KEY) || '[]');
        let currentBalance = session.opening_balance || 0;
        for (const m of movements) {
          if (m.type === 'sale' || m.type === 'deposit') currentBalance += m.amount || 0;
          else if (m.type === 'withdraw') currentBalance -= Math.abs(m.amount || 0);
        }
        if (amount > currentBalance + 0.001) {
          throw new Error(`Fondos insuficientes. Disponible: $${currentBalance.toFixed(2)}, solicitado: $${amount.toFixed(2)}`);
        }
      }
      
      const newMovement = {
        id: `mov-${Date.now()}`,
        type,
        reason: body.reason || body.reference || (type === 'deposit' ? 'Depósito' : 'Retiro'),
        reference: body.reason || body.reference || (type === 'deposit' ? 'Depósito' : 'Retiro'),
        amount: type === 'deposit' ? amount : -amount,
        created_at: new Date().toISOString()
      };
      
      const movements = JSON.parse(localStorage.getItem(CASH_MOVEMENTS_KEY) || '[]');
      movements.push(newMovement);
      localStorage.setItem(CASH_MOVEMENTS_KEY, JSON.stringify(movements));
      
      try { window.dispatchEvent(new CustomEvent('cash-status')); } catch {}
      return { success: true };
    }

    // GET /cash/movements
    if (path.startsWith('/cash/movements')) {
      const movements = JSON.parse(localStorage.getItem(CASH_MOVEMENTS_KEY) || '[]');
      return normalizeCashMovements(movements).map((movement) => ({
        ...movement,
        created_at: movement.created_at?.toISOString() ?? null,
      }));
    }

    // GET /cash/history
    if (path.startsWith('/cash/history')) {
      const history = JSON.parse(localStorage.getItem(CASH_HISTORY_KEY) || '[]');
      return { data: history };
    }
  }

  // ─── USUARIOS (ruta /users, alias de /auth/users) ───

  // ─── TRANSACCIONES DE VENTA ───
  if (path.startsWith('/sales')) {
    // GET /sales (Historial)
    if (method === 'GET') {
      const sales = await db.getAll('sales');
      // Ordenar por fecha descendente
      sales.sort((a, b) => new Date(b.created_at || b.date).getTime() - new Date(a.created_at || a.date).getTime());
      return { data: sales };
    }

    // POST /sales (Registrar Venta)
    if (method === 'POST') {
      const { items: cartItems, discount, payment_method, payments, customer_id = null, redeem_loyalty = false } = body;
      let subtotal = 0;
      
      const key = new Headers(options.headers).get('X-Idempotency-Key');
      const saleId = key ? `ticket-${key}` : `ticket-${crypto.randomUUID()}`;
      const tx = db.transaction(['products', 'sales', 'offlineMovements'], 'readwrite');
      const products = tx.objectStore('products');
      const sales = tx.objectStore('sales');
      const inventoryMovements = tx.objectStore('offlineMovements');
      const saved = await sales.get(saleId);
      if (saved) {
        await tx.done;
        return saved;
      }

      const settings = JSON.parse(localStorage.getItem(currentSettingsKey()) || '{}');
      const loyaltyThreshold = [5, 10, 15].includes(Number(settings.loyalty_threshold)) ? Number(settings.loyalty_threshold) : 10;
      const loyaltyRewardType = settings.loyalty_reward_type === 'fixed' ? 'fixed' : 'percent';
      const loyaltyRewardValue = Number(settings.loyalty_reward_value);
      const loyaltyConfigured = settings.loyalty_enabled === '1' && Number.isFinite(loyaltyRewardValue) && loyaltyRewardValue > 0 && (loyaltyRewardType !== 'percent' || loyaltyRewardValue <= 100);
      const existingSales = await sales.getAll() as OfflineSaleRecord[];
      const currentStamps = customer_id == null ? 0 : existingSales
        .filter((sale) => String(sale.customer_id || '') === String(customer_id))
        .reduce((sum, sale) => sum + (Number(sale.loyalty_stamp_delta) || 0), 0);
      const salePayments: OfflinePaymentRecord[] = payments?.length ? payments : [{ method: payment_method, amount: 0 }];
      if (redeem_loyalty && salePayments.some((payment) => payment.method === 'credit')) {
        throw new Error('La recompensa requiere una venta pagada, no a crédito.');
      }

      if (customer_id != null) {
        const customerRecords: OfflineCustomer[] = JSON.parse(localStorage.getItem(CUSTOMERS_KEY) || '[]');
        if (!customerRecords.some((customer) => String(customer.id) === String(customer_id))) {
          throw new Error('Cliente no encontrado.');
        }
      }

      const productsToUpdate: OfflineProductRecord[] = [];
      const saleItems = [];
      for (const item of cartItems) {
        const product = await products.get(item.product_id);
        if (!product) throw new Error(`El producto con ID ${item.product_id} no existe.`);
        if (product.active === 0 || product.deleted_at) throw new Error(`El producto "${product.name}" no está activo.`);
        if (product.stock < item.quantity) {
          throw new Error(`Stock insuficiente para "${product.name}". Disponible: ${product.stock}`);
        }
        const price = Number(product.price) || 0;
        subtotal += price * Number(item.quantity);
        productsToUpdate.push({ ...product, stock: product.stock - item.quantity });
        saleItems.push({ product_id: item.product_id, name: product.name, price, quantity: item.quantity });
      }

      let loyaltyDiscount = 0;
      if (redeem_loyalty) {
        if (!loyaltyConfigured) throw new Error('El programa de visitas no está activo.');
        if (customer_id == null) throw new Error('Selecciona un cliente para canjear la recompensa.');
        if (currentStamps < loyaltyThreshold) throw new Error('La recompensa ya fue utilizada o no está disponible.');
        const baseTotals = calculateSaleTotals(subtotal, discount, true);
        loyaltyDiscount = loyaltyRewardType === 'fixed' ? loyaltyRewardValue : baseTotals.total * loyaltyRewardValue / 100;
        loyaltyDiscount = Math.round(Math.min(loyaltyDiscount, Math.max(0, baseTotals.subtotal - baseTotals.discount)) * 100) / 100;
        if (loyaltyDiscount <= 0) throw new Error('El total no permite aplicar esta recompensa.');
      }
      const totals = calculateSaleTotals(subtotal, Number(discount || 0) + loyaltyDiscount, true);
      if (payments?.length && Math.round(payments.reduce((sum: number, p: { amount: number }) => sum + Number(p.amount), 0) * 100) !== Math.round(totals.total * 100)) {
        throw new Error('La suma de los pagos debe coincidir con el total de la venta.');
      }

      const paidInFull = !salePayments.some((payment) => payment.method === 'credit');
      const loyaltyStampDelta = loyaltyConfigured && customer_id != null && paidInFull && totals.total > 0
        ? 1 - (redeem_loyalty ? loyaltyThreshold : 0)
        : redeem_loyalty ? -loyaltyThreshold : 0;
      const newSale = {
        id: saleId,
        items: saleItems,
        totals,
        discount: totals.discount,
        tax: totals.tax,
        total: totals.total,
        payment_method,
        payments: payments || [{ method: payment_method, amount: totals.total }],
        customer_id: customer_id == null ? null : String(customer_id),
        loyalty_discount: loyaltyDiscount,
        loyalty_stamp_delta: loyaltyStampDelta,
        loyalty_stamps_awarded: loyaltyConfigured && customer_id != null && paidInFull && totals.total > 0 ? 1 : 0,
        loyalty_stamps: currentStamps + loyaltyStampDelta,
        created_at: new Date().toISOString(),
        business_profile: offlineReceiptProfile(settings),
      };

      try {
        for (const product of productsToUpdate) await products.put(product);
        await sales.put(newSale);
        for (const [index, item] of saleItems.entries()) {
          const movementKey = `${key || saleId}:product:${item.product_id}:${index}`;
          await inventoryMovements.put({
            id: movementKey,
            idempotency_key: movementKey,
            product_id: String(item.product_id),
            change: -Math.abs(Number(item.quantity) || 0),
            reason: `Venta #${saleId}`,
            created_at: new Date(newSale.created_at),
            synced: true,
          });
        }
        await tx.done;
      } catch (error) {
        await tx.done.catch(() => undefined);
        throw error;
      }

      // Keep the local cash ledger in step with the saved ticket.
      const session = JSON.parse(localStorage.getItem(CASH_SESSION_KEY) || 'null');
      if (session && session.status === 'open') {
        const cashAmount = newSale.payments
          .filter((p: OfflinePaymentRecord) => p.method === 'cash')
          .reduce((acc: number, p: OfflinePaymentRecord) => acc + p.amount, 0);

        if (cashAmount > 0) {
          const cashMov = {
            id: `mov-${Date.now()}`,
            type: 'sale',
            reason: `Venta #${saleId}`,
            reference: `Venta #${saleId}`,
            amount: Math.round(cashAmount * 100) / 100,
            created_at: new Date().toISOString()
          };
          const movements = JSON.parse(localStorage.getItem(CASH_MOVEMENTS_KEY) || '[]');
          movements.push(cashMov);
          localStorage.setItem(CASH_MOVEMENTS_KEY, JSON.stringify(movements));
          try { window.dispatchEvent(new CustomEvent('cash-status')); } catch {}
        }
      }

      return newSale;
    }
  }

  // ─── REPORTES ───
  if (path.startsWith('/reports/top-products')) {
    const products = await db.getAll('products');
    const sales = await db.getAll('sales');
    const productSales: Record<string, { name: string; qty: number; total: number }> = {};
    for (const sale of sales) {
      for (const item of sale.items || []) {
        const key = item.product_id;
        if (!productSales[key]) productSales[key] = { name: item.name, qty: 0, total: 0 };
        productSales[key].qty += item.quantity;
        productSales[key].total += (item.price || 0) * item.quantity;
      }
    }
    const url = new URL(path, 'http://localhost');
    const limit = parseInt(url.searchParams.get('limit') || '5');
    return Object.entries(productSales)
      .sort((a, b) => b[1].total - a[1].total)
      .slice(0, limit)
      .map(([id, data]) => ({ product_id: id, ...data }));
  }

  if (path.startsWith('/reports/sales')) {
    const sales = await db.getAll('sales');
    const url = new URL(path, 'http://localhost');
    const days = parseInt(url.searchParams.get('days') || '30');
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - days);
    const filtered = sales.filter((s: any) => new Date(s.created_at) >= cutoff);
    const byDate: Record<string, { date: string; count: number; total: number }> = {};
    for (const s of filtered) {
      const d = s.created_at?.slice(0, 10) || 'unknown';
      if (!byDate[d]) byDate[d] = { date: d, count: 0, total: 0 };
      byDate[d].count++;
      byDate[d].total += s.totals?.total || s.total || 0;
    }
    return Object.values(byDate).sort((a, b) => a.date.localeCompare(b.date));
  }

  if (path.startsWith('/reports/summary')) {
    const url = new URL(path, 'http://localhost');
    const fromStr = url.searchParams.get('from') || '';
    const toStr = url.searchParams.get('to') || '';
    
    const from = fromStr ? new Date(fromStr).getTime() : 0;
    const to = toStr ? new Date(toStr).getTime() : Infinity;

    const sales = await db.getAll('sales');
    const filtered = sales.filter((s: any) => {
      const date = new Date(s.created_at).getTime();
      return date >= from && date <= to;
    });

    const sum = filtered.reduce((acc: number, s: any) => acc + (s.totals?.total || s.total || 0), 0);
    return {
      total: sum
    };
  }

  // ─── AUDITORÍA ───
  if (path.startsWith('/audits')) {
    if (path.startsWith('/audits/events')) {
      return [
        'sale_create', 'sale_delete', 'user_create', 'user_update', 'user_delete',
        'cash_open', 'cash_close', 'cash_withdraw', 'cash_deposit', 'settings_update',
        'config_import', 'backup_create', 'backup_delete', 'license_activate'
      ];
    }

    if (method === 'GET') {
      const allAudits = await db.getAll('clientAudit');
      // Mapear al formato que espera la vista
      return allAudits.map(a => ({
        id: a.id,
        created_at: new Date(a.createdAt).toISOString(),
        action: a.event,
        entity_type: a.refType || 'system',
        entity_id: a.refId || '0',
        user_id: a.actor || 'admin',
        details: a.metadata || '{}'
      })).sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    }
  }

  // ─── AUTH LOGOUT ───
  if (path.startsWith('/auth/logout')) {
    return { success: true };
  }

  // ─── METRICS ───
  if (path.startsWith('/metrics')) {
    const sales = await db.getAll('sales');
    const products = await db.getAll('products');
    return {
      totalSales: sales.length,
      totalRevenue: sales.reduce((acc: number, s: any) => acc + (s.totals?.total || s.total || 0), 0),
      totalProducts: products.length,
      activeProducts: products.filter((p: any) => p.active !== 0).length,
    };
  }

  throw new Error(`Ruta offline no emulada para ${method} ${path}`);
}
