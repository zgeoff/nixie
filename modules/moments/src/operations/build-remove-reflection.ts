import { done, refuse } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import type { HeldQuery } from '@heynixie/versions';
import { z } from 'zod';
import { ERASES_MOMENT, MOMENT_TYPE } from '../constants.ts';
import { momentTarget } from '../inputs/constants.ts';
import { readAsked } from '../reads/read-asker.ts';
import { readChangeableMoment } from '../reads/read-changeable-moment.ts';
import type { MomentLookup } from '../reads/read-changeable-moment.ts';
import type { MomentParts, MomentScope } from '../types.ts';
import { describeMomentRefusal, momentRefusal } from './moment-refusal.ts';
import { readShownTitle } from './read-shown-title.ts';
import { versionOutput } from './version-output.ts';
import { writeMomentEdit } from './write-moment-edit.ts';

const removeInput = z.strictObject({
  ...momentTarget,
  reflectionID: z.string().describe('The reflection to remove.'),
});

export function buildRemoveReflection(parts: MomentParts) {
  return parts.kit.operation({
    description: 'Removes a reflection from a moment.',
    input: removeInput,
    output: versionOutput,
    refusal: momentRefusal,
    describeRefusal: describeMomentRefusal,
    check: async (input, tx) => {
      const asked = await readAsked(tx, parts.options, { actor: tx.action.actor, input });
      const found = await readRemovable(tx, parts, asked);

      return found.kind === 'refused' ? found : undefined;
    },
    impact: (input) => ({ ...ERASES_MOMENT, uses: [{ type: MOMENT_TYPE, id: input.momentID }] }),
    describe: async (input, tx) => {
      const shown = await readShownTitle(tx, parts, input.momentID);

      // only the user reads a card
      const asker = { agents: parts.options.agents, reach: { kind: 'every' } } as const;

      const found = await readRemovable(tx, parts, { ...input, asker });

      const removed =
        found.kind === 'refused'
          ? undefined
          : found.moment.body.reflections.find((one) => one.reflectionID === input.reflectionID);

      return {
        sentence: `Remove a reflection from ${shown.name}`,
        fields: removed === undefined ? [] : [{ label: 'Reflection', value: removed.text }],
        approveLabel: 'Remove',
        basis: shown.basis,
      };
    },
    sources: () => [],
    apply: async (tx, input) => {
      const asked = await readAsked(tx, parts.options, { actor: tx.action.actor, input });
      const found = await readRemovable(tx, parts, asked);

      if (found.kind === 'refused') {
        return found;
      }

      const body = found.moment.body;

      const version = await writeMomentEdit(tx, parts, found.moment, {
        ...body,
        reflections: body.reflections.filter((one) => one.reflectionID !== input.reflectionID),
      });

      return done({ version });
    },
  });
}

type RemoveInput = z.infer<typeof removeInput>;

async function readRemovable(
  tx: ReadTx<MomentScope>,
  parts: MomentParts,
  input: RemoveInput & { readonly asker: HeldQuery },
): Promise<MomentLookup> {
  const found = await readChangeableMoment(tx, parts, input);

  if (found.kind === 'refused') {
    return found;
  }

  return found.moment.body.reflections.some((one) => one.reflectionID === input.reflectionID)
    ? found
    : refuse({ kind: 'no-such-reflection' });
}
