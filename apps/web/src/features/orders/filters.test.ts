import { orderListQuerySchema } from '@wms/contracts';
import { describe, expect, it } from 'vitest';
import { queryString } from '../setup/data';
import { changeOrderFilters, lastPageOffset, ORDER_PAGE_SIZE, orderFilters } from './filters';

const read = (search: string) => orderFilters(new URLSearchParams(search));

describe('orderFilters', () => {
  it('reads every filter the server accepts', () => {
    expect(read('lifecycle=CANCELLING&held=true&q=%20so-1%20&offset=100')).toEqual({ lifecycle: 'CANCELLING', held: true, q: 'so-1', limit: ORDER_PAGE_SIZE, offset: 100 });
    expect(read('held=false').held).toBe(false);
  });

  it('ignores what the server would refuse, so an edited address never fails the page', () => {
    for (const search of ['lifecycle=HELD', 'lifecycle=open', 'held=1', 'offset=-1', 'offset=1.5', 'offset=1e2', 'offset=1000001', 'offset=abc', 'q=%20', `q=${'a'.repeat(100)}`]) {
      const filters = read(search);
      const sent = Object.fromEntries(new URLSearchParams(queryString({ ...filters })));
      expect(orderListQuerySchema.safeParse(sent).success, search).toBe(true);
    }
    expect(read('lifecycle=HELD&held=1&offset=-1')).toEqual({ lifecycle: undefined, held: undefined, q: undefined, limit: ORDER_PAGE_SIZE, offset: 0 });
  });
});

describe('changeOrderFilters', () => {
  const at = (search: string, change: Parameters<typeof changeOrderFilters>[1]) => changeOrderFilters(new URLSearchParams(search), change).toString();

  it('returns to the first page when a filter changes and keeps the other filters', () => {
    expect(at('held=true&offset=100', { lifecycle: 'CANCELLING' })).toBe('held=true&lifecycle=CANCELLING');
    expect(at('q=SO&offset=50', { q: '' })).toBe('');
  });

  it('keeps the filters when only the page changes', () => {
    expect(at('held=false&q=SO', { offset: 50 })).toBe('held=false&q=SO&offset=50');
    expect(at('held=false&offset=50', { offset: 0 })).toBe('held=false');
  });
});

describe('lastPageOffset', () => {
  it.each([[0, 0], [1, 0], [50, 0], [51, 50], [200, 150], [205, 200]])('%i orders', (total, offset) => {
    expect(lastPageOffset(total, 50)).toBe(offset);
  });
});
