import { done } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { NARROWS_PLACES, PLACE_SUBJECT_TYPE } from '../constants.ts';
import { readRow } from '../state/read-row.ts';
import { writeRemoved } from '../state/write-removed.ts';
import type { PlacesScope } from '../types.ts';
import { describePlaceRefusal } from './describe-place-refusal.ts';
import { placeFields } from './place-fields.ts';
import { placeRefusal } from './place-refusal.ts';
import type { PlaceRefusal } from './place-refusal.ts';
import { readPlaceFields } from './read-place-fields.ts';
import { toPlaceID } from './to-place-id.ts';

const input = z.strictObject({ placeID: placeFields.placeID });

// Takes a known place off the list. A blocked one stays, because taking it off would lift the block.
export function buildRemovePlace(): Operation<
  PlacesScope,
  z.output<typeof input>,
  null,
  PlaceRefusal
> {
  return {
    description:
      'Takes a known place off the list of places, at once. Use it when {{ owner.name }} no longer wants the place known. A blocked place is refused, because taking it off would lift the block. Use places_lift_block for that.',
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
      sentence: 'Take a place off the list',
      fields: await readPlaceFields(tx, asked.placeID),
    }),
    apply: async (tx, asked) => {
      const refusal = await readRefusal(tx, asked.placeID);

      if (refusal !== null) {
        return { kind: 'refused', refusal };
      }

      await writeRemoved(tx, asked.placeID);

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

  return row.level === 'blocked' ? { kind: 'blocked', placeID: toPlaceID(row.place_id) } : null;
}
