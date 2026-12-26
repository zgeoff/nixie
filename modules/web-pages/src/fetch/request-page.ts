import { PlaceRefusedError } from '@heynixie/kernel';
import { pickBodyKind } from '@heynixie/page-text';
import { parsePageAddress } from '../address/parse-page-address.ts';
import type { PageAddress } from '../address/parse-page-address.ts';
import type { WebSettings } from '../types.ts';
import { canBeBotChallenge, findBotChallenge } from './find-bot-challenge.ts';
import { findRetryAfterMs } from './find-retry-after-ms.ts';
import { openPage } from './open-page.ts';
import type { OpenedPage } from './open-page.ts';
import { readHopRefusal } from './read-hop-refusal.ts';
import { readLimitedBody } from './read-limited-body.ts';
import type { AskedAddress, FetchContext, FetchDeps, FetchFault, SiteReply } from './types.ts';

export type RequestEnd =
  | SiteReply
  | FetchFault

  // Another try may work.
  | { readonly kind: 'no-answer'; readonly reason: string };

// Asks for a page once, through its redirects. nixie checks the address of each redirect before it goes
// there, and each request goes to the very address that was checked.
export async function requestPage(
  deps: FetchDeps,
  start: PageAddress,
  asked: AskedAddress,
  context: FetchContext,
): Promise<RequestEnd> {
  let address = start;
  let given = start.href;
  let sentBy: string | null = null;

  for (let number = 0; number <= deps.settings.redirects; number += 1) {
    const refusal = await readHopRefusal(deps, asked, { address, given, number, sentBy }, context);

    if (refusal !== null) {
      return refusal;
    }

    const answer = await readAnswer(deps, address, number === 0, context);

    if (answer.kind !== 'redirect') {
      return answer;
    }

    const next = parsePageAddress(answer.location);

    if (next.kind === 'invalid') {
      return {
        kind: 'failed',
        reason: `${address.host} redirected to a place nixie doesn't go: ${next.reason}`,
      };
    }

    sentBy = address.host;
    address = next.address;
    given = answer.location;
  }

  return {
    kind: 'failed',
    reason: `the page redirected more than ${String(deps.settings.redirects)} times`,
  };
}

type Answer = RequestEnd | { readonly kind: 'redirect'; readonly location: string };

async function readAnswer(
  deps: FetchDeps,
  address: PageAddress,
  mayTryHTTPS: boolean,
  context: FetchContext,
): Promise<Answer> {
  try {
    const opened = await openPage(address, mayTryHTTPS, deps.settings, context);

    const location = findLocation(opened);

    if (location !== null) {
      await opened.response.body?.cancel();

      return { kind: 'redirect', location };
    }

    return await readReply(opened, deps.settings, deps.clock.now());
  } catch (error) {
    if (context.signal.aborted) {
      throw error;
    }

    if (error instanceof PlaceRefusedError) {
      return error.canClear
        ? { kind: 'no-answer', reason: error.message }
        : { kind: 'refused', reason: error.message, host: address.host };
    }

    return { kind: 'no-answer', reason: `${address.site} gave no answer${formatCode(error)}` };
  }
}

const REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);

function findLocation(opened: OpenedPage): string | null {
  const location = opened.response.headers.get('location');

  if (location === null || !REDIRECT_STATUSES.has(opened.response.status)) {
    return null;
  }

  // One that is no URL goes on as it is, and is refused as an address.
  return URL.parse(location, opened.url)?.href ?? location;
}

async function readReply(
  opened: OpenedPage,
  limits: Pick<WebSettings, 'pageBytes' | 'pictureBytes'>,
  nowMs: number,
): Promise<SiteReply> {
  const response = opened.response;
  const status = response.status;
  const headers = Object.fromEntries(response.headers);
  const contentType = response.headers.get('content-type');
  const kind = pickBodyKind(contentType);
  const limit = kind === 'picture' ? limits.pictureBytes : limits.pageBytes;

  const body =
    kind === 'binary'
      ? { bytes: new Uint8Array(0), isTruncated: false }
      : await readLimitedBody(response, limit);

  if (kind === 'binary') {
    await response.body?.cancel();
  }

  // The marks it looks for are plain ASCII, which any charset of the web keeps.
  const words = canBeBotChallenge(status) ? new TextDecoder('latin1').decode(body.bytes) : null;

  return {
    kind: 'answered',
    url: opened.url,
    status,
    contentType,
    ...body,
    blocked: findBotChallenge(status, headers, words),
    retryAfterMs: findRetryAfterMs(status, headers, nowMs),
  };
}

function formatCode(error: unknown): string {
  return error instanceof Error && 'code' in error && typeof error.code === 'string'
    ? ` (${error.code})`
    : '';
}
