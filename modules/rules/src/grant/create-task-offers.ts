import type { SubjectRef, WriteTx } from '@heynixie/kernel';
import type { RulesScope } from '../schema/rules-tables.ts';
import { TASK_OFFERED_KIND, TASK_OFFER_CLOSED_KIND } from './constants.ts';
import type { TaskGrants } from './create-task-grants.ts';
import { toOfferSubject } from './to-offer-subject.ts';
import type { RuledTask, TaskProposal } from './types.ts';

export interface TaskOffers {
  // Null when no rule is due, because the task was given no tool by name, started at once, or may do all
  // of it already.
  readonly writeOffer: (tx: WriteTx<RulesScope>, task: RuledTask) => Promise<TaskProposal | null>;

  // Ends what is due for the task, and closes its card.
  readonly writeOffersClosed: (tx: WriteTx<RulesScope>, task: SubjectRef) => Promise<void>;
}

// A card for a task's rules, from the commit that makes the task until a worker opens it. A later offer
// for the same task takes the place of the one before it, open card included.
export function createTaskOffers(deps: Pick<TaskGrants, 'readProposal'>): TaskOffers {
  return {
    writeOffersClosed,
    writeOffer: async (tx, task) => {
      await writeOffersClosed(tx, task.task);

      if (!task.startsLater || task.operations.length === 0) {
        return null;
      }

      const proposal = await deps.readProposal(tx, task);

      if (proposal.changes.length === 0) {
        return null;
      }

      await tx.append({
        kind: TASK_OFFERED_KIND,
        subject: tx.newSubject('rules.task-offer'),
        clear: { taskType: task.task.type, taskID: task.task.id },
      });

      return proposal;
    },
  };
}

async function writeOffersClosed(tx: WriteTx<RulesScope>, task: SubjectRef): Promise<void> {
  const due = await tx.db
    .selectFrom('rules_task_offers')
    .select('offer_id')
    .where('task_type', '=', task.type)
    .where('task_id', '=', task.id)
    .execute();

  for (const row of due) {
    await tx.append({
      kind: TASK_OFFER_CLOSED_KIND,
      subject: { type: 'rules.task-offer', id: row.offer_id },
      clear: {},
    });
  }

  await tx.withdrawQuestions(toOfferSubject(task.id));
}
