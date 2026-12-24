import { parsePageAddress } from '../address/parse-page-address.ts';
import type { PageAddress } from '../address/parse-page-address.ts';
import { rewritePageURL } from '../address/rewrite-page-url.ts';
import { MOST_TRIES } from '../constants.ts';
import { startTimeLimit } from '../utils/start-time-limit.ts';
import { readPageReply } from './read-page-reply.ts';
import { requestPage } from './request-page.ts';
import type { RequestEnd } from './request-page.ts';
import type { FetchContext, FetchDeps, FetchEnd, FetchFault, SiteReply } from './types.ts';

// Fetches a page. A known site's address is tried in its raw or JSON form first, and then as given when
// the site has no such form or wants to be left alone there.
export async function readSitePage(
  deps: FetchDeps,
  asked: string,
  context: FetchContext,
): Promise<FetchEnd> {
  const given = parsePageAddress(asked);

  if (given.kind === 'invalid') {
    return { kind: 'refused', reason: given.reason };
  }

  const rewritten = rewritePageURL(asked);
  const clean = rewritten === null ? null : parsePageAddress(rewritten);

  if (clean?.kind === 'address') {
    const reply = await readAddress(deps, clean.address, asked, context);

    if (!shouldTryAsGiven(reply)) {
      return finishFetch(deps, clean.address, reply, context);
    }
  }

  const reply = await readAddress(deps, given.address, asked, context);

  return finishFetch(deps, given.address, reply, context);
}

type AddressEnd = SiteReply | FetchFault;

const RETRY_WAIT_MS = 1000;

// Asks for an address up to 3 times within the time limit, and leaves a site alone that asked for it.
async function readAddress(
  deps: FetchDeps,
  address: PageAddress,
  asked: string,
  context: FetchContext,
): Promise<AddressEnd> {
  const paused = await waitOutPause(deps, address, context.signal);

  if (paused !== null) {
    return paused;
  }

  using limit = startTimeLimit(deps.clock, deps.settings.timeLimitMs, context.signal);

  const limited = { ...context, signal: limit.signal };

  try {
    for (let tried = 1; ; tried += 1) {
      const end = await requestPage(deps, address, asked, limited);

      if (end.kind === 'answered') {
        setPauses(deps, address, end);
      }

      if (tried === MOST_TRIES || !canTryAgain(end)) {
        return toAddressEnd(end);
      }

      const isWaiting = await waitOutPause(deps, address, limit.signal);

      if (isWaiting !== null) {
        return toAddressEnd(end);
      }

      await deps.clock.sleep(tried * RETRY_WAIT_MS, limit.signal);

      limit.signal.throwIfAborted();
    }
  } catch (error) {
    if (!limit.hasPassed() || context.signal.aborted) {
      throw error;
    }

    return {
      kind: 'failed',
      reason: `${address.site} did not answer within ${String(deps.settings.timeLimitMs / 1000)} seconds`,
    };
  }
}

// Waits out a short pause of the site, and returns a long one.
async function waitOutPause(
  deps: FetchDeps,
  address: PageAddress,
  signal: AbortSignal,
): Promise<FetchFault | null> {
  const untilMs = deps.pauses.readEndMs(address.site);

  if (untilMs === null) {
    return null;
  }

  const leftMs = untilMs - deps.clock.now();

  if (leftMs > deps.settings.pauseWaitMs) {
    return { kind: 'paused', host: address.site, untilMs };
  }

  await deps.clock.sleep(leftMs, signal);

  return null;
}

// A site that wants to be left alone is, and so is the one that redirected there. An answer from bot
// protection asks for no pause.
function setPauses(deps: FetchDeps, address: PageAddress, reply: SiteReply): void {
  const asksForPause = reply.status === 429 || reply.status === 503 || reply.retryAfterMs !== null;

  if (reply.blocked !== null || !asksForPause) {
    return;
  }

  for (const site of new Set([address.site, new URL(reply.url).host])) {
    deps.pauses.set(site, reply.retryAfterMs);
  }
}

function canTryAgain(end: RequestEnd): boolean {
  return end.kind === 'answered'
    ? isRateLimited(end) || (end.status >= 500 && end.blocked === null)
    : end.kind === 'no-answer';
}

function isRateLimited(reply: SiteReply): boolean {
  return (
    reply.blocked === null &&
    (reply.status === 429 ||
      reply.status === 503 ||
      (reply.status === 403 && reply.retryAfterMs !== null))
  );
}

function toAddressEnd(end: RequestEnd): AddressEnd {
  return end.kind === 'no-answer' ? { kind: 'failed', reason: end.reason } : end;
}

function shouldTryAsGiven(end: AddressEnd): boolean {
  return end.kind === 'answered' ? end.status === 404 || isRateLimited(end) : end.kind === 'paused';
}

function finishFetch(
  deps: FetchDeps,
  address: PageAddress,
  end: AddressEnd,
  context: FetchContext,
): Promise<FetchEnd> {
  return end.kind === 'answered'
    ? readPageReply(deps, address.href, end, context)
    : Promise.resolve(end);
}
