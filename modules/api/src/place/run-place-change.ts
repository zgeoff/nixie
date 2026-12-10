import { readPlaceRuleLists, removePlaceFromRules } from '@heynixie/definitions';
import { withWriteTransaction } from '@heynixie/log/records';
import type { Log } from '@heynixie/log/records';
import type {
  PlaceContext,
  PlaceKey,
  PlaceKeyFault,
  PlaceWrite,
  StoredPlace,
} from '@heynixie/policy/place';
import {
  formatPlaceKey,
  parsePlacePattern,
  pickPlaceGate,
  pickPlaceLevel,
  readPlaces,
  writePlaceChangedInTransaction,
  writePlaceRemovedInTransaction,
} from '@heynixie/policy/place';
import type { PasskeyFailure } from '@heynixie/proposals';
import type { Transaction } from 'kysely';
import type { Assertion, ChallengeFor } from '../passkey/challenge-for';
import { checkPasskey } from '../passkey/check-passkey';
import type { APIContext, Identity } from '../types';
import { buildInputHash } from '../utils/build-input-hash';
import { probeLiveIdentity } from '../utils/probe-live-identity';
import { readClientAction } from '../utils/read-client-action';
import { writeClientAction } from '../utils/write-client-action';

type SettableTrust = 'blocked' | 'known' | 'read' | 'act';

type PlaceRequest =
  | {
      readonly action: 'add';
      readonly place: string;
      readonly trust: SettableTrust;
      readonly name: string | undefined;
    }
  | {
      readonly action: 'change';
      readonly placeID: string;
      readonly trust: SettableTrust | undefined;
      readonly name: string | null | undefined;
    }
  | { readonly action: 'remove'; readonly placeID: string };

export interface PlaceChange {
  readonly clientActionID: string;
  readonly procedure: string;
  readonly request: PlaceRequest;
  readonly assertion: Assertion | undefined;
}

export type PlaceChangeRun =
  | { readonly status: 'done'; readonly placeID: string }
  | { readonly status: 'unauthorized' }
  | { readonly status: 'reused' }
  | { readonly status: 'invalid_place' }
  | { readonly status: 'key_refused'; readonly fault: PlaceKeyFault | 'key_held' }
  | { readonly status: 'not_found' }
  | {
      readonly status: 'not_allowed';
      readonly reason: 'self_entry' | 'key_refused';
      readonly fault?: PlaceKeyFault | 'key_held';
    }
  | { readonly status: 'no_passkey' }
  | { readonly status: 'passkey_required' }
  | { readonly status: 'passkey_failed'; readonly reason: PasskeyFailure };

// One change of the places page. The gate reads the entries inside the write transaction, so the
// passkey check follows the directory as it stands, never a level that the client sent. A refusal
// stores nothing, so a retry runs again.
export function runPlaceChange(
  context: APIContext,
  places: PlaceContext,
  caller: Identity,
  change: PlaceChange,
): Promise<PlaceChangeRun> {
  return withWriteTransaction(context.log.writer, async (tx): Promise<PlaceChangeRun> => {
    if (!(await probeLiveIdentity(tx, context, caller.identityID))) {
      return { status: 'unauthorized' };
    }

    const inputHash = buildInputHash(toHashedInput(change.request));

    const earlier = await readClientAction(tx, change.clientActionID);

    if (earlier !== null) {
      const placeID = String(earlier.result['placeID']);

      const isSameAction =
        earlier.procedure === change.procedure &&
        earlier.identityID === caller.identityID &&
        earlier.inputHash === inputHash;

      if (!isSameAction) {
        return { status: 'reused' };
      }

      const isReplay = await probeReplayMatches(tx, places, {
        request: change.request,
        placeID,
        nameDigest: earlier.result['nameDigest'],
      });

      return isReplay ? { status: 'done', placeID } : { status: 'reused' };
    }

    const refusal = await checkChange({ context, places, tx, caller, change });

    if (refusal !== null) {
      return refusal;
    }

    const written = await writeChange(tx, places, change.request);

    if (written.status !== 'done') {
      return written;
    }

    await writeClientAction(tx, {
      clientActionID: change.clientActionID,
      procedure: change.procedure,
      identityID: caller.identityID,
      inputHash,
      result: {
        placeID: written.placeID,
        nameDigest: buildNameDigest(written.placeID, toSentName(change.request)),
      },
      recordedAt: context.clock.now(),
    });

    return written;
  });
}

