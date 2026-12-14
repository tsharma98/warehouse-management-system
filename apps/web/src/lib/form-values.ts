/**
 * Text-field conversions for master-data forms. Values stay exact: weights are integer grams
 * entered as kilograms with at most 3 decimals; money and metres stay decimal strings (D-026).
 * `undefined` means "not a valid value" so the form can show an error instead of guessing.
 */

const KG = /^(\d{1,13})(?:\.(\d{1,3}))?$/;

/** '' → null; '12.5' → 12500; '0.001' → 1; anything else → undefined. */
export function kgToGrams(text: string): number | null | undefined {
  const value = text.trim();
  if (value === '') return null;
  const match = KG.exec(value);
  if (!match) return undefined;
  const grams = Number(match[1]) * 1000 + Number((match[2] ?? '').padEnd(3, '0'));
  return Number.isSafeInteger(grams) ? grams : undefined;
}

/** 12500 → '12.5'; null → ''. */
export function gramsToKg(grams: number | null): string {
  if (grams === null) return '';
  const whole = Math.trunc(grams / 1000);
  const fraction = String(grams % 1000).padStart(3, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : String(whole);
}

/** '' → null; '120' → 120; anything that is not a whole number → undefined. */
export function wholeNumber(text: string): number | null | undefined {
  const value = text.trim();
  if (value === '') return null;
  if (!/^\d{1,10}$/.test(value)) return undefined;
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : undefined;
}

/** Splits a tag or barcode list on commas, spaces or new lines. */
export function splitList(text: string): string[] {
  return text
    .split(/[\s,]+/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

export const joinList = (items: readonly string[]): string => items.join(', ');

/** '' → null, otherwise the trimmed text. */
export function optionalText(text: string): string | null {
  const value = text.trim();
  return value === '' ? null : value;
}

/** Formats a whole number of grams as kilograms for display, e.g. "1,234.5 kg"; null → "—". */
export function formatKg(grams: number | null): string {
  if (grams === null) return '—';
  return `${(grams / 1000).toLocaleString(undefined, { maximumFractionDigits: 3 })} kg`;
}

/**
 * Zod issues → first message per top-level field (or `form` for whole-object issues), for inline
 * field errors.
 */
export function fieldErrors(issues: readonly { path: readonly PropertyKey[]; message: string }[]): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path.map(String).join('.') || 'form';
    errors[key] ??= issue.message;
  }
  return errors;
}
