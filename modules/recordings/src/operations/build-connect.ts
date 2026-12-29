import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { LISTENER_KINDS, LISTENER_SUBJECT_TYPE } from '../constants.ts';
import { readConnection } from '../listener/read-connection.ts';
import type { Keys, Listener, RecordingsScope } from '../types.ts';

// The secrets service cuts a key out of a reply only from this length.
const LEAST_KEY_CHARS = 8;

const connectInput = z.strictObject({
  key: z
    .string()
    .trim()
    .min(LEAST_KEY_CHARS)
    .max(500)
    .regex(/^[!-~]+$/u, 'paste the key alone, with no space or line break in it')
    .regex(/[^\d.+eE-]/u, 'paste a key that has more in it than a number')
    .describe('The key to paste.'),
});

// Keeps the key with no request, so a wrong one shows at its first use.
export function buildConnect(
  listener: Listener,
  keys: Keys,
): Operation<RecordingsScope, z.output<typeof connectInput>, null> {
  return {
    description: `Connects ${listener.name} to listen to recordings, replacing any earlier key. {{ owner.nameAtSentenceStart }} can approve it on a card. A key pasted in chat stays in that transcript.`,
    input: connectInput,
    output: z.null(),
    secret: { input: ['key'] },
    impact: () => ({
      changesData: true,
      undoable: false,
      widensAccess: true,
      destinations: [],
      contacts: [listener.origin],
    }),
    describe: () => ({
      sentence: `Let ${listener.name} listen to recordings`,
      fields: [{ label: 'Address', value: listener.origin }],
    }),
    apply: async (tx, input) => {
      const connection = await readConnection(tx);

      const given = { value: input.key, sites: listener.keySites };

      const secret =
        connection === null
          ? { ...given, label: `the key of ${listener.name}` }
          : { ...given, ref: connection.keyRef };

      const kept = await keys.put(tx, secret);

      await tx.append({
        kind: LISTENER_KINDS.connected,
        subject:
          connection === null
            ? tx.newSubject(LISTENER_SUBJECT_TYPE)
            : { type: LISTENER_SUBJECT_TYPE, id: connection.subjectID },
        clear: { keyRef: kept.ref, actionID: tx.action.id },
      });

      return done(null);
    },
  };
}
