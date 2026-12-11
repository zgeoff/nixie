import type { Log, WriteTransaction } from '@heynixie/log/records';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import type { DerivedLevel, PlaceContext, PlaceLevel } from '@heynixie/policy/place';
import {
  pickLevelMove,
  pickPlaceLevel,
  placesNarrowedCodec,
  readPlaces,
  writePlaceRemovedInTransaction,
} from '@heynixie/policy/place';
import { readPlaceRuleLists } from './read-place-rule-lists';
import { removePlaceFromRules } from './write-place-level-in-transaction';

export type NarrowRequest =
  | { readonly kind: 'lower'; readonly trust: Exclude<PlaceLevel, 'act' | 'self'> }
  | { readonly kind: 'remove' };

export type NarrowRefusal = 'not_found' | 'not_lower' | 'blocked_remove' | 'self_entry';

export type PlaceNarrowResult =
  | { readonly status: 'lowered'; readonly shortID: string; readonly trust: PlaceLevel }
  | { readonly status: 'removed'; readonly shortID: string }
  | { readonly status: 'refused'; readonly reason: NarrowRefusal };

export interface NarrowCall {
  readonly callID: string;
  readonly thread: string;
}

// Lowers or removes the entry with the short ID, and writes the notice of the change on the call's
// thread. It reads, plans and writes in one write transaction, so two calls on one entry cannot
// both pass the plan. A lower level only narrows the rules, so it needs no passkey.
export function writePlaceNarrowed(
  context: PlaceContext,
  shortID: string,
  request: NarrowRequest,
  call: NarrowCall,
): Promise<PlaceNarrowResult> {
  return withWriteTransaction(context.log.writer, async (tx): Promise<PlaceNarrowResult> => {
    const inTransaction: Log = { ...context.log, writer: { ...context.log.writer, db: tx } };

    const stored = await readPlaces(inTransaction);

    const target = stored.find((place) => !place.isRemoved && place.shortID === shortID);

    if (target === undefined) {
      return { status: 'refused', reason: 'not_found' };
    }

    const lists = await readPlaceRuleLists(tx);

    const level: DerivedLevel = pickPlaceLevel(target, lists);

    if (level === 'self') {
      return { status: 'refused', reason: 'self_entry' };
    }

    if (request.kind === 'remove') {
      if (level === 'blocked') {
        return { status: 'refused', reason: 'blocked_remove' };
      }

      await removePlaceFromRules(tx, context, target.key);
      await writePlaceRemovedInTransaction(tx, context, target.placeID);
      await writeNotice(tx, context, { shortID, call });

      return { status: 'removed', shortID };
    }

    if (pickLevelMove(level, request.trust) !== 'narrowing') {
      return { status: 'refused', reason: 'not_lower' };
    }

    const written = await context.writeLevel(tx, {
      key: target.key,
      level: request.trust,
      addedBy: 'you',
      isUnblocking: false,
      isLowering: true,
    });

    if (written.status === 'refused' || written.status === 'blocked') {
      return { status: 'refused', reason: 'not_found' };
    }

    await writeNotice(tx, context, { shortID, call, trust: request.trust });

    return { status: 'lowered', shortID, trust: request.trust };
  });
}

interface NarrowNotice {
  readonly shortID: string;
  readonly call: NarrowCall;
  readonly trust?: PlaceLevel;
}

async function writeNotice(
  tx: WriteTransaction,
  context: PlaceContext,
  notice: NarrowNotice,
): Promise<void> {
  await writeRecordsInTransaction(tx, context.log, [
    {
      kind: placesNarrowedCodec.kind,
      definitions: context.definitions(),
      thread: notice.call.thread,
      payload: placesNarrowedCodec.encode({
        shortID: notice.shortID,
        callID: notice.call.callID,
        ...(notice.trust === undefined ? {} : { trust: notice.trust }),
      }),
    },
  ]);
}
