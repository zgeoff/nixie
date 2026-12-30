import { toSentenceStart } from '@heynixie/agent';
import { done, refuse } from '@heynixie/kernel';
import type { ApplyTx, ReadTx } from '@heynixie/kernel';
import type { HeldQuery } from '@heynixie/versions';
import { z } from 'zod';
import { ERASES_MOMENT, MOMENT_TYPE, TOOL_USE_TYPE } from '../constants.ts';
import { momentTarget } from '../inputs/constants.ts';
import { MOMENT_MESSAGE_TYPES } from '../messages/moment-message-types.ts';
import { readAsked, readAsker } from '../reads/read-asker.ts';
import { readChangeableMoment } from '../reads/read-changeable-moment.ts';
import { readHeldMoments } from '../reads/read-held-moments.ts';
import type { MomentID, MomentParts, MomentScope } from '../types.ts';
import { describeMomentRefusal, momentRefusal } from './moment-refusal.ts';
import type { MomentRefusal } from './moment-refusal.ts';
import { readShownTitle } from './read-shown-title.ts';

const forgetInput = z.strictObject(momentTarget);
const forgetOutput = z.strictObject({});

export function buildForget(parts: MomentParts) {
  return parts.kit.operation({
    description:
      'Forgets a moment: erases its title, note, reflections and copied tool results. The conversation it is from stays.',
    input: forgetInput,
    output: forgetOutput,
    refusal: momentRefusal,
    describeRefusal: describeMomentRefusal,
    check: async (input, tx) => {
      const asked = await readAsked(tx, parts.options, { actor: tx.action.actor, input });
      const refusal = await readForgetRefusal(tx, parts, asked);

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
      const asked = await readAsked(tx, parts.options, { actor: tx.action.actor, input });
      const refusal = await readForgetRefusal(tx, parts, asked);

      if (refusal !== null) {
        return refuse(refusal);
      }

      const complete = await tx.readIsWhole(['stretches']);

      if (!complete) {
        throw new Error('Restart nixie to rebuild the list of copied tool results and try again.');
      }

      const uses = await tx.db
        .selectFrom('moments_tool_uses')
        .select('subject_id')
        .where('moment_id', '=', input.momentID)
        .execute();

      for (const use of uses) {
        if (use.subject_id === null) {
          throw new Error('nixie could not identify a tool result copied into this moment.');
        }

        await tx.forget({ type: TOOL_USE_TYPE, id: use.subject_id });
      }

      // the conversation hears of it only if its agent could read the moment
      const heard = await readAsker(tx, parts.options, parts.options.threadActor);
      const heardMoments = await readHeldMoments(tx, parts, heard, [input.momentID]);

      const isHeard = heardMoments.has(input.momentID);

      await tx.forget({ type: MOMENT_TYPE, id: input.momentID });

      if (isHeard) {
        await tellConversation(tx, parts, input.momentID);
      }

      return done({});
    },
  });
}

// A damaged moment can still be forgotten, so the user can always clear one that will not open.
async function readForgetRefusal(
  tx: ReadTx<MomentScope>,
  parts: MomentParts,
  input: z.infer<typeof forgetInput> & { readonly asker: HeldQuery },
): Promise<MomentRefusal | null> {
  const found = await readChangeableMoment(tx, parts, input);

  if (found.kind === 'refused' && found.refusal.kind !== 'damaged') {
    return found.refusal;
  }

  const held = await readHeldMoments(tx, parts, input.asker, [input.momentID]);

  // an agent forgets only what it kept
  const isOthers = input.asker.reach.kind === 'agent' && held.get(input.momentID)?.isOwn !== true;

  return isOthers ? { kind: 'not-own' } : null;
}

// The conversation keeps the notice without the moment’s words.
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

    wake: false,
  });
}
