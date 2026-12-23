import type { PayloadOpened } from '@heynixie/kernel';
import { parseSecretPayload } from './parse-secret-payload.ts';
import type { OpenedSecret } from './types.ts';

// What one version seals, or null when it is erased or damaged. For a caller that goes on without
// it, such as a list. A use that sends the value throws instead.
export function findSecretPayload(
  eventKind: string,
  opened: PayloadOpened | undefined,
): OpenedSecret | null {
  return opened?.kind === 'present' ? parseSecretPayload(eventKind, opened.payload) : null;
}
