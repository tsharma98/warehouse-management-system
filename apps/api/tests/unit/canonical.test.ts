import { describe, expect, it } from 'vitest';
import { canonicalJson, payloadHash } from '../../src/modules/operations/canonical.js';

describe('canonicalJson', () => {
  it('sorts object keys at every depth, keeps array order and omits undefined properties', () => {
    const a = { z: true, a: [1, { c: null, b: 'x' }], skipped: undefined };
    const b = { a: [1, { b: 'x', c: null }], z: true };
    expect(canonicalJson(a)).toBe('{"a":[1,{"b":"x","c":null}],"z":true}');
    expect(canonicalJson(b)).toBe(canonicalJson(a));
    expect(canonicalJson([2, 1])).not.toBe(canonicalJson([1, 2]));
  });

  it('distinguishes values JSON distinguishes', () => {
    expect(canonicalJson({ by: 1 })).not.toBe(canonicalJson({ by: '1' }));
    expect(canonicalJson({ note: null })).not.toBe(canonicalJson({}));
    expect(canonicalJson('é"\n')).toBe(JSON.stringify('é"\n'));
  });

  it.each([
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['a bigint', 1n],
    ['a Date', new Date(0)],
    ['a Map', new Map()],
    ['a function', () => 1],
    ['undefined at the top level', undefined],
    ['undefined in an array', [1, undefined]],
    // eslint-disable-next-line no-sparse-arrays
    ['a sparse array', [1, , 2]],
    ['a nested Date', { at: new Date(0) }],
  ])('rejects %s', (_label, value) => {
    expect(() => canonicalJson(value)).toThrow(TypeError);
  });
});

describe('payloadHash', () => {
  it('is the SHA-256 hex of the canonical JSON', () => {
    // Reference value from `printf '%s' '{"a":[1,{"b":"x","c":null}],"z":true}' | shasum -a 256`.
    expect(payloadHash({ z: true, a: [1, { c: null, b: 'x' }] })).toBe(
      '66f732baea851f307f5e3ae3fa764a8681299f9f57ccb80b327155bacb36a597',
    );
  });
});
