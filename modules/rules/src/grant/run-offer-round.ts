import type { ActionResult, NextWake, WorkerContext } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { RulesScope } from '../schema/rules-tables.ts';
import { GRANT_TASK_OPERATION, OFFER_READ_LIMIT, grantTaskRefusalSchema } from './constants.ts';
import type { TaskOffers } from './create-task-offers.ts';
import { toOfferSubject } from './to-offer-subject.ts';

interface OfferRoundDeps extends Pick<
  TaskOffers,
  'writeOfferRenewed' | 'writeOffersClosed' | 'writeOffersSettled'
> {
  // how long a task's card waits for an answer
  readonly limitMs: number;
}

// Opens the card of each task whose rules are due, and opens it again when it lapses. The operation reads
// the task and the rules again, so it opens none for a task that ended or that the rules let run by now.
export async function runOfferRound(
  deps: OfferRoundDeps,
  context: WorkerContext<RulesScope>,
): Promise<NextWake> {
  const due = await context.read((tx) =>
    tx.db.selectFrom('rules_task_offers').selectAll().orderBy('offer_id').execute(),
  );

  for (const offer of due) {
    const isOpen = context.closing.aborted ? false : await runOffer(deps, context, offer);

    // nixie stopped before the card was up, so the next round opens it.
    if (!isOpen) {
      return { nextAtMs: null };
    }
  }

  return { nextAtMs: due.length === 0 ? null : await readNextLookMs(deps, context) };
}

interface DueOffer {
  readonly offer_id: string;
  readonly task_type: string;
  readonly task_id: string;
}

// False when nixie stopped on the way. The same offer asks once, so a later round reads what became of it.
async function runOffer(
  deps: OfferRoundDeps,
  context: WorkerContext<RulesScope>,
  offer: DueOffer,
): Promise<boolean> {
  const task = { type: offer.task_type, id: offer.task_id };
  const input = { taskID: offer.task_id };

  const result = await context.act(GRANT_TASK_OPERATION, input, { once: offer.offer_id });

  const state = pickCardState(result);

  if (state === 'stopped') {
    return false;
  }

  const renewedID = await context.write(async (tx) => {
    const isDue = await tx.db
      .selectFrom('rules_task_offers')
      .select('offer_id')
      .where('offer_id', '=', offer.offer_id)
      .executeTakeFirst();

    // The task changed, ended or was answered as the card opened. What is due now has its own offer.
    if (isDue === undefined) {
      if (state === 'open') {
        await tx.withdrawQuestions(toOfferSubject(offer.task_id));
      }

      return null;
    }

    return match(state)
      .with('open', () => null)
      .with('lapsed', () => deps.writeOfferRenewed(tx, offer.offer_id))
      .with('missing', async () => {
        await deps.writeOffersClosed(tx, task);

        return null;
      })
      .with('no', 'not-needed', async (answer) => {
        await deps.writeOffersSettled(tx, { task, answer });

        return null;
      })
      .exhaustive();
  });

  return renewedID === null ? true : runOffer(deps, context, { ...offer, offer_id: renewedID });
}

type CardState = 'stopped' | 'open' | 'lapsed' | 'missing' | 'no' | 'not-needed';

// A card that a rule denies, or whose yes failed, counts as a no, so the task goes on and asks as it goes.
function pickCardState(result: ActionResult): CardState {
  return match(result)
    .returnType<CardState>()
    .with({ kind: 'stopped' }, () => 'stopped')
    .with({ kind: 'expired' }, { kind: 'withdrawn' }, () => 'lapsed')
    .with({ kind: 'refused' }, (refused) => {
      const code = grantTaskRefusalSchema.safeParse(refused.refusal).data?.code;

      return code === 'missing' ? 'missing' : 'not-needed';
    })
    .with({ kind: 'asked' }, { kind: 'done' }, () => 'open')
    .otherwise(() => 'no');
}

// How long after a card runs out the round looks again, so the kernel has closed it by then.
const AFTER_EXPIRY_MS = 60_000;
const HOUR_MS = 60 * 60 * 1000;

// When the first card that waits has run out. One that you put off can wait past its first end, so a round
// that finds such a card looks again in an hour.
async function readNextLookMs(
  deps: OfferRoundDeps,
  context: WorkerContext<RulesScope>,
): Promise<number | null> {
  const actions = await context.read((tx) =>
    tx.readOwnActions(GRANT_TASK_OPERATION, { limit: OFFER_READ_LIMIT }),
  );

  const looksAtMs = actions
    .filter((action) => action.state === 'asked')
    .map((action) => (action.deadlineMs ?? action.askedAtMs + deps.limitMs) + AFTER_EXPIRY_MS)
    .map((atMs) => (atMs > context.atMs ? atMs : context.atMs + HOUR_MS));

  return looksAtMs.length === 0 ? null : Math.min(...looksAtMs);
}
