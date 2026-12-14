/**
 * pg returns int8 and numeric as strings (ARCHITECTURE §2: never blindly cast SUM to int). This
 * converts an integer aggregate to a JavaScript number only when it is exactly representable and
 * throws otherwise, so an out-of-range total fails loudly instead of being silently rounded.
 */
export function toSafeInteger(value: string | number | bigint | null | undefined, fallback = 0): number {
  if (value === null || value === undefined) return fallback;
  const big = typeof value === 'bigint' ? value : BigInt(typeof value === 'number' ? value : value.trim());
  if (big > BigInt(Number.MAX_SAFE_INTEGER) || big < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new RangeError(`Integer aggregate outside the safe range: ${big}`);
  }
  return Number(big);
}

/** Exact integer from an int8/numeric string; `null` stays `null`. */
export function toBigInt(value: string | number | bigint | null | undefined): bigint | null {
  if (value === null || value === undefined) return null;
  return typeof value === 'bigint' ? value : BigInt(typeof value === 'number' ? value : value.trim());
}

/** A numeric(…, n) string as stored, without trailing zeros after the point (e.g. 12.5000 → 12.5). */
export function trimDecimal(value: string | null): string | null {
  if (value === null) return null;
  return value.includes('.') ? value.replace(/0+$/, '').replace(/\.$/, '') : value;
}
