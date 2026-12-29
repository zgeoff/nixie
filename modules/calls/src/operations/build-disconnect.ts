import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { KEY_CHANGED, SPEECH_SUBJECT_TYPE } from '../constants.ts';
import { writeCallEnd } from '../end/write-call-end.ts';
import { readKey } from '../state/read-key.ts';
import { readRunningCall } from '../state/read-running-call.ts';
import type { CallParts, CallsScope } from '../types.ts';

const input = z.strictObject({});

// The key goes in this commit, and with it whatever call was going on.
export function buildDisconnect(
  parts: CallParts,
): Operation<CallsScope, z.output<typeof input>, boolean> {
  const speech = parts.options.speech;

  return {
    description: `Disconnects ${speech.name} by removing its saved key, and returns whether a key was kept. Use it to stop using the speech service. It also ends any active call. To end a call while keeping the service connected, use calls_hang_up.`,
    input,
    output: z.boolean().describe('Whether a key was kept.'),
    impact: () => ({
      changesData: true,
      undoable: false,
      widensAccess: false,
      destinations: [],
    }),
    describe: () => ({ sentence: `Erase the key for ${speech.name}`, fields: [] }),
    apply: async (tx) => {
      const key = await readKey(tx);

      if (key === null) {
        return done(false);
      }

      const running = await readRunningCall(tx);

      if (running !== null) {
        const endedBy = parts.options.isOwner(tx.action.actor) ? 'you' : 'nixie';

        await writeCallEnd(tx, parts, { callID: running.call_id, endedBy });
      }

      await parts.keys.remove(tx, key.ref);

      await tx.append({
        kind: KEY_CHANGED,
        subject: { type: SPEECH_SUBJECT_TYPE, id: key.subjectID },
        clear: { key: null },
      });

      return done(true);
    },
  };
}