// The text of an add and a name never join the hash, because a hash of free text confirms a guess.
// A replay checks them against the place the first request wrote.
function toHashedInput(request: PlaceRequest) {
  if (request.action === 'add') {
    return { action: request.action, trust: request.trust };
  }

  if (request.action === 'remove') {
    return { action: request.action, placeID: request.placeID };
  }

  return {
    action: request.action,
    placeID: request.placeID,
    trust: request.trust ?? null,
    isRenamed: request.name !== undefined,
  };
}

interface ReplayCheck {
  readonly request: PlaceRequest;
  readonly placeID: string;
  readonly nameDigest: unknown;
}

// The name is compared with the one the first request sent, never with the row, which a later
// rename may have changed. A place whose key a forget removed matches nothing.
async function probeReplayMatches(
  tx: Transaction<unknown>,
  places: PlaceContext,
  check: ReplayCheck,
): Promise<boolean> {
  const request = check.request;
  const placeID = check.placeID;

  if (request.action === 'remove' || (request.action === 'change' && request.name === undefined)) {
    return true;
  }

  if (check.nameDigest !== buildNameDigest(placeID, toSentName(request))) {
    return false;
  }

  if (request.action === 'change') {
    return true;
  }

  const [held] = await readPlaces(toTransactionLog(places, tx), {
    placeIDs: [placeID],
    isRemovedIncluded: true,
  });

  if (held === undefined) {
    return false;
  }

  const key = parsePlacePattern(request.place);

  return key !== null && isSameKey(held.key, key);
}

// A name joins a digest only beside the random ID of its place, so the digest of a stored action
// confirms no guess at a name without that ID.
function buildNameDigest(placeID: string, name: string | null | undefined): string {
  return buildInputHash({ placeID, name: name ?? null });
}

// The name that a request sends, or undefined when it sends none to keep or change.
function toSentName(request: PlaceRequest): string | null | undefined {
  if (request.action === 'add') {
    return request.name ?? null;
  }

  return request.action === 'change' ? request.name : undefined;
}

function toTransactionLog(places: PlaceContext, tx: Transaction<unknown>): Log {
  return { ...places.log, writer: { ...places.log.writer, db: tx } };
}

function isSameKey(left: PlaceKey, right: PlaceKey): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

type Refusal = Exclude<PlaceChangeRun, { readonly status: 'done' }>;

interface PlaceCheck {
  readonly context: APIContext;
  readonly places: PlaceContext;
  readonly tx: Transaction<unknown>;
  readonly caller: Identity;
  readonly change: PlaceChange;
}

async function checkChange(check: PlaceCheck): Promise<Refusal | null> {
  const change = check.change;
  const write = toPlaceWrite(change.request);

  if (write === 'invalid_place') {
    return { status: 'invalid_place' };
  }

  const stored = await readPlaces(toTransactionLog(check.places, check.tx));
  const lists = await readPlaceRuleLists(check.tx);

  const leveled = stored
    .filter((place: StoredPlace) => !place.isRemoved)
    .map((place) => ({ placeID: place.placeID, level: pickPlaceLevel(place, lists) }));

  const gate = pickPlaceGate(leveled, write);

  if (gate.status === 'refused') {
    return gate.reason === 'not_found'
      ? { status: 'not_found' }
      : { status: 'not_allowed', reason: gate.reason };
  }

  if (gate.status === 'open') {
    return null;
  }

  const outcome = await checkPasskey(check.context, check.tx, {
    caller: check.caller,
    assertion: change.assertion,
    binding: toBinding(change.request),
  });

  if (!('error' in outcome)) {
    return null;
  }

  if (outcome.error === 'NO_PASSKEY') {
    return { status: 'no_passkey' };
  }

  return outcome.error === 'PASSKEY_REQUIRED'
    ? { status: 'passkey_required' }
    : { status: 'passkey_failed', reason: outcome.reason };
}

