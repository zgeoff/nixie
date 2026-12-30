import type { Press } from '../act/types.ts';
import { usePress } from '../act/use-press.ts';

// A button that shows one saved secret. A locked secret takes your passkey each time.
export function useReveal(): Press<'secrets.reveal'> {
  return usePress('secrets.reveal', null, 'none');
}
