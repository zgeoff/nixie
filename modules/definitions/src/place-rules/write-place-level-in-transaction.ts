import type { WriteTransaction } from '@heynixie/log/records';
import type {
  DerivedLevel,
  PlaceKey,
  PlaceLevelResult,
  PlaceLevelWrite,
  PlaceWriteContext,
} from '@heynixie/policy/place';
import {
  checkPlaceKey,
  formatPlaceKey,
  pickLevelMove,
  pickPlaceLevel,
  planPlaceLevel,
  readPlaces,
  writePlaceAddedInTransaction,
  writePlaceChangedInTransaction,
} from '@heynixie/policy/place';
import type { ProposalContext } from '@heynixie/proposals';
import { readPlaceRuleLists } from './read-place-rule-lists';
import { writePlaceRulePattern } from './write-place-rule-pattern';

export type PlaceLevelContext = PlaceWriteContext;

export function toRuleContext(context: PlaceLevelContext): ProposalContext {
  return {
    log: context.log,
    clock: context.log.writer.clock,
    definitions: context.definitions,
  };
}

// Gives the place of a key the level: it adds or marks the entry and lists the key in the place
// rules that give the level, in the caller's transaction. A level never lowers unless the write
// says so, and a block never lifts unless it says so.
export async function writePlaceLevelInTransaction(
  tx: WriteTransaction,
  context: PlaceLevelContext,
  write: PlaceLevelWrite,
): Promise<PlaceLevelResult> {
  const places = await readPlaces({ ...context.log, writer: { ...context.log.writer, db: tx } });

  const keyText = formatPlaceKey(write.key);

  const entry = places.find(
    (place) =>
      !place.isRemoved &&
      place.key.kind === write.key.kind &&
      formatPlaceKey(place.key) === keyText,
  );

  const lists = await readPlaceRuleLists(tx);

  const current: DerivedLevel = entry === undefined ? 'none' : pickPlaceLevel(entry, lists);

  if (current === 'blocked' && !write.isUnblocking) {
    return { status: 'blocked' };
  }

  const move = pickLevelMove(current, write.level);

  // an entry that is new has nothing to lower
  if (move === 'same' || (move === 'narrowing' && !write.isLowering && entry !== undefined)) {
    return { status: 'unchanged', placeID: entry?.placeID ?? null };
  }

  const fault = checkPlaceKey(write.key, write.level, write.addedBy);

  if (fault !== null && !(fault === 'raw_key' && entry !== undefined)) {
    return { status: 'refused', fault };
  }

  const plan = planPlaceLevel(write.level);
  const mark = plan.isMarked ? 'known' : null;
  let placeID = entry?.placeID ?? null;

  if (entry === undefined) {
    const added = await writePlaceAddedInTransaction(tx, context, {
      key: write.key,
      mark,
      name: write.name ?? null,
      addedBy: write.addedBy,
    });

    if (added.status === 'refused') {
      return added;
    }

    placeID = added.placeID;
  } else if (entry.mark !== mark && entry.mark !== 'self') {
    await writePlaceChangedInTransaction(tx, context, { placeID: entry.placeID, mark });
  }

  const ruleContext = toRuleContext(context);

  for (const base of ['blocked', 'read', 'act'] as const) {
    await writePlaceRulePattern(tx, ruleContext, {
      base,
      key: write.key,
      isListed: plan.lists[base],
    });
  }

  await context.runInForce(tx);

  const raised = move === 'widening' ? 'raised' : 'lowered';

  return { status: entry === undefined ? 'added' : raised, placeID };
}

// Takes the key out of every place rule, for a place that leaves the directory. The caller runs
// the in-force seed.
export async function removePlaceFromRules(
  tx: WriteTransaction,
  context: PlaceLevelContext,
  key: PlaceKey,
): Promise<void> {
  const ruleContext = toRuleContext(context);

  for (const base of ['blocked', 'read', 'act'] as const) {
    await writePlaceRulePattern(tx, ruleContext, { base, key, isListed: false });
  }
}
