import type { WorkerContext } from '@heynixie/kernel';
import type { RulesScope } from '../schema/rules-tables.ts';
import { GRANT_TASK_OPERATION, TASK_OFFER_CLOSED_KIND } from './constants.ts';
import { toOfferSubject } from './to-offer-subject.ts';

// Opens the card of each task whose rules are due, once. The operation reads the task and the rules
// again, so it opens none for a task that ended or that the rules let run by now.
export async function runOfferRound(context: WorkerContext<RulesScope>): Promise<void> {
  const due = await context.read((tx) =>
    tx.db.selectFrom('rules_task_offers').selectAll().orderBy('offer_id').execute(),
  );

  for (const offer of due) {
    if (context.closing.aborted) {
      return;
    }

    const result = await context.act(
      GRANT_TASK_OPERATION,
      { taskID: offer.task_id },
      { once: offer.offer_id },
    );

    // nixie stopped before the card was up, so the next round opens it.
    if (result.kind === 'stopped') {
      return;
    }

    await context.write(async (tx) => {
      const isDue = await tx.db
        .selectFrom('rules_task_offers')
        .select('offer_id')
        .where('offer_id', '=', offer.offer_id)
        .executeTakeFirst();

      // The task changed or ended as the card opened, and what is due now gets a card of its own.
      if (isDue === undefined) {
        await tx.withdrawQuestions(toOfferSubject(offer.task_id));

        return;
      }

      await tx.append({
        kind: TASK_OFFER_CLOSED_KIND,
        subject: { type: 'rules.task-offer', id: offer.offer_id },
        clear: {},
      });
    });
  }
}
