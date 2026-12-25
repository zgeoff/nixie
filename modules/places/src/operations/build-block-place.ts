import { done } from '@heynixie/kernel';
import type { ActionOrigin, Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { NARROWS_PLACES, PLACE_SUBJECT_TYPE } from '../constants.ts';
import { formatPlace } from '../parse/format-place.ts';
import { parsePlace } from '../parse/parse-place.ts';
import { readRow } from '../state/read-row.ts';
import { writeEntry } from '../state/write-entry.ts';
import { writeLevel } from '../state/write-level.ts';
import type { PlacesOptions, PlacesScope } from '../types.ts';
import { buildBlockFields } from './build-block-fields.ts';
import { describePlaceRefusal } from './describe-place-refusal.ts';
import { openHeldEntries } from './open-held-entries.ts';
import { placeFields, placeOutput } from './place-fields.ts';
import { placeRefusal } from './place-refusal.ts';
import type { PlaceRefusal } from './place-refusal.ts';
import { readIsPageClosed } from './read-is-page-closed.ts';
import { readWantedPlace } from './read-wanted-place.ts';
import type { ReadPlace, WantedPlace } from './read-wanted-place.ts';
import { toPlaceID } from './to-place-id.ts';

const blockInput = z.strictObject({
  place: placeFields.place,
  name: placeFields.name.exactOptional(),
});

type BlockInput = z.output<typeof blockInput>;

type AskedTx = Pick<ReadTx<PlacesScope>, 'db' | 'fingerprint' | 'wired'> & {
  readonly action: Pick<ActionOrigin, 'actor'>;
};

// Blocks a place at once. You may block any place, and the assistant only one on the list, because it
// could otherwise cut nixie off from a place you never named.
export function buildBlockPlace(
  options: PlacesOptions,
): Operation<PlacesScope, BlockInput, z.output<typeof placeOutput>, PlaceRefusal> {
  const readBlockable = async (tx: AskedTx, input: BlockInput): Promise<ReadPlace> => {
    const isClosed = await readIsPageClosed(tx, options);

    if (isClosed) {
      return { kind: 'refused', refusal: { kind: 'assistant-acting' } };
    }

    const read = await readWantedPlace(tx, options, input.place);

    return read.kind === 'refused'
      ? read
      : pickBlockable(read.wanted, options.isYou(tx.action.actor));
  };

  return {
    description:
      "Blocks a place that is on the list, at once, so nixie never reaches it, and returns its ID. Use it when {{ owner.name }} wants nothing more to do with a place. To mark a place known, or to block one that is not on the list, use places_propose. A place that is blocked already is refused, and so is one of {{ owner.name }}'s own.",
    input: blockInput,
    output: placeOutput,
    refusal: placeRefusal,
    describeRefusal: describePlaceRefusal,
    check: async (input, tx) => {
      const read = await readBlockable(tx, input);

      return read.kind === 'refused' ? read : undefined;
    },
    impact: async (input, tx) => {
      const parsed = parsePlace(input.place);

      const row =
        parsed.kind === 'place'
          ? await readRow(tx, { text: formatPlace(parsed.place) })
          : undefined;

      return row === undefined
        ? NARROWS_PLACES
        : { ...NARROWS_PLACES, uses: [{ type: PLACE_SUBJECT_TYPE, id: row.place_id }] };
    },
    describe: async (input, tx) => {
      await openHeldEntries(tx, [input.place]);

      return { sentence: 'Block a place', fields: buildBlockFields(input.place) };
    },
    apply: async (tx, input) => {
      const read = await readBlockable(tx, input);

      if (read.kind === 'refused') {
        return read;
      }

      const wanted = read.wanted;

      if (wanted.row !== null) {
        if (wanted.row.level === 'known') {
          await writeLevel(tx, wanted.row.place_id, 'blocked');
        }

        return done({ placeID: toPlaceID(wanted.row.place_id), isNew: false });
      }

      const placeID = await writeEntry(tx, {
        kind: wanted.place.kind,
        text: wanted.text,
        level: 'blocked',
        name: input.name ?? null,
        addedBy: 'you',
      });

      return done({ placeID: toPlaceID(placeID), isNew: true });
    },
  };
}

function pickBlockable(wanted: WantedPlace, isYou: boolean): ReadPlace {
  if (wanted.isOwn) {
    return { kind: 'refused', refusal: { kind: 'yours', place: wanted.text } };
  }

  if (!isYou && wanted.row === null) {
    return { kind: 'refused', refusal: { kind: 'not-listed', place: wanted.text } };
  }

  return !isYou && wanted.row?.level === 'blocked'
    ? { kind: 'refused', refusal: { kind: 'already', placeID: toPlaceID(wanted.row.place_id) } }
    : { kind: 'read', wanted };
}
