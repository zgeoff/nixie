import type { Press } from '../act/types.ts';
import { useSecretPress } from '../act/use-secret-press.ts';

// A button that shows one saved secret. A locked secret takes your passkey each time.
export function useReveal(): Press<'secrets.reveal'> {
  return useSecretPress('secrets.reveal');
}
