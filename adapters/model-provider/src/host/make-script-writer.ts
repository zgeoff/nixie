import type { RequestGuest } from '@heynixie/agent';
import { MODEL_GUEST_PATH } from '../constants.ts';

export type ScriptWriter = (key: string, guest: RequestGuest) => Promise<void>;

interface ScriptWrite {
  readonly sandboxID: string;
  readonly writing: Promise<void>;
}

// Writes the guest script to each sandbox at its first use in this process, because a sandbox that
// outlived the last process may hold an older one. Two requests in one sandbox share one write, so
// neither changes the script under a guest that starts from it.
export function makeScriptWriter(script: Uint8Array<ArrayBuffer>): ScriptWriter {
  const writes = new Map<string, ScriptWrite>();

  return async (key, guest) => {
    const last = writes.get(key);

    if (last?.sandboxID === guest.sandboxID) {
      return last.writing;
    }

    const write = {
      sandboxID: guest.sandboxID,
      writing: guest.copyIn([{ path: MODEL_GUEST_PATH, content: script }]),
    };

    writes.set(key, write);

    try {
      await write.writing;
    } catch (error) {
      if (writes.get(key) === write) {
        writes.delete(key);
      }

      throw error;
    }
  };
}
