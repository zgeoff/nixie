import type { Press } from '../act/types.ts';
import { useUnkeptPress } from './use-unkept-press.ts';

// A button that shows one saved secret. nixie keeps no copy of its answer, and a locked secret takes
// your passkey each time. Keep the value in the state of the part that shows it and nowhere else.
export function useReveal(): Press<'secrets.reveal'> {
  return useUnkeptPress('secrets.reveal', () => null);
}
