/** Semantic meaning of a colour. Colour never stands alone: it always accompanies a word or an icon. */
export type Tone = 'neutral' | 'info' | 'good' | 'warn' | 'bad';

/** Small labels (Badge). Approved UX-02 foreground/background pairs (index.css). */
export const BADGE_TONES: Record<Tone, string> = {
  neutral: 'bg-neutral-subtle text-neutral ring-neutral/20',
  info: 'bg-info-subtle text-info ring-info/20',
  good: 'bg-success-subtle text-success ring-success/20',
  warn: 'bg-warning-subtle text-warning ring-warning/25',
  bad: 'bg-error-subtle text-error ring-error/20',
};

/** Messages and highlighted panels (Notice). */
export const PANEL_TONES: Record<Tone, string> = {
  neutral: 'border-border bg-card text-foreground',
  info: 'border-info/25 bg-info-subtle text-foreground',
  good: 'border-success/25 bg-success-subtle text-foreground',
  warn: 'border-warning/35 bg-warning-subtle text-foreground',
  bad: 'border-error/35 bg-error-subtle text-foreground',
};

/** Icons and dots beside text. */
export const MARK_TONES: Record<Tone, string> = {
  neutral: 'text-muted-foreground',
  info: 'text-info',
  good: 'text-success',
  warn: 'text-warning',
  bad: 'text-error',
};
