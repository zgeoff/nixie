import type { PayloadOpened } from '@heynixie/kernel';

// The named text field of an opened event, or null once erased or damaged.
export function findEventText(opened: PayloadOpened | undefined, field: string): string | null {
  const text = opened?.kind === 'present' ? opened.payload[field] : undefined;

  return typeof text === 'string' ? text : null;
}
