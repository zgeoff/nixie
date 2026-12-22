import { readBlockedPlaces } from '@heynixie/definitions';
// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import type { PlaceContext } from '@heynixie/policy/place';
import { readPlaces } from '@heynixie/policy/place';
import invariant from 'tiny-invariant';
import { requireCaller } from '../memory/require-caller';
import type { APIContext } from '../types';
import { apiImplementer } from '../utils/api-implementer';
import { toPlaceEntry } from '../utils/to-place-entry';
import { readOwnPlaceEntries } from './read-own-place-entries';
import type { PlaceChange, PlaceChangeRun } from './run-place-change';
import { runPlaceChange } from './run-place-change';

interface WriteErrors {
  readonly UNAUTHORIZED: () => Error;
  readonly NOT_STARTED: () => Error;
  readonly BROWSER_ACT: () => Error;
}

export function createPlaceProcedures(
  context: APIContext,
  readPlaceContext: (() => PlaceContext | null) | undefined,
) {
  const places = apiImplementer.places;

  const run = async (
    sessionToken: string | undefined,
    errors: WriteErrors,
    change: PlaceChange,
  ): Promise<PlaceChangeRun> => {
    const caller = await requireCaller(context, sessionToken, errors.UNAUTHORIZED);

    const placeContext = readPlaceContext?.() ?? null;

    if (placeContext === null) {
      throw errors.NOT_STARTED();
    }

    if (context.computerWatch?.readIsActing() === true) {
      throw errors.BROWSER_ACT();
    }

    return runPlaceChange(context, placeContext, caller, change);
  };

  return {
    list: places.list.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      const stored = await readPlaces(context.log);
      const blocked = await readBlockedPlaces(context.log.writer.db);
      const own = await readOwnPlaceEntries(context.log, stored, blocked);

      return { places: [...stored.map((place) => toPlaceEntry(place, blocked)), ...own] };
    }),

    add: places.add.handler(async (options) => {
      const input = options.input;

      const result = await run(options.context.sessionToken, options.errors, {
        clientActionID: input.clientActionID,
        procedure: 'places.add',
        request: { action: 'add', place: input.place, trust: input.trust, name: input.name },
        assertion: input.passkey,
      });

      if (result.status === 'invalid_place') {
        throw options.errors.INVALID_PLACE();
      }

      if (result.status === 'key_refused') {
        throw options.errors.KEY_REFUSED({ data: { fault: result.fault } });
      }

      return { placeID: readDonePlaceID(result, options.errors) };
    }),

    change: places.change.handler(async (options) => {
      const input = options.input;

      const result = await run(options.context.sessionToken, options.errors, {
        clientActionID: input.clientActionID,
        procedure: 'places.change',
        request: {
          action: 'change',
          placeID: input.placeID,
          trust: input.trust,
          name: input.name,
        },
        assertion: input.passkey,
      });

      return { placeID: readChangedPlaceID(result, options.errors) };
    }),

    remove: places.remove.handler(async (options) => {
      const input = options.input;

      const result = await run(options.context.sessionToken, options.errors, {
        clientActionID: input.clientActionID,
        procedure: 'places.remove',
        request: { action: 'remove', placeID: input.placeID },
        assertion: input.passkey,
      });

      return { placeID: readChangedPlaceID(result, options.errors) };
    }),
  };
}

interface PasskeyFailedOptions {
  readonly data: {
    readonly reason: Extract<PlaceChangeRun, { status: 'passkey_failed' }>['reason'];
  };
}

interface RefusalErrors {
  readonly UNAUTHORIZED: () => Error;
  readonly CLIENT_ACTION_ID_REUSED: () => Error;
  readonly NO_PASSKEY: () => Error;
  readonly PASSKEY_REQUIRED: () => Error;
  readonly PASSKEY_FAILED: (options: PasskeyFailedOptions) => Error;
}

function readDonePlaceID(result: PlaceChangeRun, errors: RefusalErrors): string {
  if (result.status === 'unauthorized') {
    throw errors.UNAUTHORIZED();
  }

  if (result.status === 'reused') {
    throw errors.CLIENT_ACTION_ID_REUSED();
  }

  if (result.status === 'no_passkey') {
    throw errors.NO_PASSKEY();
  }

  if (result.status === 'passkey_required') {
    throw errors.PASSKEY_REQUIRED();
  }

  if (result.status === 'passkey_failed') {
    throw errors.PASSKEY_FAILED({ data: { reason: result.reason } });
  }

  invariant(result.status === 'done', 'every other refusal was thrown before');

  return result.placeID;
}

type PlaceFault = 'raw_key' | 'public_suffix' | 'trust_not_allowed' | 'key_held';

interface NotAllowedOptions {
  readonly data: {
    readonly reason: 'self_entry' | 'key_refused';
    readonly fault?: PlaceFault;
  };
}

interface ChangeErrors extends RefusalErrors {
  readonly NOT_FOUND: () => Error;
  readonly NOT_ALLOWED: (options: NotAllowedOptions) => Error;
}

function readChangedPlaceID(result: PlaceChangeRun, errors: ChangeErrors): string {
  if (result.status === 'not_found') {
    throw errors.NOT_FOUND();
  }

  if (result.status === 'not_allowed') {
    throw errors.NOT_ALLOWED({
      data: {
        reason: result.reason,
        ...(result.fault === undefined ? {} : { fault: result.fault }),
      },
    });
  }

  return readDonePlaceID(result, errors);
}
