import type { UseQueryResult } from '@tanstack/react-query';
import { useQueries } from '@tanstack/react-query';
import { hasFirstTryEnded } from '../act/has-first-try-ended.ts';
import { useReadAct } from '../act/use-read-act.ts';
import { buildOfferStandingKey } from '../modules/build-offer-standing-key.ts';
import type { OfferStanding } from '../modules/types.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import type { CardOffer } from './collect-card-offers.ts';
import { collectCardOffers } from './collect-card-offers.ts';
import type { Question } from './types.ts';

export interface CardOffers {
  // what the card still offers beside the approval
  readonly offers: readonly CardOffer[];

  // what you should know before you approve
  readonly warnings: readonly string[];

  // whether nixie said how each offer stands now, or failed to
  readonly isSettled: boolean;
}

// What each card offers as things stand now, in the order of the questions. A question keeps the offers
// that nixie made when it asked, so the module that checks an offer reads how it stands. An offer that
// no module checks, or whose check failed, stays as nixie made it.
export function useCardOffers(questions: readonly Question[]): readonly CardOffers[] {
  const modules = useWebModules();
  const read = useReadAct();
  const cards = questions.map((question) => collectCardOffers(question));

  const checks = new Map(
    cards.flat().flatMap((offer) => {
      const check = modules.find(
        (module) => module.cardOfferCheck?.operation === offer.operation,
      )?.cardOfferCheck;

      return check === undefined ? [] : [[toOfferKey(offer), { offer, check }] as const];
    }),
  );

  const reads = useQueries({
    queries: [...checks.values()].map((one) => ({
      queryKey: [...buildOfferStandingKey(one.offer.operation), one.offer.input],
      queryFn: () => one.check.readStanding(one.offer.input, read),
      staleTime: Number.POSITIVE_INFINITY,
    })),
  });

  const standings = new Map([...checks.keys()].map((key, index) => [key, reads[index]]));

  return cards.map((offers) => {
    const standing = offers.map((offer) => standings.get(toOfferKey(offer)));

    return {
      offers: offers.filter((_, index) => standing[index]?.data?.isOffered !== false),
      warnings: [...new Set(standing.flatMap((one) => one?.data?.warning ?? []))],
      isSettled: standing.every((one) => one === undefined || !isReading(one)),
    };
  });
}

function toOfferKey(offer: CardOffer): string {
  return JSON.stringify([offer.operation, offer.input]);
}

// A read that failed once counts as ended, because nixie may stay out of reach for minutes. One that
// goes out again after a change doesn't, because its answer can move the buttons.
function isReading(read: UseQueryResult<OfferStanding>): boolean {
  return !hasFirstTryEnded(read) || (read.fetchStatus === 'fetching' && read.failureCount === 0);
}
