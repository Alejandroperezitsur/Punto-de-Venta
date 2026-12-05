export const SAMPLE_USERNAME = 'cajero';
export const SAMPLE_PASSWORD = 'cajero123';
export const DEMO_USERS_KEY = 'pos_offline_users_v1';

export type DemoRole = 'admin' | 'supervisor' | 'cajero';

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
  const users: DemoUser[] = raw ? JSON.parse(raw) : [{
    id: 1, username: SAMPLE_USERNAME, passwordHash: SAMPLE_PASSWORD, role: 'cajero', active: 1,
  }];
  return Promise.all(users.map(async user => {
    if (user.passwordHash.startsWith('v2:')) return user;
    const isLegacySharedAccount =
      (user.username === 'admin' && user.passwordHash === 'admin123') ||
      (user.username === 'supervisor' && user.passwordHash === 'super123');
    return {
      ...user,
      active: isLegacySharedAccount ? 0 : user.active ?? 1,
      passwordHash: await hashDemoPassword(user.passwordHash),
    };
  }));
}

export async function loadDemoUsers(): Promise<DemoUser[]> {
  const raw = localStorage.getItem(DEMO_USERS_KEY);
  if (raw) {
    const users: DemoUser[] = JSON.parse(raw);
    if (users.every(user => user.passwordHash.startsWith('v2:'))) return users;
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
