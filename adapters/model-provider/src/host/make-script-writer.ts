import type { RequestGuest } from '@heynixie/agent';
import { MODEL_GUEST_PATH } from '../constants.ts';

export type ScriptWriter = (guest: RequestGuest) => Promise<void>;

// Writes the guest script to each sandbox at its first use in this process, because a sandbox that
// outlived the last process may hold an older one. Two requests in one sandbox share one write, so
// neither changes the script under a guest that starts from it.
export function makeScriptWriter(script: Uint8Array<ArrayBuffer>): ScriptWriter {
  const writes = new Map<string, Promise<void>>();

  return async (guest) => {
    const writing =
      writes.get(guest.sandboxID) ?? guest.copyIn([{ path: MODEL_GUEST_PATH, content: script }]);

    writes.set(guest.sandboxID, writing);

    try {
      await writing;
    } catch (error) {
      if (writes.get(guest.sandboxID) === writing) {
        writes.delete(guest.sandboxID);
      }

      throw error;
    }
  };
}