function toPlaceWrite(request: PlaceRequest): PlaceWrite | 'invalid_place' {
  if (request.action === 'add') {
    const key = parsePlacePattern(request.place);

    return key === null ? 'invalid_place' : { kind: 'add', key, level: request.trust };
  }

  return request.action === 'remove'
    ? { kind: 'remove', placeID: request.placeID }
    : { kind: 'change', placeID: request.placeID, level: request.trust };
}

function toBinding(request: PlaceRequest): ChallengeFor {
  if (request.action === 'add') {
    return { kind: 'place', action: 'add', target: request.place, trust: request.trust };
  }

  if (request.action === 'remove') {
    return { kind: 'place', action: 'remove', target: request.placeID };
  }

  return {
    kind: 'place',
    action: 'change',
    target: request.placeID,
    ...(request.trust === undefined ? {} : { trust: request.trust }),
  };
}

async function writeChange(
  tx: Transaction<unknown>,
  places: PlaceContext,
  request: PlaceRequest,
): Promise<{ readonly status: 'done'; readonly placeID: string } | Refusal> {
  if (request.action === 'add') {
    const key = parsePlacePattern(request.place);

    if (key === null) {
      return { status: 'invalid_place' };
    }

    const stored = await readPlaces(toTransactionLog(places, tx));

    const keyText = formatPlaceKey(key);

    if (
      stored.some((place) => place.key.kind === key.kind && formatPlaceKey(place.key) === keyText)
    ) {
      return { status: 'key_refused', fault: 'key_held' };
    }

    const added = await places.writeLevel(tx, {
      key,
      level: request.trust,
      addedBy: 'you',
      isUnblocking: true,
      isLowering: true,
      name: request.name ?? null,
    });

    if (added.status === 'refused') {
      return { status: 'key_refused', fault: added.fault };
    }

    return added.status === 'blocked' || added.placeID === null
      ? { status: 'not_found' }
      : { status: 'done', placeID: added.placeID };
  }

  if (request.action === 'remove') {
    const [held] = await readPlaces(toTransactionLog(places, tx), { placeIDs: [request.placeID] });

    if (held !== undefined && !held.isRemoved) {
      await removePlaceFromRules(tx, places, held.key);
    }

    const isRemoved = await writePlaceRemovedInTransaction(tx, places, request.placeID);

    return isRemoved ? { status: 'done', placeID: request.placeID } : { status: 'not_found' };
  }

  const [held] = await readPlaces(toTransactionLog(places, tx), { placeIDs: [request.placeID] });

  if (held === undefined || held.isRemoved) {
    return { status: 'not_found' };
  }

  if (request.trust !== undefined) {
    const leveled = await places.writeLevel(tx, {
      key: held.key,
      level: request.trust,
      addedBy: 'you',
      isUnblocking: true,
      isLowering: true,
    });

    if (leveled.status === 'refused') {
      return { status: 'not_allowed', reason: 'key_refused', fault: leveled.fault };
    }
  }

  if (request.name !== undefined) {
    const changed = await writePlaceChangedInTransaction(tx, places, {
      placeID: request.placeID,
      name: request.name,
    });

    if (changed.status === 'not_found') {
      return { status: 'not_found' };
    }

    if (changed.status === 'refused') {
      return { status: 'not_allowed', reason: 'key_refused', fault: changed.fault };
    }
  }

  return { status: 'done', placeID: request.placeID };
}
