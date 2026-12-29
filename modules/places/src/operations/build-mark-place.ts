import { done, field } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { PLACE_SUBJECT_TYPE, PROPOSED_LIMIT, WIDENS_PLACES } from '../constants.ts';
import { formatPlaceWords } from '../parse/format-place-words.ts';
import { writeEntry } from '../state/write-entry.ts';
import type { PlacesOptions, PlacesScope } from '../types.ts';
import { describePlaceRefusal } from './describe-place-refusal.ts';
import { placeFields } from './place-fields.ts';
import { placeRefusal } from './place-refusal.ts';
import type { PlaceRefusal } from './place-refusal.ts';
import { readWantedPlace } from './read-wanted-place.ts';
import type { ReadPlace, WantedPlace } from './read-wanted-place.ts';
import { renderProposal } from './render-proposal.ts';
import { toPlaceID } from './to-place-id.ts';

const askedPlace = z.strictObject({
  place: placeFields.place,
  name: placeFields.name.exactOptional(),
  why: placeFields.why.exactOptional(),
});

const askedPlaces = z.array(askedPlace).min(1).max(PROPOSED_LIMIT);

const markInput = z.strictObject({
  places: askedPlaces.describe(
    'The places and people to mark known, 1 to 20 of them. A name says what to call one, and why says what it is for.',
  ),
});

type MarkInput = z.output<typeof markInput>;

// null for one of your own places, which the list holds nothing of
const markedID = field.id(PLACE_SUBJECT_TYPE).nullable();

// isNew is false for a place that was known already
const markedPlace = z.object({ placeID: markedID, place: z.string(), isNew: z.boolean() });
const markOutput = z.object({ marked: z.array(markedPlace) });

const markRefusal = z.object({
  kind: z.literal('refused-places'),
  places: z.array(placeRefusal),
});

type MarkRefusal = z.output<typeof markRefusal>;

interface AskedPlace {
  readonly wanted: WantedPlace;
  readonly asked: MarkInput['places'][number];
}

type ReadMarked =
  | { readonly kind: 'read'; readonly places: readonly AskedPlace[] }
  | { readonly kind: 'refused'; readonly refusal: MarkRefusal };

type AskedTx = Pick<ReadTx<PlacesScope>, 'db' | 'fingerprint' | 'wired'>;

// Marks up to 20 places known at once. It never lifts a block.
export function buildMarkPlace(
  options: PlacesOptions,
): Operation<PlacesScope, MarkInput, z.output<typeof markOutput>, MarkRefusal> {
  const readMarked = async (tx: AskedTx, input: MarkInput): Promise<ReadMarked> => {
    const reads: { readonly asked: MarkInput['places'][number]; readonly read: ReadPlace }[] = [];

    for (const asked of input.places) {
      const read = await readWantedPlace(tx, options, asked.place);

      reads.push({ asked, read });
    }

    const refused = collectRefusals(reads);

    if (refused.length > 0) {
      return { kind: 'refused', refusal: { kind: 'refused-places', places: [...refused] } };
    }

    return {
      kind: 'read',
      places: reads.flatMap((one) =>
        one.read.kind === 'read' ? [{ wanted: one.read.wanted, asked: one.asked }] : [],
      ),
    };
  };

  return {
    description:
      "Marks up to 20 places or people known, on one card, and returns each with its ID. A rule that names @known covers a known place, such as one that sends without asking. Use it when {{ owner.name }} asks you to, or when work keeps needing a place that {{ owner.name }} has not marked yet. Put them all in one call. To block a place, use places_block. A place on the list already keeps its entry and its name, and one of {{ owner.name }}'s own needs no mark, so it comes back with no ID. One place that can't be read, or that is blocked, refuses the whole call and names it.",
    input: markInput,
    output: markOutput,
    refusal: markRefusal,
    describeRefusal: (refusal) => refusal.places.map((bad) => describePlaceRefusal(bad)).join(' '),
    check: async (input, tx) => {
      const read = await readMarked(tx, input);

      return read.kind === 'refused' ? read : undefined;
    },
    impact: () => WIDENS_PLACES,
    describe: async (input, tx) => {
      const read = await readMarked(tx, input);

      const places = read.kind === 'read' ? read.places : [];

      const drawn = renderProposal(
        places.map((place) => ({
          words: formatPlaceWords(place.wanted.place, 'known'),
          name: place.asked.name ?? null,
          why: place.asked.why ?? null,
        })),
      );

      return {
        sentence: drawn.sentence,
        fields: [
          {
            label: 'Places',
            value: drawn.lines.join('\n'),
            edit: { path: ['places'], kind: 'list' },
          },
        ],
      };
    },
    apply: async (tx, input) => {
      const read = await readMarked(tx, input);

      if (read.kind === 'refused') {
        return read;
      }

      const addedBy = options.isAssistant(tx.action.actor) ? 'proposal' : 'you';
      const marked: z.output<typeof markOutput>['marked'] = [];

      for (const one of read.places) {
        const wanted = one.wanted;

        if (wanted.isOwn || wanted.row !== null) {
          const placeID = wanted.row === null ? null : toPlaceID(wanted.row.place_id);

          marked.push({ placeID, place: wanted.text, isNew: false });
          continue;
        }

        const placeID = await writeEntry(tx, {
          kind: wanted.place.kind,
          text: wanted.text,
          level: 'known',
          name: one.asked.name ?? null,
          addedBy,
        });

        marked.push({ placeID: toPlaceID(placeID), place: wanted.text, isNew: true });
      }

      return done({ marked });
    },
  };
}

// Every place that can't be marked, so the caller can put them all right at once.
function collectRefusals(
  reads: readonly {
    readonly asked: MarkInput['places'][number];
    readonly read: ReadPlace;
  }[],
): readonly PlaceRefusal[] {
  const seen = new Set<string>();

  return reads.flatMap((one): readonly PlaceRefusal[] => {
    if (one.read.kind === 'refused') {
      return [one.read.refusal];
    }

    const text = one.read.wanted.text;
    const row = one.read.wanted.row;
    const isTwice = seen.has(text);

    seen.add(text);

    if (isTwice) {
      return [{ kind: 'twice', place: text }];
    }

    return row?.level === 'blocked'
      ? [{ kind: 'blocked', placeID: toPlaceID(row.place_id), place: text }]
      : [];
  });
}
