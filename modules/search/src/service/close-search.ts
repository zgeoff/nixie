import type { Clock, Log } from '@heynixie/kernel';
import { toErrorFields } from '@heynixie/logger';
import type { ErrorFields } from '@heynixie/logger';
import { match } from 'ts-pattern';
import type { Search } from '../create-search.ts';

export interface SearchCloseBudget {
  readonly clock: Clock;

  // The host's own stop timeout, so stopping search takes no longer than stopping a worker.
  readonly timeoutMs: number;
  readonly log: Log;
}

const SEARCH_PENDING =
  'search: the encoder is still finishing a text, and releases its model once that text ends';

// Closes search as the host stops, waiting at most the host's stop timeout. The encoder releases
// its model only once a run in flight ends, so a run that outlasts the wait is reported as still
// pending in the stop report's own words, and the close goes on until the model is released.
export async function closeSearch(
  search: Pick<Search, 'close'>,
  budget: SearchCloseBudget,
): Promise<readonly string[]> {
  const timer = new AbortController();

  const outcome = await Promise.race([waitForClose(search), waitForBudget(budget, timer.signal)]);

  timer.abort();

  return match(outcome)
    .with('closed', () => [])
    .with('waited', () => [SEARCH_PENDING])
    .with({ kind: 'failed' }, (failed) => {
      budget.log('search.close_failed', { ...failed.fields }, 'error');

      return [`search: the encoder failed to close: ${failed.fields.error}`];
    })
    .exhaustive();
}

// A close that fails after the wait ends is caught here too, so it never goes unhandled.
async function waitForClose(
  search: Pick<Search, 'close'>,
): Promise<'closed' | { kind: 'failed'; fields: ErrorFields }> {
  try {
    await search.close();

    return 'closed';
  } catch (error) {
    return { kind: 'failed', fields: toErrorFields(error) };
  }
}

async function waitForBudget(budget: SearchCloseBudget, signal: AbortSignal): Promise<'waited'> {
  await budget.clock.sleep(budget.timeoutMs, signal);

  return 'waited';
}
