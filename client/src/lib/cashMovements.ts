export type CashMovementType = 'opening' | 'deposit' | 'withdraw' | 'sale';

export interface CashMovement {
  id: string;
  type: CashMovementType;
  amount: number;
  reason: string;
  created_at: Date | null;
}

function parseDate(value: unknown): Date | null {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value : null;
  if (typeof value === 'number' && Number.isFinite(value)) {
    const timestamp = value > 0 && value < 1_000_000_000_000 ? value * 1000 : value;
    const date = new Date(timestamp);
    return Number.isFinite(date.getTime()) ? date : null;
  }
  if (typeof value !== 'string' || !value.trim()) return null;
  const numeric = Number(value);
  const date = new Date(Number.isFinite(numeric) && numeric > 0
    ? (numeric < 1_000_000_000_000 ? numeric * 1000 : numeric)
    : value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function normalizeType(value: unknown): CashMovementType {
  const type = String(value || '').toLowerCase();
  if (type === 'opening' || type === 'open' || type === 'initial') return 'opening';
  if (type === 'deposit' || type === 'in' || type === 'entrada') return 'deposit';
  if (type === 'withdraw' || type === 'withdrawal' || type === 'out' || type === 'salida') return 'withdraw';
  return 'sale';
}

export function normalizeCashMovements(rows: unknown): CashMovement[] {
  if (!Array.isArray(rows)) return [];
  const normalized = rows.flatMap((row, index) => {
    if (!row || typeof row !== 'object') return [];
    const value = row as Record<string, unknown>;
    const amount = Number(value.amount ?? value.change);
    if (!Number.isFinite(amount)) return [];

    const id = String(value.id ?? value.idempotency_key ?? `cash-${index}`);
    const reasonValue = value.reason ?? value.reference ?? value.description;
    const reason = typeof reasonValue === 'string' ? reasonValue.trim() : '';
    const createdAt = parseDate(value.created_at ?? value.createdAt ?? value.timestamp ?? value.date);
    return [{
      id,
      type: normalizeType(value.type ?? value.movement_type),
      amount: Math.abs(amount),
      reason,
      created_at: createdAt,
    }];
  });

  const unique = new Map<string, CashMovement>();
  for (const movement of normalized) {
    if (!unique.has(movement.id)) unique.set(movement.id, movement);
  }
  return [...unique.values()].sort((a, b) => {
    if (!a.created_at) return b.created_at ? 1 : 0;
    if (!b.created_at) return -1;
    return b.created_at.getTime() - a.created_at.getTime();
  });
}
