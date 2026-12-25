import type { OperationName } from '@heynixie/contract';
import type { WebModule } from './types.ts';

// The operations that cards offer and whose standing may change with what this operation reads: the one
// of each module that checks an offer and watches it.
export function collectWatchedCardOffers(
  modules: readonly WebModule<string>[],
  operation: OperationName,
): readonly string[] {
  return modules.flatMap((module) =>
    module.cardOfferCheck !== undefined &&
    (module.watches ?? []).some((watch) => watch.operations.includes(operation))
      ? [module.cardOfferCheck.operation]
      : [],
  );
}
