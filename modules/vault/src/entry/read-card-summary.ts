import type { Log } from '@heynixie/log/records';
import { readEntryFacts } from './read-entry-facts';
import { readEntryLabel } from './read-entry-label';

// What a card of an approval shows about a card entry: its label and group, which no secret
// touches. Null for an account that holds no entry.
export interface CardSummary {
  readonly account: string;
  readonly label: string | null;
  readonly group: string;
  readonly currency: string | null;
  readonly isForgotten: boolean;
}

export async function readCardSummary(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  account: string,
): Promise<CardSummary | null> {
  const facts = await readEntryFacts(log.writer.db, account);

  if (facts === null) {
    return null;
  }

  return {
    account,
    label: await readEntryLabel(log, account),
    group: facts.groupName,
    currency: facts.currency,
    isForgotten: facts.state === 'forgotten',
  };
}
