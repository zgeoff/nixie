import { toSentenceStart } from '@heynixie/agent';
import { done, refuse } from '@heynixie/kernel';
import type { ApplyTx, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { ERASES_MOMENT, MOMENT_TYPE } from '../constants.ts';
import { momentTarget } from '../inputs/constants.ts';
import { MOMENT_MESSAGE_TYPES } from '../messages/moment-message-types.ts';
import { readChangeableMoment } from '../reads/read-changeable-moment.ts';
import type { MomentID, MomentParts, MomentScope } from '../types.ts';
import { describeMomentRefusal, momentRefusal } from './moment-refusal.ts';
import type { MomentRefusal } from './moment-refusal.ts';
import { readShownTitle } from './read-shown-title.ts';

const forgetInput = z.strictObject(momentTarget);

const forgetOutput = z.strictObject({
  // A damaged record hid what it links to, so something that quotes the moment may stay.
  mayLeaveQuotes: z.literal(true).exactOptional(),
});

// Erases every version of the moment, its copies of the tool uses, its links and the message that
// told of it. The conversation it is from stays.
export function buildForget(parts: MomentParts) {
  return parts.kit.operation({
    description:
      'Forgets a moment: erases its title, note, reflections and copied tool results. The conversation it is from stays.',
    input: forgetInput,
    output: forgetOutput,
    refusal: momentRefusal,
    describeRefusal: describeMomentRefusal,
    check: async (input, tx) => {
      const refusal = await readForgetRefusal(tx, parts, input);

      return refusal === null ? undefined : refuse(refusal);
    },
    impact: (input) => ({ ...ERASES_MOMENT, uses: [{ type: MOMENT_TYPE, id: input.momentID }] }),
    describe: async (input, tx) => {
      const shown = await readShownTitle(tx, parts, input.momentID);

      return {
        sentence: `Forget ${shown.name}, for good`,
        fields: [],
        approveLabel: 'Forget',
        basis: shown.basis,
      };
    },
    sources: () => [],
    apply: async (tx, input) => {
      const refusal = await readForgetRefusal(tx, parts, input);

      if (refusal !== null) {
        return refuse(refusal);
      }

      const erased = await tx.forget({ type: MOMENT_TYPE, id: input.momentID });

      if (parts.options.tellsForgets) {
        await tellConversation(tx, parts, input.momentID);
      }

      const left = erased.mayLeaveQuotes === true ? ({ mayLeaveQuotes: true } as const) : {};

      return done(left);
    },
  });
}

// A damaged moment can still be forgotten, so the user can always clear one that will not open.
async function readForgetRefusal(
  tx: ReadTx<MomentScope>,
  parts: MomentParts,
  input: z.infer<typeof forgetInput>,
): Promise<MomentRefusal | null> {
  const found = await readChangeableMoment(tx, parts, input);

  return found.kind === 'refused' && found.refusal.kind !== 'damaged' ? found.refusal : null;
}

// The message holds no word of the moment and copies nothing, so it outlives the forget.
async function tellConversation(
  tx: ApplyTx<MomentScope, never>,
  parts: MomentParts,
  momentID: MomentID,
): Promise<void> {
  const options = parts.options;

  await parts.messages.deliver(tx.wired, options.conversationThreadID, 'forgotten', {
    key: `forgotten/${momentID}`,
    value: MOMENT_MESSAGE_TYPES.forgotten.value.parse({
      momentID,
      ownerName: toSentenceStart(options.ownerName),
    }),
    copies: [],
    wake: false,
  });
}
