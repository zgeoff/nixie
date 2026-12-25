import type { AnsweredAsk, SubjectRef, WiredPort, WriteTx } from '@heynixie/kernel';
import type { RulesScope } from '../schema/rules-tables.ts';
import {
  GRANT_TASK_OPERATION,
  TASK_OFFERED_KIND,
  TASK_OFFER_CLOSED_KIND,
  grantTaskInputSchema,
} from './constants.ts';
import type { TaskGrants } from './create-task-grants.ts';
import { toOfferSubject } from './to-offer-subject.ts';
import type { RuledTask, TaskAnswer, TaskProposal } from './types.ts';

interface TaskOffersDeps extends Pick<TaskGrants, 'readProposal'> {
  // Hears what became of a task's card, in the commit that settles it.
  readonly onAnswered: WiredPort<[TaskAnswer], void>;
}

export interface TaskOffers {
  // Null when no card is due, because the task was given no tool by name, started at once, or may do all
  // of it already.
  readonly writeOffer: (tx: WriteTx<RulesScope>, task: RuledTask) => Promise<TaskProposal | null>;

  // Ends what is due for the task, and closes its card.
  readonly writeOffersClosed: (tx: WriteTx<RulesScope>, task: SubjectRef) => Promise<void>;

  // The same, then says what became of the card.
  readonly writeOffersSettled: (tx: WriteTx<RulesScope>, settled: TaskAnswer) => Promise<void>;

  // Hears each answer to a card that the rules raised, and acts on one to a task's card.
  readonly writeOffersAnswered: (tx: WriteTx<RulesScope>, answered: AnsweredAsk) => Promise<void>;

  // Asks again in place of a card that is over with no answer, and gives the new offer. Null when the
  // offer isn't due any more.
  readonly writeOfferRenewed: (tx: WriteTx<RulesScope>, offerID: string) => Promise<string | null>;
}

// A card for a task's rules, from the commit that makes the task until you answer it. A later offer for
// the same task takes the place of the one before it, open card included.
export function createTaskOffers(deps: TaskOffersDeps): TaskOffers {
  const writeOffersSettled = async (
    tx: WriteTx<RulesScope>,
    settled: TaskAnswer,
  ): Promise<void> => {
    await writeOffersClosed(tx, settled.task);

    await deps.onAnswered(tx.wired, settled);
  };

  return {
    writeOffersClosed,
    writeOffersSettled,
    writeOffersAnswered: async (tx, answered) => {
      const asked = answered.asked;

      if (asked?.operation !== GRANT_TASK_OPERATION) {
        return;
      }

      const taskID = grantTaskInputSchema.parse(asked.input).taskID;

      const due = await tx.db
        .selectFrom('rules_task_offers')
        .selectAll()
        .where('task_id', '=', taskID)
        .execute();

      for (const row of due) {
        const task = { type: row.task_type, id: row.task_id };

        if (answered.choice === 'reject') {
          await writeOffersSettled(tx, { task, answer: 'no' });
        } else {
          // The rules of a yes settle this one. When they can't be written, the worker looks again.
          await writeOfferClosed(tx, row.offer_id);
          await writeOfferDue(tx, task);
        }
      }
    },
    writeOfferRenewed: async (tx, offerID) => {
      const row = await tx.db
        .selectFrom('rules_task_offers')
        .selectAll()
        .where('offer_id', '=', offerID)
        .executeTakeFirst();

      if (row === undefined) {
        return null;
      }

      await writeOfferClosed(tx, offerID);

      return writeOfferDue(tx, { type: row.task_type, id: row.task_id });
    },
    writeOffer: async (tx, task) => {
      await writeOffersClosed(tx, task.task);

      const isChange = (task.agreed ?? null) !== null;

      if (!isChange && (!task.startsLater || task.operations.length === 0)) {
        return null;
      }

      const proposal = await deps.readProposal(tx, task);

      if (!isChange && proposal.changes.length === 0) {
        return null;
      }

      await writeOfferDue(tx, task.task);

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
    await writeOfferClosed(tx, row.offer_id);
  }

  await tx.withdrawQuestions(toOfferSubject(task.id));
}

async function writeOfferClosed(tx: WriteTx<RulesScope>, offerID: string): Promise<void> {
  await tx.append({
    kind: TASK_OFFER_CLOSED_KIND,
    subject: { type: 'rules.task-offer', id: offerID },
    clear: {},
  });
}

async function writeOfferDue(tx: WriteTx<RulesScope>, task: SubjectRef): Promise<string> {
  const subject = tx.newSubject('rules.task-offer');

  await tx.append({
    kind: TASK_OFFERED_KIND,
    subject,
    clear: { taskType: task.type, taskID: task.id },
  });

  return subject.id;
}
