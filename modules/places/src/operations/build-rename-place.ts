import { done } from '@heynixie/kernel';
import type { ActionOrigin, Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { NARROWS_PLACES, PLACE_SUBJECT_TYPE } from '../constants.ts';
import { readRow } from '../state/read-row.ts';
import type { PlacesOptions, PlacesScope } from '../types.ts';
import { describePlaceRefusal } from './describe-place-refusal.ts';
import { placeFields } from './place-fields.ts';
import { placeRefusal } from './place-refusal.ts';
import type { PlaceRefusal } from './place-refusal.ts';
import { readIsPageClosed } from './read-is-page-closed.ts';
import { readPlaceLine } from './read-place-line.ts';
import { toOneLine } from './to-one-line.ts';

const input = z.strictObject({
  placeID: placeFields.placeID,
  name: placeFields.name.nullable().describe('The new name, or null for none.'),
});

type AskedTx = Pick<ReadTx<PlacesScope>, 'db' | 'fingerprint' | 'wired'> & {
  readonly action: Pick<ActionOrigin, 'actor'>;
};

// Names a place for you. The name decides nothing.
export function buildRenamePlace(
  options: PlacesOptions,
): Operation<PlacesScope, z.output<typeof input>, null, PlaceRefusal> {
  const readRefusal = async (tx: AskedTx, placeID: string): Promise<PlaceRefusal | null> => {
    const isClosed = await readIsPageClosed(tx, options);

    if (isClosed) {
      return { kind: 'assistant-acting' };
    }

    const row = await readRow(tx, { placeID });

    if (row === undefined) {
      return { kind: 'missing' };
    }

    return null;
  };

  return {
    description: 'Gives a place on the list a name, or takes its name away.',
    input,
    output: z.null(),
    refusal: placeRefusal,
    describeRefusal: describePlaceRefusal,
    check: async (asked, tx) => {
      const refusal = await readRefusal(tx, asked.placeID);

      return refusal === null ? undefined : { kind: 'refused', refusal };
    },
    impact: (asked) => ({
      ...NARROWS_PLACES,
      uses: [{ type: PLACE_SUBJECT_TYPE, id: asked.placeID }],
    }),
    describe: async (asked, tx) => ({
      sentence: 'Name a place',
      fields: [
        await readPlaceLine(tx, asked.placeID),
        { label: 'New name', value: asked.name ?? 'none' },
      ],
    }),
    apply: async (tx, asked) => {
      const refusal = await readRefusal(tx, asked.placeID);

      if (refusal !== null) {
        return { kind: 'refused', refusal };
      }

      await tx.append({
        kind: 'places.changed',
        subject: { type: PLACE_SUBJECT_TYPE, id: asked.placeID },
        clear: { isRenamed: true },
        payload: { name: asked.name === null ? null : toOneLine(asked.name) },
      });

      return done(null);
    },
  };
}
