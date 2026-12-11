import type { Log } from '@heynixie/log/records';
import type { LeveledPlace } from '@heynixie/policy/place';
import { buildPlaceRules, readPlaces } from '@heynixie/policy/place';
import type { Transaction } from 'kysely';
import { readDefinitionsInForce } from '../definition/read-definitions-in-force';
import { writeRuntimeRuleInTransaction } from '../runtime/write-runtime-rule';
import { readSnapshotLegacy } from '../snapshot/read-snapshot-policy';
import { readTaskRulesContext } from '../task-rules/read-task-rules-context';

export interface PlacesUpgradeOptions {
  readonly log: Log;

  // the IDs of the rules that the definitions repo holds, which win over a place rule of the upgrade
  readonly repoRuleIDs: ReadonlySet<string>;
}

// Turns the levels of an older release into place rules, once: when the snapshot in force comes
// from before the marks. It writes each place rule as a change of nixie's own, unless the repo holds
// the rule, and returns the IDs it left. A deployment with no snapshot in force holds no level.
export async function runPlacesUpgrade(
  tx: Transaction<unknown>,
  options: PlacesUpgradeOptions,
): Promise<readonly string[]> {
  const inForce = await readDefinitionsInForce(tx);

  if (inForce === null) {
    return [];
  }

  const policy = await readSnapshotLegacy(tx, inForce.snapshotHash);

  if (policy === null || !policy.isBeforeMarks) {
    return [];
  }

  const stored = await readPlaces({ ...options.log, writer: { ...options.log.writer, db: tx } });

  // an entry that the seed added and nobody changed takes its rules from places.yaml
  const leveled: LeveledPlace[] = stored
    .filter((place) => !place.isRemoved && place.addedBy !== 'seed')
    .map((place) => ({ key: place.key, level: place.storedLevel }));

  const context = await readTaskRulesContext(tx, options.log);

  const kept: string[] = [];

  for (const built of buildPlaceRules(leveled)) {
    if (options.repoRuleIDs.has(built.id)) {
      kept.push(built.id);
      continue;
    }

    await writeRuntimeRuleInTransaction(tx, context, {
      ruleID: built.id,
      rule: built.rule,
      changedBy: 'nixie',
      reason: 'Wrote the place rules for the levels of your places',
    });
  }

  return kept;
}
