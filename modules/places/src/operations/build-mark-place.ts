import { done } from '@heynixie/kernel';
import type { ActionOrigin, Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { WIDENS_PLACES } from '../constants.ts';
import { writeEntry } from '../state/write-entry.ts';
import type { PlacesOptions, PlacesScope } from '../types.ts';
import { describePlaceRefusal } from './describe-place-refusal.ts';
import { formatAskedPlace } from './format-asked-place.ts';
import { openHeldEntries } from './open-held-entries.ts';
import { placeFields, placeOutput } from './place-fields.ts';
import { placeRefusal } from './place-refusal.ts';
import type { PlaceRefusal } from './place-refusal.ts';
import { readIsPageClosed } from './read-is-page-closed.ts';
import { readWantedPlace } from './read-wanted-place.ts';
import type { ReadPlace, WantedPlace } from './read-wanted-place.ts';
import { toPlaceID } from './to-place-id.ts';

const markInput = z.strictObject({
  place: placeFields.place,
  name: placeFields.name.exactOptional(),
  onCard: z
    .literal(true)
    .describe('Set by the choice on a card, and never by a page.')
    .exactOptional(),
});

type MarkInput = z.output<typeof markInput>;

type AskedTx = Pick<ReadTx<PlacesScope>, 'db' | 'fingerprint' | 'wired'> & {
  readonly action: Pick<ActionOrigin, 'actor'>;
};

// Marks a place known for you, for a host command, or for your press on a card. It never lifts a block.
export function buildMarkPlace(
  options: PlacesOptions,
): Operation<PlacesScope, MarkInput, z.output<typeof placeOutput>, PlaceRefusal> {
  const readMarkable = async (tx: AskedTx, input: MarkInput): Promise<ReadPlace> => {
    // The card's own press works while the assistant acts, because the page never sends it.
    const isClosed = input.onCard === true ? false : await readIsPageClosed(tx, options);

    if (isClosed) {
      return { kind: 'refused', refusal: { kind: 'assistant-acting' } };
    }

    const read = await readWantedPlace(tx, options, input.place);

    return read.kind === 'refused' ? read : pickMarkable(read.wanted);
  };

  return {
    description:
      'Marks a place known, so a rule that names @known covers it, and returns its ID. A place on the list already keeps its entry and its name, and a blocked place is refused.',
    input: markInput,
    output: placeOutput,
    refusal: placeRefusal,
    describeRefusal: describePlaceRefusal,
    check: async (input, tx) => {
      const read = await readMarkable(tx, input);

      return read.kind === 'refused' ? read : undefined;
    },
    impact: () => WIDENS_PLACES,
    describe: async (input, tx) => {
      await openHeldEntries(tx, [input.place]);

      return {
        sentence: 'Mark a place known',
        fields: [
          { label: 'Place', value: formatAskedPlace(input.place, 'known') },
          ...(input.name === undefined ? [] : [{ label: 'Name', value: input.name }]),
        ],
      };
    },
    apply: async (tx, input) => {
      const read = await readMarkable(tx, input);

      if (read.kind === 'refused') {
        return read;
      }

      const wanted = read.wanted;

      if (wanted.row !== null) {
        return done({ placeID: toPlaceID(wanted.row.place_id), isNew: false });
      }

      const placeID = await writeEntry(tx, {
        kind: wanted.place.kind,
        text: wanted.text,
        level: 'known',
        name: input.name ?? null,

        // only you can press a card, whatever the input of a host command says
        addedBy: input.onCard === true && options.isYou(tx.action.actor) ? 'card' : 'you',
      });

      return done({ placeID: toPlaceID(placeID), isNew: true });
    },
  };
}

function pickMarkable(wanted: WantedPlace): ReadPlace {
  if (wanted.isOwn) {
    return { kind: 'refused', refusal: { kind: 'yours', place: wanted.text } };
  }

  return wanted.row?.level === 'blocked'
    ? { kind: 'refused', refusal: { kind: 'blocked', placeID: toPlaceID(wanted.row.place_id) } }
    : { kind: 'read', wanted };
}
