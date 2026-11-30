// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { withWriteTransaction } from '@heynixie/log/records';
import type { PlaceContext } from '@heynixie/policy/place';
import {
  pickPlaceGate,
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

      return stored.map((place) => toPlaceEntry(place));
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

      return { place: toPlaceEntry(place), isNew: marked.isNew };
    }),

    unmark: places.unmark.handler(async (options) => {
      const context = readContext();

      if (context === null) {
        throw options.errors.PLACES_NOT_STARTED();
      }

      const placeID = options.input.placeID;

      // The gate reads the directory in the write transaction, so a concurrent entry that holds the
      // destination higher is seen before the removal.
      const outcome = await withWriteTransaction(
        context.log.writer,
        async (tx): Promise<'removed' | 'not_found' | 'raises_destination'> => {
          const inTransaction = { ...context.log, writer: { ...context.log.writer, db: tx } };

          const stored = await readPlaces(inTransaction);

          const live = stored.filter((entry) => !entry.isRemoved);
          const place = live.find((entry) => entry.placeID === placeID);

          if (place === undefined || place.trust !== 'known') {
            return 'not_found';
          }

          if (pickPlaceGate(live, { kind: 'remove', placeID }).status === 'refused') {
            return 'raises_destination';
          }

          const isRemoved = await writePlaceRemovedInTransaction(tx, context, placeID);

          return isRemoved ? 'removed' : 'not_found';
        },
      );

      if (outcome === 'not_found') {
        throw options.errors.NOT_FOUND({ message: 'no place at known has that ID' });
      }

      if (outcome === 'raises_destination') {
        throw options.errors.RAISES_DESTINATION();
      }

      return { placeID };
    }),
  };
}
