export function toCents(amount) {
  return Math.round(Number(amount));
}

export function isPositiveInt(value) {
  return Number.isInteger(value) && value > 0;
}

export function calcCommission(paidPriceCents, rate = 0.1) {
  const commission = Math.round(paidPriceCents * rate);
  const sellerNet = paidPriceCents - commission;
  return { commission, sellerNet };
}
