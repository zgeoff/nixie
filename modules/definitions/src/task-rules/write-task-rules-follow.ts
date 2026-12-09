import type { Log } from '@heynixie/log/records';
import type { Transaction } from 'kysely';
import type { SeedResult } from '../rule/run-seed';
import type { InForceSeedOptions } from '../seed/run-in-force-seed';
import { runInForceSeedInTransaction } from '../seed/run-in-force-seed';
import type { SnapshotTasks } from '../types';
import { pickTaskRulesMove } from './pick-task-rules-move';
import { readAuthorityHash } from './read-authority-hash';
import { withdrawTaskRulesProposal } from './withdraw-task-rules-proposal';
import { writeTaskRulesTakeBack } from './write-task-rules-take-back';

export interface TaskRulesFollow {
  // the tasks in force before the seed
  readonly before: SnapshotTasks;
  readonly seed: SeedResult;

  // `define` for a change of nixie's own, such as an undo
  readonly kind: 'define' | 'repo_version';
}

// After a seed that moved a job's version without a define, such as an undo or the repo's version
// put in force, takes the rules of each job whose authority moved back, in the same transaction,
// and seeds again so the next call reads them. Returns the seed in force at the end.
export async function writeTaskRulesFollow(
  tx: Transaction<unknown>,
  options: InForceSeedOptions & { readonly log: Log },
  follow: TaskRulesFollow,
): Promise<SeedResult> {
  if (follow.seed.status === 'refused' || follow.seed.inForce === null) {
    return follow.seed;
  }

  const after = new Map(follow.seed.inForce.tasks.map((task) => [task.id, task.hash]));

  let isTakenBack = false;

  for (const task of follow.before) {
    const hash = after.get(task.id) ?? null;

    if (hash === task.hash) {
      continue;
    }

    const move = pickTaskRulesMove({
      kind: hash === null ? 'undefine' : follow.kind,
      before: await readAuthorityHash(tx, task.hash),
      after: hash === null ? null : await readAuthorityHash(tx, hash),
    });

    if (move.takeBack !== null) {
      const written = await writeTaskRulesTakeBack(tx, options.log, {
        taskID: task.id,
        cause: move.takeBack,
      });

      await withdrawTaskRulesProposal(tx, options.log, task.id);

      isTakenBack ||= written.length > 0;
    }
  }

  if (!isTakenBack) {
    return follow.seed;
  }

  const seed = await runInForceSeedInTransaction(tx, options);

  if (seed.status === 'refused') {
    throw seed.error;
  }

  return seed;
}
