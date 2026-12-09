import type { Log, LogTables } from '@heynixie/log/records';
import { parseJSONObject, writeRecordsInTransaction } from '@heynixie/log/records';
import { toRuleForm } from '@heynixie/policy/rules';
import type { Transaction } from 'kysely';
import { sql } from 'kysely';
import { readRulesInForce } from '../rule/read-rules-in-force';
import type { SeedResult } from '../rule/run-seed';
import { readCurrentRule } from '../runtime/read-current-rule';
import { writeRuntimeRuleInTransaction } from '../runtime/write-runtime-rule';
import type { InForceSeedOptions } from '../seed/run-in-force-seed';
import { runInForceSeedInTransaction } from '../seed/run-in-force-seed';
import { buildRuleHash } from '../utils/build-rule-hash';
import { readTaskRulesContext } from './read-task-rules-context';
import { taskRulesAnsweredCodec } from './task-rules-answered-codec';
import { taskRulesTakenBackCodec } from './task-rules-taken-back-codec';

export type TaskRulesUndo =
  | {
      readonly status: 'undone';
      readonly undone: readonly string[];
      readonly left: readonly { readonly ruleID: string; readonly reason: 'edited' }[];

      // the seed the undo ran, or null when it changed no rule
      readonly seed: SeedResult | null;
    }
  | { readonly status: 'not_found' };

// Reverses only what one approval wrote, while each rule is still at the revision that approval
// left it at; a revision rises on every change, so an older notice never undoes a later write.
export async function writeTaskRulesUndo(
  tx: Transaction<unknown>,
  options: InForceSeedOptions & { readonly log: Log },
  proposalID: string,
): Promise<TaskRulesUndo> {
  const answer = await readAnswer(tx, proposalID);

  if (answer === null) {
    return { status: 'not_found' };
  }

  const entries = await readRulesInForce(tx);

  const inForce = new Map(entries.map((entry) => [entry.ruleID, entry]));

  const context = await readTaskRulesContext(tx, options.log);

  const undone: { ruleID: string; hash: string | null; changeID: string }[] = [];
  const left: { ruleID: string; reason: 'edited' }[] = [];

  for (const write of answer.written) {
    const held = inForce.get(write.ruleID);

    if (held === undefined || held.revision !== write.revision || held.rule.hash !== write.hash) {
      left.push({ ruleID: write.ruleID, reason: 'edited' });
      continue;
    }

    const after =
      write.change === 'allow_added' ? null : await readUndoneRule(tx, write.ruleID, answer.taskID);

    const changeID = await writeRuntimeRuleInTransaction(tx, context, {
      ruleID: write.ruleID,
      rule: after,
      changedBy: 'owner',
      reason: `Undid the approval for the task ${answer.taskID}`,
    });

    const hash = after === null ? null : buildRuleHash(toRuleForm({ ...after, id: write.ruleID }));

    undone.push({ ruleID: write.ruleID, hash, changeID });
  }

  await writeRecordsInTransaction(tx, options.log, [
    {
      kind: taskRulesTakenBackCodec.kind,
      definitions: context.definitions(),
      payload: taskRulesTakenBackCodec.encode({
        taskID: answer.taskID,
        cause: 'undo',
        proposalID,
        written: undone,
        left,
      }),
    },
  ]);

  if (undone.length === 0) {
    return { status: 'undone', undone: [], left, seed: null };
  }

  const seed = await runInForceSeedInTransaction(tx, options);

  if (seed.status === 'refused') {
    throw seed.error;
  }

  return { status: 'undone', undone: undone.map((write) => write.ruleID), left, seed };
}

async function readAnswer(tx: Transaction<unknown>, proposalID: string) {
  const row = await tx
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select('payload')
    .where('kind', '=', taskRulesAnsweredCodec.kind)
    .where(sql`json_extract(payload, '$.proposalID')`, '=', proposalID)
    .executeTakeFirst();

  return row === undefined ? null : taskRulesAnsweredCodec.decode(parseJSONObject(row.payload));
}

// The ask rule without the block that names the task, which is the one block the approval added.
async function readUndoneRule(tx: Transaction<unknown>, ruleID: string, taskID: string) {
  const current = await readCurrentRule(tx, ruleID);

  if (current === null) {
    return null;
  }

  const { id: _id, except = [], ...body } = current.rule;
  const kept = except.filter((block) => !isApprovedBlock(block, taskID));

  return kept.length === 0 ? body : { ...body, except: kept };
}

function isApprovedBlock(block: Readonly<Record<string, unknown>>, taskID: string): boolean {
  const keys = Object.keys(block);
  const tasks = block['tasks'];

  return keys.length === 1 && Array.isArray(tasks) && tasks.length === 1 && tasks[0] === taskID;
}
