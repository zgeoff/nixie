import { done, field } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { PLACE_SUBJECT_TYPE, READS_PLACES } from '../constants.ts';
import { readOwnPlaces } from '../lists/read-own-places.ts';
import type { OwnEntry } from '../lists/read-own-places.ts';
import { collectCoveringTexts } from '../parse/collect-covering-texts.ts';
import { parseReachedPlace } from '../parse/parse-reached-place.ts';
import { readCoveringRows } from '../state/read-covering-rows.ts';
import { readEntries } from '../state/read-entries.ts';
import type { PlaceEntry } from '../state/read-entries.ts';
import type { PlaceRow, PlacesOptions, PlacesScope } from '../types.ts';
import { pickListPage } from './pick-list-page.ts';
import { placeFields } from './place-fields.ts';
import { readIsPageClosed } from './read-is-page-closed.ts';
import { toPlaceID } from './to-place-id.ts';

const MOST_LISTED = 200;
const USUALLY_LISTED = 50;

const listInput = z.strictObject({
  level: z
    .enum(['known', 'blocked', 'yours'])
    .describe(
      "Only the places at one level. yours is for {{ owner.name }}'s own addresses and numbers. Leave it out for every level.",
    )
    .exactOptional(),
  kind: z
    .enum(['site', 'address', 'mail-domain', 'number'])
    .describe('Only the places of one kind. Leave it out for every kind.')
    .exactOptional(),
  query: z
    .string()
    .min(1)
    .describe('Only the places that hold this text in the place or in its name, in any capitals.')
    .exactOptional(),
  covers: placeFields.place
    .describe(
      'One site, address or number, such as forms.library.example, to show only the entry that covers it. Leave it out to list places.',
    )
    .exactOptional(),
  detail: z
    .literal(true)
    .describe('true to add who added each place. Leave it out to skip it.')
    .exactOptional(),
  limit: z
    .int()
    .min(1)
    .max(MOST_LISTED)
    .describe(`The most places to return. ${String(USUALLY_LISTED)} when you leave it out.`)
    .exactOptional(),
  after: placeFields.placeID
    .describe('The nextAfter of the page before, for the next page.')
    .exactOptional(),
});

type ListInput = z.output<typeof listInput>;

const listedPlace = z.object({
  placeID: field.id(PLACE_SUBJECT_TYPE).nullable(),
  place: z.string().nullable(),
  kind: z.enum(['site', 'address', 'mail-domain', 'number']),
  level: z.enum(['known', 'blocked', 'yours']),
  name: z.string().nullable(),

  // only with detail, and never for one of your own places, which nobody added
  addedBy: z.enum(['you', 'card', 'proposal']).exactOptional(),
  addedAtMs: field.time().nullable(),
});

const listOutput = z.object({
  places: z.array(listedPlace),

  // how many places match, on every page together
  total: z.int(),
  nextAfter: field.id(PLACE_SUBJECT_TYPE).nullable(),

  // Only for the user's own page, while the assistant acts in a browser and every change is refused.
  isPageClosed: z.literal(true).exactOptional(),
});

const listRefusal = z.object({ kind: z.literal('unknown-after') });

export function buildListPlaces(
  options: PlacesOptions,
): Operation<PlacesScope, ListInput, z.output<typeof listOutput>, z.output<typeof listRefusal>> {
  return {
    description:
      "Lists the sites, addresses, mail domains and phone numbers that {{ owner.name }} knows or has blocked, and {{ owner.name }}'s own ones, oldest first, each with its ID, its level and its name, and total, the count of every match. Use it to see whether nixie may reach a place before you use it, or to find the ID of one to take off. The result gives the next page's after in nextAfter.",
    toolName: 'places_list',
    input: listInput,
    output: listOutput,
    refusal: listRefusal,
    describeRefusal: () => 'That place is no longer on the list. List again without after.',
    impact: () => READS_PLACES,
    describe: () => ({ sentence: 'List places', fields: [] }),

    // A forget of one place takes only the results that showed it.
    sources: (output, reads) => {
      const shown = new Set(output.places.map((place) => place.placeID));

      return reads.filter((read) => shown.has(toPlaceID(read.id)));
    },
    apply: async (tx, input) => {
      const own = await readOwnPlaces(tx.wired, options.own);

      const found =
        input.covers === undefined
          ? { own, rows: await readEveryRow(tx) }
          : await readCoveringEntry(tx, own, { text: input.covers, level: input.level });

      const isHolding = makeHoldingCheck(input.query, options.scrubText);

      const kept = await readKeptEntries(tx, found.rows, input, isHolding);

      const page = pickListPage(kept, input.after, input.limit ?? USUALLY_LISTED);

      if (page === null) {
        return { kind: 'refused', refusal: { kind: 'unknown-after' } };
      }

      const keptOwn = found.own.filter((entry) => isOwnKept(entry, input, isHolding));

      const shown = await readEntries(
        tx,
        page.items.map((entry) => entry.row),
      );

      const isPageClosed = await readIsPageClosed(tx, options);

      return done({
        places: [
          ...(input.after === undefined ? keptOwn.map((entry) => toOwnListed(entry)) : []),
          ...shown.map((entry) => toListed(entry, input.detail === true)),
        ],
        total: kept.length + keptOwn.length,
        nextAfter: page.nextAfter === null ? null : toPlaceID(page.nextAfter),
        ...(isPageClosed ? { isPageClosed } : {}),
      });
    },
  };
}

