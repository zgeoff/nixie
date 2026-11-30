import {
  queueCommitHook,
  withWriteTransaction,
  writeRecordsInTransaction,
} from '@heynixie/log/records';
import type { Transaction } from 'kysely';
import { match } from 'ts-pattern';
import type { DefinitionsContext } from '../runtime-task/types';
import type { RuleContext } from '../runtime/write-runtime-rule';
import { writeRuntimeRuleState } from '../runtime/write-runtime-rule-state';
import { runInForceSeedInTransaction } from '../seed/run-in-force-seed';
import type { DefinitionsTables } from '../types';
import type { RuleResolution } from './pick-rule-resolution-move';
import { pickRuleResolutionMove } from './pick-rule-resolution-move';
import { rulesConflictResolvedCodec } from './rules-conflict-resolved-codec';

export type RuleResolutionResult =
  | { readonly status: 'resolved'; readonly changeID: string }
  | { readonly status: 'refused'; readonly code: 'NOT_FOUND' | 'CHANGED'; readonly reason: string };

export type RuleResolutionContext = Pick<RuleContext, 'log' | 'clock' | 'definitions'> &
  Pick<DefinitionsContext, 'inForceSeed' | 'onSeeded' | 'wakeExport'>;

// Ends the conflict of a rule's change in force, then seeds in the same transaction, so a `repo`
// choice has the repo's version in force at the commit. A refused seed rolls the choice back.
export function writeRuleResolution(
  context: RuleResolutionContext,
  resolution: RuleResolution,
): Promise<RuleResolutionResult> {
  return withWriteTransaction(context.log.writer, (tx) =>
    writeRuleResolutionInTransaction(tx, context, resolution),
  );
}

// The caller owns the transaction, so it can check what the choice needs inside that transaction.
export async function writeRuleResolutionInTransaction(
  tx: Transaction<unknown>,
  context: RuleResolutionContext,
  resolution: RuleResolution,
): Promise<RuleResolutionResult> {
  const at = context.clock.now();
  const tables = tx.$extendTables<DefinitionsTables>();

  const change = await tables
    .selectFrom('runtime_rules')
    .select(['change_id', 'base_hash', 'definitions_hash'])
    .where('rule_id', '=', resolution.ruleID)
    .where('state', '=', 'in_force')
    .executeTakeFirst();

  const definitions = await tables
    .selectFrom('definition_rules')
    .select('rule_hash')
    .where('rule_id', '=', resolution.ruleID)
    .executeTakeFirst();

  const move = pickRuleResolutionMove({
    change: change ?? null,
    definitionsHash: definitions?.rule_hash ?? null,
    resolution,
  });

  if (move.status === 'refused') {
    return move;
  }

  await match(move)
    .with({ status: 'keep-nixie' }, (kept) => writeNixieKept(tx, kept.changeID, at))
    .with({ status: 'keep-repo' }, (kept) =>
      writeRepoKept(tx, {
        ruleID: resolution.ruleID,
        changeID: kept.changeID,
        seededHash: kept.seededHash,
        at,
      }),
    )
    .exhaustive();

  await writeRecordsInTransaction(tx, context.log, [
    {
      kind: rulesConflictResolvedCodec.kind,
      definitions: context.definitions(),
      payload: rulesConflictResolvedCodec.encode({
        changeID: move.changeID,
        ruleID: resolution.ruleID,
        keep: resolution.keep,
      }),
    },
  ]);

  const seed = await runInForceSeedInTransaction(tx, context.inForceSeed);

  if (seed.status === 'refused') {
    throw seed.error;
  }

  queueCommitHook(tx, () => {
    context.onSeeded(seed);
    context.wakeExport();
  });

  return { status: 'resolved', changeID: move.changeID };
}

async function writeNixieKept(tx: Transaction<unknown>, changeID: string, at: number) {
  await tx
    .$extendTables<DefinitionsTables>()
    .updateTable('runtime_rules')
    .set((eb) => ({ base_hash: eb.ref('definitions_hash'), updated_at: at }))
    .where('change_id', '=', changeID)
    .execute();
}

interface RepoKept {
  readonly ruleID: string;
  readonly changeID: string;
  readonly seededHash: string | null;
  readonly at: number;
}

// Keeping the repo's version is your answer to the conflict, so that version applies at once, with
// no widening check, as the version seeded from the definitions.
async function writeRepoKept(tx: Transaction<unknown>, kept: RepoKept) {
  const tables = tx.$extendTables<DefinitionsTables>();

  await writeRuntimeRuleState(tx, { changeID: kept.changeID, to: 'retired', at: kept.at });

  await tables.deleteFrom('seeded_rules').where('rule_id', '=', kept.ruleID).execute();

  if (kept.seededHash !== null) {
    await tables
      .insertInto('seeded_rules')
      .values({ rule_id: kept.ruleID, rule_hash: kept.seededHash })
      .execute();
  }
}
