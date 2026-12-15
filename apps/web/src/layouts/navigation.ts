import type { IconName } from '@/components/icons';

export interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  /** Only the exact path is this page. */
  end?: boolean;
}
export interface NavSection {
  title: string;
  items: NavItem[];
}

/** Manager navigation, grouped by the kind of work. */
export const NAVIGATION: NavSection[] = [
  {
    title: 'Workspace',
    items: [
      { to: '/manager', label: 'Overview', icon: 'overview', end: true },
      { to: '/manager/floor-plan', label: 'Floor plan', icon: 'floorPlan' },
    ],
  },
  {
    title: 'Operations',
    items: [
      { to: '/manager/inbound', label: 'Inbound', icon: 'inbound' },
      { to: '/manager/orders', label: 'Orders', icon: 'orders' },
      { to: '/manager/tasks', label: 'Tasks', icon: 'tasks' },
      { to: '/manager/replenishment', label: 'Replenishment', icon: 'replenish' },
      { to: '/manager/my-tasks', label: 'My tasks', icon: 'user' },
      { to: '/manager/exceptions', label: 'Exceptions', icon: 'alert' },
    ],
  },
  {
    title: 'Inventory',
    items: [
      { to: '/manager/inventory', label: 'Inventory', icon: 'box' },
      { to: '/manager/adjustments', label: 'Adjustments', icon: 'adjust' },
    ],
  },
  { title: 'Planning', items: [{ to: '/manager/planning', label: 'Intelligence & planning', icon: 'chart' }] },
  {
    title: 'Warehouse setup',
    items: [
      { to: '/manager/setup/locations', label: 'Locations', icon: 'location' },
      { to: '/manager/setup/zones', label: 'Zones', icon: 'zone' },
      { to: '/manager/setup/skus', label: 'SKUs', icon: 'tag' },
    ],
  },
  { title: 'Administration', items: [{ to: '/manager/audit', label: 'Audit trail', icon: 'history' }] },
];

/** The section and page a path belongs to, for the header's context line. */
export function locate(pathname: string): { section: string; item: NavItem } | null {
  const path = pathname.replace(/\/+$/, '');
  for (const section of NAVIGATION) {
    for (const item of section.items) {
      if (path === item.to || (!item.end && path.startsWith(`${item.to}/`))) return { section: section.title, item };
    }
  }
  return null;
}
