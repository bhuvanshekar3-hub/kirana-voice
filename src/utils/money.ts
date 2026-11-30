/**
 * Converts rupees (number or numeric string like "14" or "14.50") to integer paise.
 * Returns null if invalid or negative.
 */
export function rupeesToPaise(input: number | string): number | null {
  const raw = typeof input === 'number' ? String(input) : input.trim();
  if (!raw || !/^\d+(\.\d{1,2})?$/.test(raw)) {
    return null;
  }
  const [rupeesPart, paisePart = ''] = raw.split('.');
  const rupees = Number(rupeesPart);
  const paise = Number(paisePart.padEnd(2, '0'));
  if (!Number.isSafeInteger(rupees) || !Number.isSafeInteger(paise)) {
    return null;
  }
  const total = rupees * 100 + paise;
  return total >= 0 ? total : null;
}

/**
 * Computes line total in integer paise. Rejects non-positive quantities.
 */
export function calculateLineTotalPaise(
  unitPricePaise: number,
  quantity: number
): number {
  if (
    !Number.isSafeInteger(unitPricePaise) ||
    !Number.isSafeInteger(quantity) ||
    unitPricePaise < 0 ||
    quantity <= 0
  ) {
    throw new Error('Invalid price or quantity for deterministic paise calculation');
  }
  return unitPricePaise * quantity;
}

/**
 * Formats integer paise as Indian Rupee display text (e.g., 1400 -> "₹14.00" or "₹14").
 */
export function formatPaise(paise: number, trimWholeDecimals = true): string {
  const safePaise = Number.isFinite(paise) ? Math.round(paise) : 0;
  const sign = safePaise < 0 ? '-' : '';
  const absPaise = Math.abs(safePaise);
  const rupees = Math.floor(absPaise / 100);
  const remPaise = absPaise % 100;

  if (trimWholeDecimals && remPaise === 0) {
    return `${sign}₹${rupees.toLocaleString('en-IN')}`;
  }
  return `${sign}₹${rupees.toLocaleString('en-IN')}.${String(remPaise).padStart(2, '0')}`;
}