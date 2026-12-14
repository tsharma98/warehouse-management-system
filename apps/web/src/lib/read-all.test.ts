import { afterEach, expect, it, vi } from 'vitest';
import { readAll } from './read-all';

const schema = { parse: (value: unknown) => value as { items: { id: string }[]; page: { limit: number; offset: number; total: number } } };
const serve = (total: number, size = 200) =>
  vi.stubGlobal('fetch', (path: string) => {
    const offset = Number(new URL(path, 'http://x').searchParams.get('offset'));
    const items = Array.from({ length: Math.max(0, Math.min(size, total - offset)) }, (_, index) => ({ id: `${offset + index}` }));
    return Promise.resolve(Response.json({ items, page: { limit: size, offset, total } }));
  });
afterEach(() => vi.unstubAllGlobals());

it('reads every page, with and without other filters', async () => {
  serve(450);
  expect(await readAll('/list', schema)).toMatchObject({ total: 450, complete: true, items: { length: 450 } });
  expect((await readAll('/list?status=OPEN', schema)).items).toHaveLength(450);
});

it('stops at its limit and says that the list is incomplete', async () => {
  serve(2_100);
  expect(await readAll('/list', schema)).toMatchObject({ total: 2_100, complete: false, items: { length: 2_000 } });
});

it('handles an empty list', async () => {
  serve(0);
  expect(await readAll('/list', schema)).toEqual({ items: [], total: 0, complete: true });
});
