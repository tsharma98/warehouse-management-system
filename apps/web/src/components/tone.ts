/** Semantic meaning of a colour. Colour never stands alone: it always accompanies a word or an icon. */
export type Tone = 'neutral' | 'info' | 'good' | 'warn' | 'bad';

/** Small labels (Badge). */
export const BADGE_TONES: Record<Tone, string> = {
  neutral: 'bg-secondary text-secondary-foreground ring-black/5',
  info: 'bg-blue-50 text-blue-800 ring-blue-600/15',
  good: 'bg-emerald-50 text-emerald-800 ring-emerald-600/20',
  warn: 'bg-amber-50 text-amber-900 ring-amber-600/25',
  bad: 'bg-red-50 text-red-800 ring-red-600/20',
};

/** Messages and highlighted panels (Notice). */
export const PANEL_TONES: Record<Tone, string> = {
  neutral: 'border-border bg-card text-foreground',
  info: 'border-blue-200 bg-blue-50 text-blue-950',
  good: 'border-emerald-200 bg-emerald-50 text-emerald-950',
  warn: 'border-amber-300 bg-amber-50 text-amber-950',
  bad: 'border-red-300 bg-red-50 text-red-950',
};

/** Icons and dots beside text. */
export const MARK_TONES: Record<Tone, string> = {
  neutral: 'text-muted-foreground',
  info: 'text-blue-600',
  good: 'text-emerald-600',
  warn: 'text-amber-600',
  bad: 'text-red-600',
};
