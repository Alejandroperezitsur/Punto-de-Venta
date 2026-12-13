import { describe, expect, it } from 'vitest';
import { normalizeCashMovements } from '../src/lib/cashMovements';

describe('cash movement history', () => {
  it('normalizes legacy reference and camelCase date fields and sorts newest first', () => {
    const movements = normalizeCashMovements([
      { id: 1, type: 'deposit', amount: 40, reference: 'Cambio para caja', createdAt: '2026-12-10T12:00:00.000Z' },
      { id: 2, type: 'withdraw', amount: -10, reason: 'Compra de bolsas', created_at: '2026-12-11T12:00:00.000Z' },
    ]);

    expect(movements.map(({ id }) => id)).toEqual(['2', '1']);
    expect(movements[1]).toMatchObject({ type: 'deposit', amount: 40, reason: 'Cambio para caja' });
    expect(movements[1].created_at?.toISOString()).toBe('2026-12-10T12:00:00.000Z');
  });

  it('represents missing or invalid dates safely and removes duplicate IDs', () => {
    const movements = normalizeCashMovements([
      { id: 'same', type: 'opening', amount: 100, reference: 'Apertura', created_at: 'no-es-fecha' },
      { id: 'same', type: 'opening', amount: 100, reference: 'Apertura', created_at: null },
      { id: 'dated', type: 'sale', amount: 25, reference: 'Venta', created_at: 1796990400 },
    ]);

    expect(movements).toHaveLength(2);
    expect(movements[0].created_at?.getTime()).toBe(1796990400 * 1000);
    expect(movements[1].created_at).toBeNull();
  });
});
