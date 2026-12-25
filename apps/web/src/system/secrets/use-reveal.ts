import type { Press } from '../act/types.ts';
import { useFreshPress } from '../act/use-fresh-press.ts';

// A button that shows one saved secret, and a locked secret takes your passkey each time. Keep the value
// in the state of the part that shows it and nowhere else.
export function useReveal(): Press<'secrets.reveal'> {
  return useFreshPress('secrets.reveal');
}
