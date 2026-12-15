import { describe, expect, it } from 'vitest';
import { locate, NAVIGATION } from './navigation';

describe('manager navigation', () => {
  it('groups every page under the approved sections, each page once', () => {
    expect(NAVIGATION.map((section) => section.title)).toEqual(['Workspace', 'Operations', 'Inventory', 'Planning', 'Warehouse setup', 'Administration']);
    const paths = NAVIGATION.flatMap((section) => section.items.map((item) => item.to));
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths).toHaveLength(15);
  });

  it('locates a page and its sub-pages without confusing neighbours', () => {
    expect(locate('/manager')?.item.label).toBe('Overview');
    expect(locate('/manager/')?.item.label).toBe('Overview');
    expect(locate('/manager/orders/123/edit')).toMatchObject({ section: 'Operations', item: { label: 'Orders' } });
    expect(locate('/manager/my-tasks/tasks/1')?.item.label).toBe('My tasks');
    expect(locate('/manager/replenishment')).toMatchObject({ section: 'Operations', item: { label: 'Replenishment' } });
    expect(locate('/manager/unknown')).toBeNull();
  });
});
