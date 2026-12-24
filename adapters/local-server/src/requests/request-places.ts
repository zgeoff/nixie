import type { PlaceAnswer, PlaceCommand } from '@heynixie/contract/host';
import { requestLongHost } from './request-long-host.ts';
import type { LongHostAnswer } from './request-long-host.ts';

// Each command is a few short transactions, which wait only for the writes before them.
const PLACES_TIMEOUT_MS = 60_000;

// Asks the running host to list the places you know and block, or to change one that you know.
export function requestPlaces(
  socketPath: string,
  send: typeof fetch,
  command: PlaceCommand,
): Promise<LongHostAnswer<PlaceAnswer>> {
  return requestLongHost({
    socketPath,
    send,
    deadlineMs: PLACES_TIMEOUT_MS,
    call: (client, signal) => client.places(command, { signal }),
  });
}
