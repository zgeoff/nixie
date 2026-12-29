import { done } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { NARROWS_PLACES, PLACE_SUBJECT_TYPE } from '../constants.ts';
import { readRow } from '../state/read-row.ts';
import type { PlacesScope } from '../types.ts';
import { describePlaceRefusal } from './describe-place-refusal.ts';
import { placeFields } from './place-fields.ts';
import { placeRefusal } from './place-refusal.ts';
import type { PlaceRefusal } from './place-refusal.ts';
import { readPlaceFields } from './read-place-fields.ts';

const input = z.strictObject({
  placeID: placeFields.placeID,
  name: placeFields.name.nullable().describe('The new name, or null for none.'),
});

// Names a place for you. The name decides nothing.
export function buildRenamePlace(): Operation<
  PlacesScope,
  z.output<typeof input>,
  null,
  PlaceRefusal
> {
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
        ...(await readPlaceFields(tx, asked.placeID)),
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
        payload: { name: asked.name },
      });

      return done(null);
    },
  };
}

type AskedTx = Pick<ReadTx<PlacesScope>, 'db' | 'fingerprint'>;

async function readRefusal(tx: AskedTx, placeID: string): Promise<PlaceRefusal | null> {
  const row = await readRow(tx, { placeID });

  if (row === undefined) {
    return { kind: 'missing' };
  }

  return null;
}
