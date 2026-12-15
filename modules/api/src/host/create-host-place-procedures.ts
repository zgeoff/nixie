import { readBlockedPlaces } from '@heynixie/definitions';
// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { withWriteTransaction } from '@heynixie/log/records';
import type { PlaceContext } from '@heynixie/policy/place';
import {
  pickPlaceLevel,
  readPlaces,
  writePlaceMarked,
  writePlaceRemovedInTransaction,
} from '@heynixie/policy/place';
import invariant from 'tiny-invariant';
import { toPlaceEntry } from '../utils/to-place-entry';
import { hostImplementer } from './host-implementer';

// A mark or an unmark widens or narrows the destination limits, and each write puts the snapshot
// that holds the change in force in its own transaction.
export function createHostPlaceProcedures(readContext: () => PlaceContext | null) {
  const places = hostImplementer.places;

  return {
    list: places.list.handler(async (options) => {
      const context = readContext();

      if (context === null) {
        throw options.errors.PLACES_NOT_STARTED();
      }

      const stored = await readPlaces(context.log);
      const blocked = await readBlockedPlaces(context.log.writer.db);

      return stored.map((place) => toPlaceEntry(place, blocked));
    }),

    markKnown: places.markKnown.handler(async (options) => {
      const context = readContext();

      if (context === null) {
        throw options.errors.PLACES_NOT_STARTED();
      }

      const marked = await writePlaceMarked(context, {
        destination: options.input.destination,
        name: options.input.name ?? null,
        addedBy: 'you',
      });

      if (marked.status === 'refused') {
        throw marked.fault === 'unreadable'
          ? options.errors.INVALID_PLACE()
          : options.errors.KEY_REFUSED({ message: `the place key is refused: ${marked.fault}` });
      }

      const [place] = await readPlaces(context.log, { placeIDs: [marked.placeID] });

      invariant(place, 'a marked place is in the directory');

      const blocked = await readBlockedPlaces(context.log.writer.db);

      return { place: toPlaceEntry(place, blocked), isNew: marked.isNew };
    }),

    unmark: places.unmark.handler(async (options) => {
      const context = readContext();

      if (context === null) {
        throw options.errors.PLACES_NOT_STARTED();
      }

      const placeID = options.input.placeID;

      const outcome = await withWriteTransaction(
        context.log.writer,
        async (tx): Promise<'removed' | 'not_found'> => {
          const inTransaction = { ...context.log, writer: { ...context.log.writer, db: tx } };

          const stored = await readPlaces(inTransaction);
          const blocked = await readBlockedPlaces(tx);

          const place = stored.find((entry) => !entry.isRemoved && entry.placeID === placeID);

          if (place === undefined || pickPlaceLevel(place, blocked) !== 'known') {
            return 'not_found';
          }

          const isRemoved = await writePlaceRemovedInTransaction(tx, context, placeID);

          return isRemoved ? 'removed' : 'not_found';
        },
      );

      if (outcome === 'not_found') {
        throw options.errors.NOT_FOUND({ message: 'no place at known has that ID' });
      }

      return { placeID };
    }),
  };
}
