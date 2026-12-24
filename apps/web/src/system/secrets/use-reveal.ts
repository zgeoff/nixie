import type { Press } from '../act/types.ts';
import { useSecretPress } from '../act/use-secret-press.ts';

// A button that shows one saved secret. A locked secret takes your passkey each time. Keep the value in
// the state of the part that shows it and nowhere else.
export function useReveal(): Press<'secrets.reveal'> {
  return useSecretPress('secrets.reveal');
}
