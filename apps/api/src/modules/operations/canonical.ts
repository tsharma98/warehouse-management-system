import { createHash } from 'node:crypto';

/**
 * Deterministic JSON of a schema-validated command payload (D-024): object keys sorted, absent
 * (`undefined`) properties omitted, array order kept. Only JSON values are accepted, so two
 * payloads canonicalize equally exactly when they are the same JSON document.
 */
export function canonicalJson(value: unknown): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'string':
      return JSON.stringify(value);
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      if (!Number.isFinite(value)) throw new TypeError('Non-finite numbers are not JSON values.');
      return JSON.stringify(value);
    case 'object': {
      if (Array.isArray(value)) {
        const items: string[] = [];
        // Index loop, not map(): holes in sparse arrays must be rejected, not skipped.
        for (let index = 0; index < value.length; index++) {
          const item: unknown = value[index];
          if (item === undefined) throw new TypeError('Arrays must not contain undefined or holes.');
          items.push(canonicalJson(item));
        }
        return `[${items.join(',')}]`;
      }
      const prototype: unknown = Object.getPrototypeOf(value);
      if (prototype !== Object.prototype && prototype !== null) {
        throw new TypeError('Only plain objects are JSON values (no Date, Map or class instances).');
      }
      const record = value as Record<string, unknown>;
      const keys = Object.keys(record)
        .filter((key) => record[key] !== undefined)
        .sort();
      return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(',')}}`;
    }
    default:
      throw new TypeError(`A ${typeof value} is not a JSON value.`);
  }
}

/** SHA-256 hex of the canonical payload: the request hash stored on an operation. */
export function payloadHash(payload: unknown): string {
  return createHash('sha256').update(canonicalJson(payload), 'utf8').digest('hex');
}
