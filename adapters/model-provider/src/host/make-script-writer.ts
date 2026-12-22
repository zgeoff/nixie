import type { RequestGuest } from '@heynixie/agent';
import { MODEL_GUEST_PATH } from '../constants.ts';

export type ScriptWriter = (key: string, guest: RequestGuest) => Promise<void>;

// Writes the guest script on a key's first use, because a sandbox that outlived the last process may
// hold an older one, and again whenever the sandbox is new. Two requests in one sandbox share one
// write, so neither changes the script under a guest that starts from it.
export function makeScriptWriter(script: Uint8Array<ArrayBuffer>): ScriptWriter {
  const writes = new Map<string, Promise<void>>();
  const written = new WeakSet<RequestGuest>();

  return async (key, guest) => {
    const shared = guest.isNew && !written.has(guest) ? undefined : writes.get(key);

    if (shared !== undefined) {
      return shared;
    }

    const writing = guest.copyIn([{ path: MODEL_GUEST_PATH, content: script }]);

    written.add(guest);
    writes.set(key, writing);

    try {
      await writing;
    } catch (error) {
      if (writes.get(key) === writing) {
        writes.delete(key);
      }

      throw error;
    }
  };
}
