import { done, refuse } from '@heynixie/kernel';
import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_MOMENT, MOMENT_TYPE } from '../constants.ts';
import { momentTarget, momentText } from '../inputs/constants.ts';
import { readChangeableMoment } from '../reads/read-changeable-moment.ts';
import type { MomentLookup } from '../reads/read-changeable-moment.ts';
import type { MomentParts, MomentScope } from '../types.ts';
import { describeMomentRefusal, momentRefusal } from './moment-refusal.ts';
import { pickTouchedMoments } from './pick-touched-moments.ts';
import { readShownTitle } from './read-shown-title.ts';
import { versionOutput } from './version-output.ts';
import { writeMomentEdit } from './write-moment-edit.ts';

const noteInput = z.strictObject({
  ...momentTarget,
  text: momentText.describe('The whole note, in place of the one before, up to 4,000 characters.'),
});

export function buildNote(parts: MomentParts) {
  return parts.kit.operation({
    description: "Writes {{ owner.name }}'s own note on a moment, in place of the one before.",
    input: noteInput,
    content: ['text'],
    output: versionOutput,
    refusal: momentRefusal,
    describeRefusal: describeMomentRefusal,
    check: async (input, tx) => {
      const found = await readNotable(tx, parts, input, tx.action);

      return found.kind === 'refused' ? found : undefined;
    },
    impact: (input) => ({ ...CHANGES_MOMENT, uses: [{ type: MOMENT_TYPE, id: input.momentID }] }),
    describe: async (input, tx) => {
      const shown = await readShownTitle(tx, parts, input.momentID);

      return {
        sentence: `Write a note on ${shown.name}`,
        fields: [{ label: 'Note', value: input.text }],
        basis: shown.basis,
      };
    },
    sources: pickTouchedMoments,
    apply: async (tx, input) => {
      const found = await readNotable(tx, parts, input, tx.action);

      if (found.kind === 'refused') {
        return found;
      }

      const version = await writeMomentEdit(tx, parts, found.moment, {
        ...found.moment.body,
        note: { text: input.text, atMs: tx.nowMs },
      });

      return done({ version });
    },
  });
}

type NoteInput = z.infer<typeof noteInput>;

async function readNotable(
  tx: ReadTx<MomentScope>,
  parts: MomentParts,
  input: NoteInput,
  action: ActionOrigin | null,
): Promise<MomentLookup> {
  const found = await readChangeableMoment(tx, parts, input, action);

  return found.kind === 'found' && found.moment.body.note?.text === input.text
    ? refuse({ kind: 'unchanged' })
    : found;
}
