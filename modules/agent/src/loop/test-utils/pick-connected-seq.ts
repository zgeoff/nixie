import type { ChosenModel } from '../service/types.ts';

// Where the provider's connection stands in the log, for a garden that holds one.
export function pickConnectedSeq(
  connectedSeqs: ReadonlyMap<string, number>,
  provider: string,
): Pick<ChosenModel<null>, 'connectedSeq'> {
  const connectedSeq = connectedSeqs.get(provider);

  return connectedSeq === undefined ? {} : { connectedSeq };
}
