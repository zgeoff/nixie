import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { KEY_CHANGED, SPEECH_SUBJECT_TYPE } from '../constants.ts';
import { readKey } from '../state/read-key.ts';
import type { CallParts, CallsScope } from '../types.ts';

// The secrets service cuts a key out of a reply only from this length.
const LEAST_KEY_CHARS = 8;

const input = z.strictObject({
  key: z
    .string()
    .trim()
    .min(LEAST_KEY_CHARS)
    .max(500)
    .regex(/^[!-~]+$/u, 'paste the key alone, with no space or line break in it')
    .regex(/[^\d.+eE-]/u, 'paste a key that has more in it than a number')
    .describe('The speech service key that {{ owner.name }} provided.'),
});

// Keeps the key with no request, so a wrong one shows at its first call.
export function buildConnect(
  parts: Pick<CallParts, 'options' | 'keys'>,
): Operation<CallsScope, z.output<typeof input>, null> {
  const speech = parts.options.speech;

  return {
    description: `Connects ${speech.name} for calls with {{ owner.name }}, replacing any earlier key. Use it when {{ owner.name }} supplies a key for the service. If the key was pasted in chat, it stays in the conversation.`,
    input,
    output: z.null(),
    secret: { input: ['key'] },
    impact: () => ({
      changesData: true,
      undoable: false,
      widensAccess: true,
      destinations: [],
      contacts: [speech.origin],
    }),
    describe: () => ({
      sentence: `Let ${speech.name} carry your calls`,
      fields: [{ label: 'Address', value: speech.origin }],
    }),
    apply: async (tx, given) => {
      const key = await readKey(tx);

      const secret = { value: given.key, sites: speech.keySites };

      const named =
        key === null
          ? { ...secret, label: `the key of ${speech.name}` }
          : { ...secret, ref: key.ref };

      const kept = await parts.keys.put(tx, named);

      await tx.append({
        kind: KEY_CHANGED,
        subject:
          key === null
            ? tx.newSubject(SPEECH_SUBJECT_TYPE)
            : { type: SPEECH_SUBJECT_TYPE, id: key.subjectID },
        clear: { key: { ref: kept.ref, actionID: tx.action.id } },
      });

      return done(null);
    },
  };
}
