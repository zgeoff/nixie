import type { SealedRecord } from '../log/read-envelope.ts';
import { openPayload } from '../log/read-envelope.ts';
import type { KeyRing, PayloadRead } from '../types.ts';
import { ReplayError } from './replay-error.ts';

export function openReplayPayload(
  keyRing: KeyRing,
  eventID: string,
  record: SealedRecord | undefined,
): PayloadRead {
  try {
    return openPayload(keyRing, record);
  } catch {
    throw new ReplayError(eventID, `payload could not be opened for event ${eventID}`);
  }
}
