import { done } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { PLACE_SUBJECT_TYPE, WIDENS_PLACES } from '../constants.ts';
import { readRow } from '../state/read-row.ts';
import { writeLevel } from '../state/write-level.ts';
import { writeRemoved } from '../state/write-removed.ts';
import type { PlacesScope } from '../types.ts';
import { describePlaceRefusal } from './describe-place-refusal.ts';
import { placeFields } from './place-fields.ts';
import { placeRefusal } from './place-refusal.ts';
import type { PlaceRefusal } from './place-refusal.ts';
import { readPlaceFields } from './read-place-fields.ts';

const input = z.strictObject({
  placeID: placeFields.placeID,
  becomes: z
    .enum(['known', 'removed'])
    .describe('What becomes of the place once the block is gone.'),
});

// Lets nixie reach a blocked place again. It widens access, so the assistant's lift goes on a card.
export function buildLiftBlock(): Operation<
  PlacesScope,
  z.output<typeof input>,
  null,
  PlaceRefusal
> {
  return {
    description:
      'Lifts a block, so nixie may reach the place again, and then marks it known or takes it off the list. Use it when {{ owner.name }} wants a blocked place back. Find its ID with places_list.',
    input,
    output: z.null(),
    refusal: placeRefusal,
    describeRefusal: describePlaceRefusal,
    check: async (asked, tx) => {
      const refusal = await readRefusal(tx, asked.placeID);

      return refusal === null ? undefined : { kind: 'refused', refusal };
    },
    impact: (asked) => ({
      ...WIDENS_PLACES,
      uses: [{ type: PLACE_SUBJECT_TYPE, id: asked.placeID }],
    }),
    describe: async (asked, tx) => ({
      sentence:
        asked.becomes === 'known' ? 'Lift a block and mark the place known' : 'Lift a block',
      fields: await readPlaceFields(tx, asked.placeID),
    }),
    apply: async (tx, asked) => {
      const refusal = await readRefusal(tx, asked.placeID);

      if (refusal !== null) {
        return { kind: 'refused', refusal };
      }

      await (asked.becomes === 'known'
        ? writeLevel(tx, asked.placeID, 'known')
        : writeRemoved(tx, asked.placeID));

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

  return row.level === 'blocked' ? null : { kind: 'not-blocked' };
}
