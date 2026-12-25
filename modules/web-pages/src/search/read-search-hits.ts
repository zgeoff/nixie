import type { AttemptContext, SealedSecret } from '@heynixie/kernel';
import { PlaceRefusedError, SendRefusedError } from '@heynixie/kernel';
import { MOST_TRIES } from '../constants.ts';
import type { SearchReply, WebOptions, WebScope, WebSettings } from '../types.ts';
import { startTimeLimit } from '../utils/start-time-limit.ts';
import type { SearchIntent } from './search-intent.ts';

export interface SearchEnd {
  readonly reply: SearchReply | { readonly kind: 'no-answer' } | { readonly kind: 'no-key' };

  // Whether the provider may have billed for any of the tries.
  readonly mayBeBilled: boolean;
}

export interface SearchDeps extends Pick<WebOptions, 'clock' | 'search'> {
  readonly settings: WebSettings;

  // the key in use, or null
  readonly readKey: (
    context: Pick<AttemptContext<WebScope>, 'read'>,
  ) => Promise<SealedSecret | null>;
}

const SEARCH_LIMIT_MS = 15_000;

// A provider that asks for a longer pause gets no other try.
const LONGEST_WAIT_MS = 5000;

// Asks the provider up to 3 times within the time limit, under the one charge.
export async function readSearchHits(
  deps: SearchDeps,
  intent: SearchIntent,
  context: Pick<AttemptContext<WebScope>, 'attempt' | 'network' | 'read' | 'signal'>,
): Promise<SearchEnd> {
  const key = await deps.readKey(context);

  // Nothing says what an attempt that nixie never heard the end of came to.
  let mayBeBilled = context.attempt > 1;

  if (key === null) {
    return { reply: { kind: 'no-key' }, mayBeBilled };
  }

  using limit = startTimeLimit(deps.clock, SEARCH_LIMIT_MS, context.signal);

  const input = {
    query: intent.query,
    limit: intent.limit,
    sites: intent.sites,
    freshness: intent.freshness,
  };

  // The attempt before may have made all its tries, under the same charge.
  const mostTries = context.attempt > 1 ? 1 : MOST_TRIES;

  for (let tried = 1; ; tried += 1) {
    const reply = await readReply(deps, input, { key, context, limit: limit.signal });

    mayBeBilled ||= canBeBilled(reply);

    const waitMs = pickWaitMs(reply, tried);

    if (tried === mostTries || waitMs === null || waitMs > LONGEST_WAIT_MS) {
      return { reply: reply.kind === 'not-sent' ? { kind: 'no-answer' } : reply, mayBeBilled };
    }

    await deps.clock.sleep(waitMs, limit.signal);

    context.signal.throwIfAborted();

    if (limit.hasPassed()) {
      return { reply: reply.kind === 'not-sent' ? { kind: 'no-answer' } : reply, mayBeBilled };
    }
  }
}

type Reply =
  | SearchReply
  | { readonly kind: 'no-answer' }

  // no connection to the provider opened
  | { readonly kind: 'not-sent' };

interface SentSearch {
  readonly key: SealedSecret;
  readonly context: Pick<AttemptContext<WebScope>, 'network' | 'signal'>;
  readonly limit: AbortSignal;
}

async function readReply(
  deps: SearchDeps,
  input: Parameters<WebOptions['search']['readHits']>[0],
  sent: SentSearch,
): Promise<Reply> {
  try {
    return await deps.search.readHits(input, {
      network: sent.context.network,
      key: sent.key,
      signal: sent.limit,
    });
  } catch (error) {
    if (sent.context.signal.aborted) {
      throw error;
    }

    if (error instanceof PlaceRefusedError) {
      return { kind: 'not-sent' };
    }

    // The key may not go to the provider's address, so no other try helps. The send ends with the
    // reason.
    if (error instanceof SendRefusedError) {
      throw error;
    }

    return { kind: 'no-answer' };
  }
}

// A provider that wants fewer searches, or refuses one, did no work. After any other end nixie can't
// tell.
function canBeBilled(reply: Reply): boolean {
  return !['not-sent', 'rate-limited', 'refused'].includes(reply.kind);
}

const RETRY_WAIT_MS = 1000;

// How long to wait before another try, or null when none would help.
function pickWaitMs(reply: Reply, tried: number): number | null {
  if (reply.kind === 'hits' || reply.kind === 'refused' || reply.kind === 'unreadable') {
    return null;
  }

  return reply.kind === 'rate-limited' && reply.retryAfterMs !== null
    ? reply.retryAfterMs
    : tried * RETRY_WAIT_MS;
}
