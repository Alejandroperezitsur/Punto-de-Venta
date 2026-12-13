export const SAMPLE_USERNAME = 'cajero';
export const SAMPLE_PASSWORD = 'cajero123';
export const DEMO_USERS_KEY = 'pos_offline_users_v1';

export type DemoRole = 'admin' | 'supervisor' | 'cajero';

export const DEMO_ACCOUNTS: ReadonlyArray<{ username: string; password: string; role: DemoRole }> = [
  { username: 'admin-demo', password: 'DemoAdminPOS2026!', role: 'admin' },
  { username: 'supervisor-demo', password: 'DemoSupervisorPOS2026!', role: 'supervisor' },
  { username: SAMPLE_USERNAME, password: SAMPLE_PASSWORD, role: 'cajero' },
];

const DEMO_ACCOUNT_NAMES = new Set(DEMO_ACCOUNTS.map(account => account.username));

export interface DemoUser {
  id: number;
  username: string;
  passwordHash: string;
  role: DemoRole;
  active: number;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

async function derive(password: string, salt: Uint8Array<ArrayBuffer>): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']
  );
  const result = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', iterations: 600_000, salt }, key, 256
  );
  return bytesToHex(new Uint8Array(result));
}

export async function hashDemoPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `v2:${bytesToHex(salt)}:${await derive(password, salt)}`;
}

export async function verifyDemoPassword(encoded: string, password: string): Promise<boolean> {
  const [, salt, digest] = encoded.split(':');
  if (!salt || !digest || !/^v2:[a-f0-9]{32}:[a-f0-9]{64}$/.test(encoded)) return false;
  const bytes = Uint8Array.from(salt.match(/../g) ?? [], value => parseInt(value, 16));
  return await derive(password, bytes) === digest;
}

let initialization: Promise<DemoUser[]> | undefined;

async function migrateDemoUsers(raw: string | null): Promise<DemoUser[]> {
  const existing: DemoUser[] = raw ? JSON.parse(raw) : [];
  const users = await Promise.all(existing.map(async user => {
    const builtInAccount = DEMO_ACCOUNTS.find(account => account.username === user.username);
    if (user.passwordHash.startsWith('v2:')) {
      return builtInAccount
        ? { ...user, role: builtInAccount.role, active: 1 }
        : user;
    }
    const isLegacySharedAccount =
      (user.username === 'admin' && user.passwordHash === 'admin123') ||
      (user.username === 'supervisor' && user.passwordHash === 'super123');
    return {
      ...user,
      role: builtInAccount?.role ?? user.role,
      active: builtInAccount ? 1 : isLegacySharedAccount ? 0 : user.active ?? 1,
      passwordHash: await hashDemoPassword(user.passwordHash),
    };
  }));

  const usedIds = new Set(users.map(user => user.id));
  let nextId = Math.max(0, ...usedIds) + 1;
  for (const account of DEMO_ACCOUNTS) {
    if (users.some(user => user.username === account.username)) continue;
    const preferredId = account.role === 'cajero' ? 1 : nextId++;
    const id = usedIds.has(preferredId) ? nextId++ : preferredId;
    usedIds.add(id);
    users.push({
      id,
      username: account.username,
      passwordHash: await hashDemoPassword(account.password),
      role: account.role,
      active: 1,
    });
  }
  return users;
}

export async function loadDemoUsers(): Promise<DemoUser[]> {
  const raw = localStorage.getItem(DEMO_USERS_KEY);
  if (raw) {
    const users: DemoUser[] = JSON.parse(raw);
    const current = users.every(user => user.passwordHash.startsWith('v2:')) &&
      DEMO_ACCOUNTS.every(account => users.some(user =>
        user.username === account.username && user.role === account.role && user.active === 1
      ));
    if (current) return users;
  }
  initialization ??= migrateDemoUsers(raw).then(users => {
    localStorage.setItem(DEMO_USERS_KEY, JSON.stringify(users));
    return users;
  }).finally(() => { initialization = undefined; });
  return initialization;
}

export function validDemoRole(value: unknown): value is DemoRole {
  return value === 'admin' || value === 'supervisor' || value === 'cajero';
}

export function isBuiltInDemoAccount(username: string): boolean {
  return DEMO_ACCOUNT_NAMES.has(username);
}
