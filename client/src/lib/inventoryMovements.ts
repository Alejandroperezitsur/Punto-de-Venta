export interface InventoryMovement {
  id: string;
  product_id: string;
  change: number;
  type: 'in' | 'out' | 'adjustment';
  quantity: number;
  reason: string;
  created_at: Date | null;
  idempotency_key: string | null;
  synced?: boolean;
}

function validDate(value: unknown): Date | null {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value : null;
  if (typeof value === 'number' && Number.isFinite(value)) {
    const timestamp = value > 0 && value < 1_000_000_000_000 ? value * 1000 : value;
    const parsed = new Date(timestamp);
    return Number.isFinite(parsed.getTime()) ? parsed : null;
  }
  if (typeof value === 'string' && value.trim()) {
    const numeric = Number(value);
    const parsed = new Date(Number.isFinite(numeric) && numeric > 0 ? (numeric < 1_000_000_000_000 ? numeric * 1000 : numeric) : value);
    return Number.isFinite(parsed.getTime()) ? parsed : null;
  }
  return null;
}

export function normalizeInventoryMovement(row: unknown, index = 0): InventoryMovement | null {
  if (!row || typeof row !== 'object') return null;
  const value = row as Record<string, unknown>;
  const rawChange = Number(value.change);
  const rawQuantity = Number(value.quantity);
  const legacyType = String(value.type || '').toLowerCase();
  const hasChange = Number.isFinite(rawChange);
  const hasQuantity = Number.isFinite(rawQuantity) && rawQuantity >= 0;
  if (!hasChange && !hasQuantity) return null;

  const change = hasChange
    ? rawChange
    : legacyType === 'out' || legacyType === 'salida'
      ? -rawQuantity
      : rawQuantity;
  const rawDate = value.created_at ?? value.createdAt ?? value.timestamp ?? value.date;
  const createdAt = validDate(rawDate);
  const idempotencyKey = typeof value.idempotency_key === 'string' ? value.idempotency_key : null;
  const id = String(value.id ?? idempotencyKey ?? `movement-${index}-${createdAt?.getTime() ?? 'undated'}`);

  return {
    id,
    product_id: String(value.product_id ?? value.productId ?? ''),
    change,
    type: change > 0 ? 'in' : change < 0 ? 'out' : 'adjustment',
    quantity: Math.abs(change),
    reason: typeof value.reason === 'string' && value.reason.trim() ? value.reason : '',
    created_at: createdAt,
    idempotency_key: idempotencyKey,
    synced: typeof value.synced === 'boolean' ? value.synced : undefined,
  };
}

export function normalizeInventoryMovements(rows: unknown[]): InventoryMovement[] {
  const deduplicated = new Map<string, InventoryMovement>();
  rows.forEach((row, index) => {
    const movement = normalizeInventoryMovement(row, index);
    if (!movement) return;
    const key = movement.idempotency_key || movement.id;
    const existing = deduplicated.get(key);
    if (!existing || (movement.synced === undefined && existing.synced !== undefined)) deduplicated.set(key, movement);
    else if (movement.synced === undefined) deduplicated.set(key, movement);
  });
  return [...deduplicated.values()].sort((a, b) => {
    if (!a.created_at) return b.created_at ? 1 : 0;
    if (!b.created_at) return -1;
    return b.created_at.getTime() - a.created_at.getTime();
  });
}
