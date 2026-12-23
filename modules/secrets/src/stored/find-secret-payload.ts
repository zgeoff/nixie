import { UnreadableEventError } from '@heynixie/kernel';
import type { PayloadOpened } from '@heynixie/kernel';
import { parseSecretPayload } from './parse-secret-payload.ts';
import type { SecretPayload } from './types.ts';

// What one version seals, or null when it is erased, damaged or can't be read. For a caller that
// goes on without it, such as a list. A use that sends the value throws instead.
export function findSecretPayload(
  eventKind: string,
  opened: PayloadOpened | undefined,
): SecretPayload | null {
  if (opened?.kind !== 'present') {
    return null;
  }

  try {
    return parseSecretPayload(eventKind, opened.payload);
  } catch (error) {
    if (error instanceof UnreadableEventError) {
      return null;
    }

    throw error;
  }
}
