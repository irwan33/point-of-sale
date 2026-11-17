export function movingAverageCost(input: {
  currentStock: number;
  currentCost: number;
  incomingQuantity: number;
  incomingUnitCost: number;
}): number {
  if (input.incomingQuantity <= 0) {
    return input.currentCost;
  }

  const nextQuantity = Math.max(0, input.currentStock) + input.incomingQuantity;
  if (nextQuantity <= 0) {
    return input.incomingUnitCost;
  }

  const value =
    Math.max(0, input.currentStock) * Math.max(0, input.currentCost) +
    input.incomingQuantity * Math.max(0, input.incomingUnitCost);

  return Math.round((value / nextQuantity) * 10_000) / 10_000;
}
