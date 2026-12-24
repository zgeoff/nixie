import { done, field } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { PLACE_SUBJECT_TYPE, PROPOSED_LIMIT, WIDENS_PLACES } from '../constants.ts';
import { formatPlaceWords } from '../parse/format-place-words.ts';
import { writeEntry } from '../state/write-entry.ts';
import { writeLevel } from '../state/write-level.ts';
import type { PlacesOptions, PlacesScope } from '../types.ts';
import { describePlaceRefusal } from './describe-place-refusal.ts';
import { placeFields } from './place-fields.ts';
import { placeRefusal } from './place-refusal.ts';
import type { PlaceRefusal } from './place-refusal.ts';
import { readWantedPlace } from './read-wanted-place.ts';
import type { ReadPlace, WantedPlace } from './read-wanted-place.ts';
import { renderProposal } from './render-proposal.ts';
import { toPlaceID } from './to-place-id.ts';

const levelField = z.enum(['known', 'blocked']);

const proposedPlace = z.strictObject({
  place: placeFields.place,
  level: levelField.describe(
    'known lets a rule for the places {{ owner.name }} knows cover it, such as one that sends without asking. blocked keeps nixie from ever reaching it.',
  ),
  name: placeFields.name.exactOptional(),
  why: placeFields.why,
});

const proposeInput = z.strictObject({
  places: z
    .array(proposedPlace)
    .min(1)
    .max(PROPOSED_LIMIT)
    .describe('The places to know or to block, 1 to 20 of them.'),
});

type ProposeInput = z.output<typeof proposeInput>;

const markedPlace = z.object({
  // null for one of your own places
  placeID: field.id(PLACE_SUBJECT_TYPE).nullable(),
  place: z.string(),
  level: levelField,
});

const proposeOutput = z.object({ marked: z.array(markedPlace) });

const proposeRefusal = z.object({
  kind: z.literal('refused-places'),
  places: z.array(placeRefusal),
});

type ProposeRefusal = z.output<typeof proposeRefusal>;

interface ProposedPlace {
  readonly wanted: WantedPlace;
  readonly level: 'known' | 'blocked';
  readonly name: string | null;
  readonly why: string;
}

type ReadProposal =
  | { readonly kind: 'read'; readonly places: readonly ProposedPlace[] }
  | { readonly kind: 'refused'; readonly refusal: ProposeRefusal };

type AskedTx = Pick<ReadTx<PlacesScope>, 'db' | 'fingerprint' | 'wired'>;

const PROPOSE = 'places.propose';
const LIFT = 'places.lift-block';

// Puts up to 20 places on one card, each to know or to block. It always asks you, and takes a passkey
// only when a yes would lift a block.
export function buildProposePlaces(
  options: Pick<PlacesOptions, 'own'>,
): Operation<PlacesScope, ProposeInput, z.output<typeof proposeOutput>, ProposeRefusal> {
  const readProposal = async (tx: AskedTx, input: ProposeInput): Promise<ReadProposal> => {
    const reads: { readonly asked: ProposeInput['places'][number]; readonly read: ReadPlace }[] =
      [];

    for (const asked of input.places) {
      const read = await readWantedPlace(tx, options, { text: asked.place, level: asked.level });

      reads.push({ asked, read });
    }

    const refused = collectRefusals(reads);

    if (refused.length > 0) {
      return { kind: 'refused', refusal: { kind: 'refused-places', places: [...refused] } };
    }

    return {
      kind: 'read',
      places: reads.flatMap((one) =>
        one.read.kind === 'read'
          ? [
              {
                wanted: one.read.wanted,
                level: one.asked.level,
                name: pickNewName(one.read.wanted, one.asked.name),
                why: one.asked.why,
              },
            ]
          : [],
      ),
    };
  };

  return {
    description:
      'Proposes up to 20 places for {{ owner.name }} to know or to block, on one card, and returns the ones that {{ owner.name }} marked. Use it when {{ owner.name }} wants you to write to someone or use a site regularly, or when you asked about one place several times. It always asks. To block a place that is on the list already, use places_block.',
    toolName: 'places_propose',
    input: proposeInput,
    output: proposeOutput,
    refusal: proposeRefusal,
    describeRefusal: (refusal) => refusal.places.map((bad) => describePlaceRefusal(bad)).join(' '),
    effects: [PROPOSE, LIFT],
    check: async (input, tx) => {
      const read = await readProposal(tx, input);

      return read.kind === 'refused' ? read : undefined;
    },
    impact: async (input, tx) => {
      const read = await readProposal(tx, input);

      const isLifting = read.kind === 'read' && read.places.some((place) => isLift(place));

      return { ...WIDENS_PLACES, effects: isLifting ? [PROPOSE, LIFT] : [PROPOSE] };
    },
    describe: async (input, tx) => {
      const read = await readProposal(tx, input);

      const places = read.kind === 'read' ? read.places : [];

      const drawn = renderProposal(
        places.map((place) => ({
          words: formatPlaceWords(place.wanted.place, place.level),
          level: place.level,
          name: place.name,
          why: place.why,
          isLift: isLift(place),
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
          ...(drawn.lifted.length === 0
            ? []
            : [
                {
                  label: 'Lifts a block',
                  value: `You blocked ${drawn.lifted.join(', ')}. Your yes lets nixie reach it again.`,
                },
              ]),
        ],
      };
    },
    apply: async (tx, input) => {
      const read = await readProposal(tx, input);

      if (read.kind === 'refused') {
        return read;
      }

      const marked: z.output<typeof proposeOutput>['marked'] = [];

      for (const proposed of read.places) {
        const wanted = proposed.wanted;
        let placeID = wanted.row?.place_id ?? null;

        if (wanted.row !== null && wanted.row.level !== proposed.level) {
          await writeLevel(tx, wanted.row.place_id, proposed.level);
        } else if (wanted.row === null && !wanted.isOwn) {
          placeID = await writeEntry(tx, {
            kind: wanted.place.kind,
            text: wanted.text,
            level: proposed.level,
            name: proposed.name,
            addedBy: 'proposal',
          });
        }

        marked.push({
          placeID: wanted.isOwn || placeID === null ? null : toPlaceID(placeID),
          place: wanted.text,
          level: proposed.level,
        });
      }

      return done({ marked });
    },
  };
}

// Every place that can't go on the card, so the assistant can put them all right at once.
function collectRefusals(
  reads: readonly {
    readonly asked: ProposeInput['places'][number];
    readonly read: ReadPlace;
  }[],
): readonly PlaceRefusal[] {
  const seen = new Set<string>();

  return reads.flatMap((one): readonly PlaceRefusal[] => {
    if (one.read.kind === 'refused') {
      return [one.read.refusal];
    }

    const text = one.read.wanted.text;
    const isTwice = seen.has(text);

    seen.add(text);

    if (isTwice) {
      return [{ kind: 'twice', place: text }];
    }

    return one.read.wanted.isOwn && one.asked.level === 'blocked'
      ? [{ kind: 'yours', place: text }]
      : [];
  });
}

// A yes names only an entry that it adds, so the card shows a name for no other.
function pickNewName(wanted: WantedPlace, name: string | undefined): string | null {
  return wanted.isOwn || wanted.row !== null ? null : (name ?? null);
}

function isLift(proposed: ProposedPlace): boolean {
  return proposed.level === 'known' && proposed.wanted.row?.level === 'blocked';
}
