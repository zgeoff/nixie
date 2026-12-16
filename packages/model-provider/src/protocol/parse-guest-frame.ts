import { isRecord } from '@zgeoff/std';
import { parseProviderEvent } from '../host/parse-provider-event.ts';
import { isRequestNumber } from './is-request-number.ts';
import type { GuestFrame } from './types.ts';

// The host's check on each frame from the untrusted guest: one event in the exact shape the loop
// reads, for a numbered request.
export function parseGuestFrame(frame: unknown): GuestFrame | null {
  if (!isRecord(frame) || !isRequestNumber(frame['request'])) {
    return null;
  }

  const event = parseProviderEvent(frame);

  return event === null ? null : { ...event, request: frame['request'] };
}
