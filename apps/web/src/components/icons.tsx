import type { SVGProps } from 'react';
import { cn } from '@/lib/utils';

/** One small stroke-icon set (24-unit grid), inlined so the app needs no icon dependency. */
const PATHS = {
  overview: 'M3 3h8v10H3z M13 3h8v6h-8z M13 13h8v8h-8z M3 17h8v4H3z',
  inbound: 'M12 3v11 M7.5 10 12 14.5 16.5 10 M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  orders: 'M8 4h8v3H8z M16 5h2a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2 M8 12h8 M8 16h5',
  tasks: 'm3 6 1.5 1.5L7 5 m-4 8 1.5 1.5L7 12 m-4 8 1.5 1.5L7 19 M11 6.5h10 M11 13h10 M11 19.5h10',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4.5 20.5a7.5 7.5 0 0 1 15 0',
  alert: 'M12 3.5 2.5 20h19z M12 10v4.5 M12 17.3v.1',
  box: 'm12 2.8 8.5 4.7v9L12 21.2l-8.5-4.7v-9z M3.8 7.6 12 12.2l8.2-4.6 M12 12.2v9',
  adjust: 'M5 4v7 M5 15v5 M2.5 11.5h5 M12 4v3 M12 11v9 M9.5 8h5 M19 4v9 M19 17v3 M16.5 14.5h5',
  chart: 'M4 4v16h16 M8 16v-4 M12.5 16V8 M17 16v-6',
  location: 'M12 21.5s7-6.2 7-11.6a7 7 0 1 0-14 0c0 5.4 7 11.6 7 11.6z M12 12.4a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2z',
  floorPlan: 'M3 4h18v16H3z M3 11h7 M10 4v10 M14.5 20v-9 M14.5 11H21',
  zone: 'M3.5 3.5h7v7h-7z M13.5 3.5h7v7h-7z M3.5 13.5h7v7h-7z M13.5 13.5h7v7h-7z',
  tag: 'M3.5 11.7V4.5a1 1 0 0 1 1-1h7.2L20.5 12.3 12.3 20.5z M8 8v.1',
  history: 'M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.4 M3.5 3.5v5h5 M12 7.5V12l3.2 2',
  menu: 'M4 6.5h16 M4 12h16 M4 17.5h16',
  close: 'M6 6l12 12 M18 6 6 18',
  plus: 'M12 5v14 M5 12h14',
  minus: 'M5 12h14',
  check: 'm5 12.5 4.5 4.5L19 7.5',
  checkCircle: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z m-4-8.7 2.8 2.8L16 9.7',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 11v5 M12 8v.1',
  stop: 'M8.3 3h7.4L21 8.3v7.4L15.7 21H8.3L3 15.7V8.3z M12 8v5 M12 16v.1',
  arrowRight: 'M5 12h14 M13 6l6 6-6 6',
  arrowLeft: 'M19 12H5 M11 6l-6 6 6 6',
  chevronRight: 'm9 5.5 6.5 6.5L9 18.5',
  chevronDown: 'm5.5 9 6.5 6.5L18.5 9',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z m5-2 4.5 4.5',
  refresh: 'M20 11.5A8 8 0 0 0 5.6 7L3.5 9.2 M3.5 4v5.2h5.2 M4 12.5A8 8 0 0 0 18.4 17l2.1-2.2 M20.5 20v-5.2h-5.2',
  camera: 'M3.5 8.5A1.5 1.5 0 0 1 5 7h2.5L9 4.5h6L16.5 7H19a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z M12 16a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  scan: 'M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8 M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8 M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16 M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16 M8 8.5v7 M12 8.5v7 M16 8.5v7',
  inspect: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13z m4.7-1.8 5.3 5.3 M7.8 10.6l2 2 3.6-3.8',
  putaway: 'M3.5 4v16 M20.5 4v16 M3.5 12h17 M3.5 19h17 M8 7.5h8V12H8z',
  pick: 'M3.5 5H6l2.2 10.5h9.6L20 8H7 M9.5 20v.1 M16.5 20v.1',
  pack: 'M4 8h16v11.5H4z M4 8l2.5-4h11L20 8 M12 4v4 M9.5 12.5h5',
  stage: 'M12 3 3.5 7.5 12 12l8.5-4.5z m-8.5 9L12 16.5l8.5-4.5 m-17 4.5L12 21l8.5-4.5',
  truck: 'M2.5 5.5h11.5V17H2.5z M14 9.5h4l3.5 3.8V17H14z M6.5 19.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4z M17.5 19.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  recover: 'M8.5 5 4 9.5 8.5 14 M4 9.5h10a6 6 0 0 1 0 12h-3',
  replenish: 'M3.5 20.5h17 M3.5 14.5h17 M6 14.5V4.5h5v10 M16.5 12V3.5 M13.5 6.5l3-3 3 3',
  edit: 'M4 20h4.2L19.5 8.7l-4.2-4.2L4 15.8z M13 7l4.2 4.2',
  lock: 'M6 11h12v9.5H6z M8.5 11V7.5a3.5 3.5 0 0 1 7 0V11',
  cold: 'M12 2.5v19 M3.8 7.25l16.4 9.5 M3.8 16.75l16.4-9.5 M9.5 4.5 12 6.5l2.5-2 M9.5 19.5 12 17.5l2.5 2',
  chemical: 'M9.5 3h5 M10.5 3v6.2L5 19a1.4 1.4 0 0 0 1.2 2h11.6a1.4 1.4 0 0 0 1.2-2l-5.5-9.8V3 M7.3 15h9.4',
  signOut: 'M9.5 4H5.5A1.5 1.5 0 0 0 4 5.5v13A1.5 1.5 0 0 0 5.5 20h4 M15 8l4.5 4L15 16 M19.5 12h-10',
} as const;

export type IconName = keyof typeof PATHS;

/** Decorative by default (hidden from assistive technology): the text beside it carries the meaning. */
export function Icon({ name, className, ...props }: { name: IconName } & SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className={cn('size-4 shrink-0', className)} {...props}>
      <path d={PATHS[name]} />
    </svg>
  );
}
