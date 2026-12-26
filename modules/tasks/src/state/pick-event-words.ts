import { UnreadableEventError } from '@heynixie/kernel';
import type { PayloadOpened } from '@heynixie/kernel';

// What an opened event says, read by its kind's parser, or null once that was erased, when it is
// damaged, or when it doesn't fit its kind. One task that can't be read never holds up the others.
export function pickEventWords<Words>(
  opened: PayloadOpened | undefined,
  parse: (payload: unknown) => Words,
): Words | null {
  if (opened?.kind !== 'present') {
    return null;
  }

  try {
    return parse(opened.payload);
  } catch (error) {
    if (error instanceof UnreadableEventError) {
      return null;
    }

    throw error;
  }
}
