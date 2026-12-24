import { done, field } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { PLACE_SUBJECT_TYPE, READS_PLACES } from '../constants.ts';
import { readOwnPlaces } from '../lists/read-own-places.ts';
import type { OwnEntry } from '../lists/read-own-places.ts';
import { collectCoveringTexts } from '../parse/collect-covering-texts.ts';
import { parsePlace } from '../parse/parse-place.ts';
import { readCoveringRows } from '../state/read-covering-rows.ts';
import { readEntries } from '../state/read-entries.ts';
import type { PlaceEntry } from '../state/read-entries.ts';
import type { Place, PlaceRow, PlacesOptions, PlacesScope } from '../types.ts';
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
      'Only the places that cover this one site, address or number, the most specific first. Use it to see how nixie treats one place.',
    )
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
  addedBy: z.enum(['you', 'card', 'proposal']).nullable(),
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

const listRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('unknown-after') }),
  z.object({ kind: z.literal('unreadable'), place: z.string() }),
]);

export function buildListPlaces(
  options: PlacesOptions,
): Operation<PlacesScope, ListInput, z.output<typeof listOutput>, z.output<typeof listRefusal>> {
  return {
    description:
      "Lists the sites, addresses, mail domains and phone numbers that {{ owner.name }} knows or has blocked, and {{ owner.name }}'s own ones, each with its ID, its level, its name and who added it. Use it to see whether nixie may reach a place before you use it, or to find the ID of one to take off. The result gives the next page's after in nextAfter.",
    toolName: 'places_list',
    input: listInput,
    output: listOutput,
    refusal: listRefusal,
    describeRefusal: (refusal) =>
      refusal.kind === 'unknown-after'
        ? 'That place is no longer on the list. List again without after.'
        : `"${refusal.place}" is no site, address, mail domain or phone number that nixie can read.`,
    impact: () => READS_PLACES,
    describe: () => ({ sentence: 'List places', fields: [] }),

    // A forget of one place takes only the results that showed it.
    sources: (output, reads) => {
      const shown = new Set(output.places.map((place) => place.placeID));

      return reads.filter((read) => shown.has(toPlaceID(read.id)));
    },
    apply: async (tx, input) => {
      const covered = input.covers === undefined ? null : parsePlace(input.covers, 'known');

      if (input.covers !== undefined && covered?.kind === 'unreadable') {
        return { kind: 'refused', refusal: { kind: 'unreadable', place: input.covers } };
      }

      const place = covered?.kind === 'place' ? covered.place : null;
      const isNothing = covered !== null && place === null;
      const own = isNothing ? [] : await readOwnPlaces(tx.wired, options.own);
      const rows = isNothing ? [] : await readRows(tx, place);

      const kept = await readKeptEntries(tx, rows, input);

      const page = pickListPage(kept, input.after, input.limit ?? USUALLY_LISTED);

      if (page === null) {
        return { kind: 'refused', refusal: { kind: 'unknown-after' } };
      }

      const keptOwn = own.filter((entry) => isOwnKept(entry, input, place));

      // A query opened every entry already, and any other list opens the ones it shows.
      const shown = await readEntries(
        tx,
        page.items.map((entry) => entry.row),
      );

      const isPageClosed = await readIsPageClosed(tx, options);

      return done({
        places: [
          ...(input.after === undefined ? keptOwn.map((entry) => toOwnListed(entry)) : []),
          ...shown.map((entry) => toListed(entry)),
        ],
        total: kept.length + keptOwn.length,
        nextAfter: page.nextAfter === null ? null : toPlaceID(page.nextAfter),
        ...(isPageClosed ? { isPageClosed } : {}),
      });
    },
  };
}

type ListTx = ReadTx<PlacesScope>;

// The entries that cover the place, the narrowest first, or every entry, the oldest first.
async function readRows(tx: ListTx, place: Place | null): Promise<readonly PlaceRow[]> {
  if (place === null) {
    return tx.db
      .selectFrom('places_places')
      .selectAll()
      .orderBy('added_at_ms')
      .orderBy('place_id')
      .execute();
  }

  const known = await readCoveringRows(tx, place, 'known');
  const blocked = await readCoveringRows(tx, place, 'blocked');

  const order = collectCoveringTexts(place, 'blocked').map((text) => tx.fingerprint(text));

  return [...known, ...blocked].toSorted(
    (left, right) => order.indexOf(left.key) - order.indexOf(right.key),
  );
}

interface KeptEntry {
  readonly id: string;
  readonly row: PlaceRow;
}

async function readKeptEntries(
  tx: ListTx,
  rows: readonly PlaceRow[],
  input: ListInput,
): Promise<readonly KeptEntry[]> {
  const kept = rows.filter(
    (row) =>
      (input.level === undefined || row.level === input.level) &&
      (input.kind === undefined || row.kind === input.kind),
  );

  if (input.query === undefined) {
    return kept.map((row) => ({ id: row.place_id, row }));
  }

  const query = input.query;

  const entries = await readEntries(tx, kept);

  return entries
    .filter((entry) => isHolding(query, [entry.place, entry.name]))
    .map((entry) => ({ id: entry.row.place_id, row: entry.row }));
}

function isHolding(query: string, texts: readonly (string | null)[]): boolean {
  const wanted = query.trim().toLowerCase();

  return texts.some((text) => text?.toLowerCase().includes(wanted) === true);
}

function isOwnKept(entry: OwnEntry, input: ListInput, place: Place | null): boolean {
  return (
    (input.level === undefined || input.level === 'yours') &&
    (input.kind === undefined || input.kind === entry.place.kind) &&
    (input.query === undefined || isHolding(input.query, [entry.text])) &&
    (place === null || collectCoveringTexts(place, 'known').includes(entry.text))
  );
}

export type ListedPlace = z.output<typeof listedPlace>;

function toOwnListed(entry: OwnEntry): ListedPlace {
  return {
    placeID: null,
    place: entry.text,
    kind: entry.place.kind,
    level: 'yours',
    name: null,
    addedBy: null,
    addedAtMs: null,
  };
}

function toListed(entry: PlaceEntry): ListedPlace {
  return {
    placeID: toPlaceID(entry.row.place_id),
    place: entry.place,
    kind: entry.row.kind,
    level: entry.row.level,
    name: entry.name,
    addedBy: entry.row.added_by,
    addedAtMs: entry.row.added_at_ms,
  };
}
