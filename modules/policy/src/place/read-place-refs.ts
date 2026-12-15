import type { Kysely } from 'kysely';
import { z } from 'zod';
import type { PolicyTables } from '../policy/policy-tables';
import { toMark } from './read-places';
import type { DirectoryMark } from './types';
import { storedPlaceLevels } from './types';

// The place ID and the mark of each marked entry in the directory now, by ID: the list that a
// definitions snapshot holds, never a key. nameSequence names the change record the entry's name
// came from. An entry with no mark holds no keyword, so the list leaves it out.
export interface PlaceRef {
  readonly placeID: string;
  readonly mark: DirectoryMark;
  readonly nameSequence?: number;
}

const levelSchema = z.enum(storedPlaceLevels);

export async function readPlaceRefs(db: Kysely<unknown>): Promise<readonly PlaceRef[]> {
  const rows = await db
    .$extendTables<PolicyTables>()
    .selectFrom('places')
    .leftJoin('place_removals', 'place_removals.place_id', 'places.place_id')
    .select(['places.place_id', 'places.trust', 'places.name_sequence'])
    .where('places.removed_sequence', 'is', null)
    .where('place_removals.removed_sequence', 'is', null)
    .orderBy('places.place_id')
    .execute();

  return rows.flatMap((row) => {
    const mark = toMark(levelSchema.parse(row.trust));

    return mark === null
      ? []
      : [
          {
            placeID: row.place_id,
            mark,
            ...(row.name_sequence === null ? {} : { nameSequence: row.name_sequence }),
          },
        ];
  });
}