type ListTx = ReadTx<PlacesScope>;

function readEveryRow(tx: ListTx): Promise<readonly PlaceRow[]> {
  return tx.db
    .selectFrom('places_places')
    .selectAll()
    .orderBy('added_at_ms')
    .orderBy('level_seq')
    .orderBy('place_id')
    .execute();
}

interface FoundEntries {
  readonly own: readonly OwnEntry[];
  readonly rows: readonly PlaceRow[];
}

interface CoveredText {
  readonly text: string;
  readonly level: ListInput['level'];
}

// The one entry that covers the place, at the asked level if any, and the most specific when several
// do. One of your own places comes before an entry with the same text. Text that names no place is covered by nothing.
async function readCoveringEntry(
  tx: ListTx,
  own: readonly OwnEntry[],
  asked: CoveredText,
): Promise<FoundEntries> {
  const place = parseReachedPlace(asked.text);

  if (place === null) {
    return { own: [], rows: [] };
  }

  const known = await readCoveringRows(tx, place, 'known');
  const blocked = await readCoveringRows(tx, place, 'blocked');

  const rows = [...known, ...blocked].filter(
    (row) => asked.level === undefined || row.level === asked.level,
  );

  const ownAsked = asked.level === undefined || asked.level === 'yours' ? own : [];

  for (const covering of collectCoveringTexts(place, 'blocked')) {
    const ownEntry = ownAsked.find((entry) => entry.text === covering);

    if (ownEntry !== undefined) {
      return { own: [ownEntry], rows: [] };
    }

    const key = tx.fingerprint(covering);
    const row = rows.find((one) => one.key === key);

    if (row !== undefined) {
      return { own: [], rows: [row] };
    }
  }

  return { own: [], rows: [] };
}

type HoldingCheck = (texts: readonly (string | null)[]) => boolean;

// Whether one of the texts holds the query, in any capitals, once each is scrubbed. With no query,
// every text does.
function makeHoldingCheck(
  query: string | undefined,
  scrubText: PlacesOptions['scrubText'],
): HoldingCheck {
  if (query === undefined) {
    return () => true;
  }

  const wanted = query.toLowerCase();

  return (texts) =>
    texts.some((text) => text !== null && scrubText(text).toLowerCase().includes(wanted));
}

interface KeptEntry {
  readonly id: string;
  readonly row: PlaceRow;
}

async function readKeptEntries(
  tx: ListTx,
  rows: readonly PlaceRow[],
  input: ListInput,
  isHolding: HoldingCheck,
): Promise<readonly KeptEntry[]> {
  const kept = rows.filter(
    (row) =>
      (input.level === undefined || row.level === input.level) &&
      (input.kind === undefined || row.kind === input.kind),
  );

  if (input.query === undefined) {
    return kept.map((row) => ({ id: row.place_id, row }));
  }

  const entries = await readEntries(tx, kept);

  return entries
    .filter((entry) => isHolding([entry.place, entry.name]))
    .map((entry) => ({ id: entry.row.place_id, row: entry.row }));
}

function isOwnKept(entry: OwnEntry, input: ListInput, isHolding: HoldingCheck): boolean {
  return (
    (input.level === undefined || input.level === 'yours') &&
    (input.kind === undefined || input.kind === entry.place.kind) &&
    isHolding([entry.text])
  );
}

type ListedPlace = z.output<typeof listedPlace>;

function toOwnListed(entry: OwnEntry): ListedPlace {
  return {
    placeID: null,
    place: entry.text,
    kind: entry.place.kind,
    level: 'yours',
    name: null,
    addedAtMs: null,
  };
}

function toListed(entry: PlaceEntry, isDetailed: boolean): ListedPlace {
  return {
    placeID: toPlaceID(entry.row.place_id),
    place: entry.place,
    kind: entry.row.kind,
    level: entry.row.level,
    name: entry.name,
    ...(isDetailed ? { addedBy: entry.row.added_by } : {}),
    addedAtMs: entry.row.added_at_ms,
  };
}
