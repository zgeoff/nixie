import { done, refuse } from '@heynixie/kernel';
import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { ERASES_MOMENT, MOMENT_TYPE } from '../constants.ts';
import { momentTarget } from '../inputs/constants.ts';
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
      const found = await readRemovable(tx, parts, input, tx.action);

      return found.kind === 'refused' ? found : undefined;
    },
    impact: (input) => ({ ...ERASES_MOMENT, uses: [{ type: MOMENT_TYPE, id: input.momentID }] }),
    describe: async (input, tx) => {
      const shown = await readShownTitle(tx, parts, input.momentID);
      const found = await readRemovable(tx, parts, input, null);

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
      const found = await readRemovable(tx, parts, input, tx.action);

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
  input: RemoveInput,
  action: ActionOrigin | null,
): Promise<MomentLookup> {
  const found = await readChangeableMoment(tx, parts, input, action);

  if (found.kind === 'refused') {
    return found;
  }

  return found.moment.body.reflections.some((one) => one.reflectionID === input.reflectionID)
    ? found
    : refuse({ kind: 'no-such-reflection' });
}
