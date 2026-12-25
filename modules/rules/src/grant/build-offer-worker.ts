import type { Worker } from '@heynixie/kernel';
import type { ConsentOptions } from '../policy/types.ts';
import type { RulesScope } from '../schema/rules-tables.ts';
import { GRANT_TASK_OPERATION, TASK_OFFERED_KIND } from './constants.ts';
import type { TaskOffers } from './create-task-offers.ts';
import { runOfferRound } from './run-offer-round.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

// Opens each task's card, and opens it again when it lapses.
export function buildOfferWorker(
  offers: TaskOffers,
  consent: Pick<ConsentOptions, 'questionLimitByOperationMs' | 'questionLimitMs'>,
): Worker<RulesScope> {
  const limitMs =
    consent.questionLimitByOperationMs?.[GRANT_TASK_OPERATION] ?? consent.questionLimitMs;

  return {
    name: 'task-offers',
    everyMs: DAY_MS,
    wakesOn: { kinds: [TASK_OFFERED_KIND] },
    work: (context) => runOfferRound({ ...offers, limitMs }, context),
  };
}
