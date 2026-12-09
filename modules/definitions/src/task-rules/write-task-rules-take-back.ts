import type { Log } from '@heynixie/log/records';
import { writeRecordsInTransaction } from '@heynixie/log/records';
import { toRuleForm } from '@heynixie/policy/rules';
import type { Transaction } from 'kysely';
import { readRulesInForce } from '../rule/read-rules-in-force';
import { writeRuntimeRuleInTransaction } from '../runtime/write-runtime-rule';
import { buildRuleHash } from '../utils/build-rule-hash';
import { collectTaskRuleTakeBack } from './collect-task-rule-take-back';
import { readTaskRulesAnswers } from './read-task-rules-answers';
import { readTaskRulesContext } from './read-task-rules-context';
import { taskRulesTakenBackCodec } from './task-rules-taken-back-codec';

export type TakeBackCause = 'undefine' | 'authority_changed' | 'reused_id' | 'repo_version';

export interface TaskRulesTakeBack {
  readonly taskID: string;
  readonly cause: TakeBackCause;
}

// The caller runs the in-force seed in the same transaction, so a grant taken back stops applying
// at the next call. Returns the rule IDs it changed.
export async function writeTaskRulesTakeBack(
  tx: Transaction<unknown>,
  log: Log,
  takeBack: TaskRulesTakeBack,
): Promise<readonly string[]> {
  const inForce = await readRulesInForce(tx);
  const answers = await readTaskRulesAnswers(tx, takeBack.taskID);

  const addedAllows = new Map(
    answers.flatMap((answer) =>
      answer.written
        .filter((write) => write.change === 'allow_added')
        .map((write) => [write.ruleID, write.hash] as const),
    ),
  );

  const writes = collectTaskRuleTakeBack({
    rules: inForce.map((entry) => ({ rule: entry.rule.rule, hash: entry.rule.hash })),
    taskID: takeBack.taskID,
    addedAllows,
  });

  if (writes.length === 0) {
    return [];
  }

  const context = await readTaskRulesContext(tx, log);

  const written: { ruleID: string; hash: string | null; changeID: string }[] = [];

  for (const write of writes) {
    const changeID = await writeRuntimeRuleInTransaction(tx, context, {
      ruleID: write.ruleID,
      rule: write.after,
      changedBy: 'nixie',
      reason: `Took back the rules of the task ${takeBack.taskID}`,
    });

    const hash =
      write.after === null ? null : buildRuleHash(toRuleForm({ ...write.after, id: write.ruleID }));

    written.push({ ruleID: write.ruleID, hash, changeID });
  }

  await writeRecordsInTransaction(tx, log, [
    {
      kind: taskRulesTakenBackCodec.kind,
      definitions: context.definitions(),
      payload: taskRulesTakenBackCodec.encode({
        taskID: takeBack.taskID,
        cause: takeBack.cause,
        proposalID: null,
        written,
        left: [],
      }),
    },
  ]);

  return written.map((write) => write.ruleID);
}
