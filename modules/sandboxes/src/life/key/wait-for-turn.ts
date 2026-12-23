import { waitForAbort } from './wait-for-abort.ts';

export async function waitForTurn(before: Promise<unknown>, signal?: AbortSignal): Promise<void> {
  await waitForAbort(before, signal);

  signal?.throwIfAborted();
}
