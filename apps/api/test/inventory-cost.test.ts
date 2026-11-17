import { describe, expect, it } from 'vitest';

import { movingAverageCost } from '../src/lib/inventory-cost';

describe('moving weighted average', () => {
  it('pembelian di atas stok bernilai memakai nilai stok lama', () => {
    const afterConsumption = 250 - 108;
    const average = movingAverageCost({
      currentStock: afterConsumption,
      currentCost: 180,
      incomingQuantity: 1_000,
      incomingUnitCost: 100,
    });
    const expected = (afterConsumption * 180 + 1_000 * 100) / (afterConsumption + 1_000);
    expect(average).toBeCloseTo(expected, 4);

    const second = movingAverageCost({
      currentStock: afterConsumption + 1_000,
      currentCost: average,
      incomingQuantity: 500,
      incomingUnitCost: 300,
    });
    const secondExpected =
      ((afterConsumption + 1_000) * average + 500 * 300) /
      (afterConsumption + 1_000 + 500);
    expect(second).toBeCloseTo(secondExpected, 4);
  });

  it('menghitung rata-rata bergerak dan menjaga invarian nilai persediaan', () => {
    const first = movingAverageCost({
      currentStock: 0,
      currentCost: 0,
      incomingQuantity: 10,
      incomingUnitCost: 1_000,
    });
    expect(first).toBe(1_000);

    let quantity = 10;
    let value = 10 * 1_000;

    const second = movingAverageCost({
      currentStock: quantity,
      currentCost: first,
      incomingQuantity: 10,
      incomingUnitCost: 3_000,
    });
    quantity += 10;
    value += 10 * 3_000;
    expect(second).toBe(2_000);

    // Konsumsi 5 unit memakai rata-rata saat ini.
    const consumption = 5 * second;
    quantity -= 5;
    value -= consumption;

    expect(quantity).toBe(15);
    expect(value).toBe(30_000);
    // Invarian: saldo awal + pembelian - HPP = persediaan akhir
    expect(10_000 + 30_000 - consumption).toBe(value);
  });
});
