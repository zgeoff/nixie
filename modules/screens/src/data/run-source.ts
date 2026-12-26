import { PlaceRefusedError } from '@heynixie/kernel';
import type { WorkerContext } from '@heynixie/kernel';
import type { ScreensOptions, ScreensScope } from '../types.ts';
import { parseHop } from './parse-hop.ts';

export type SourceRun =
  | {
      readonly kind: 'whole';
      readonly status: number;
      readonly type: string;
      readonly body: string;
      readonly retryAfter: string | null;
    }

  // The rules, or a check of where the site sent nixie on to, said no.
  | { readonly kind: 'refused'; readonly reason: string }
  | { readonly kind: 'failed'; readonly reason: string }

  // nixie stops, so nothing is known of the source.
  | { readonly kind: 'cut' };

// Asks for one declared address, and follows it on the same site.
export async function runSource(
  context: Pick<WorkerContext<ScreensScope>, 'closing' | 'network'>,
  options: Pick<ScreensOptions, 'scanText' | 'isPublicSite'>,
  url: string,
): Promise<SourceRun> {
  // The rules changed or a secret was added since the page was published.
  if (options.scanText(url, { shapes: true, isAddress: true }) !== null) {
    return { kind: 'refused', reason: 'the address holds a secret' };
  }

  if (!options.isPublicSite(new URL(url).origin)) {
    return { kind: 'refused', reason: 'it is no site on the internet' };
  }

  try {
    return await runHops(context, options.scanText, url);
  } catch (error) {
    if (context.closing.aborted) {
      return { kind: 'cut' };
    }

    return error instanceof PlaceRefusedError && !error.canClear
      ? { kind: 'refused', reason: error.message }
      : { kind: 'failed', reason: 'the site gave no whole answer of 2 MiB or less' };
  }
}

const MAX_HOPS = 5;
const MAX_BYTES = 2 * 1024 * 1024;

async function runHops(
  context: Pick<WorkerContext<ScreensScope>, 'closing' | 'network'>,
  scanText: ScreensOptions['scanText'],
  url: string,
): Promise<SourceRun> {
  let next = url;

  for (let count = 0; count <= MAX_HOPS; count += 1) {
    const response = await context.network.fetch(next, {
      maxBytes: MAX_BYTES,
      signal: context.closing,
    });

    const location = response.headers.get('location');

    if (response.status < 300 || response.status >= 400 || location === null) {
      return {
        kind: 'whole',
        status: response.status,
        type: response.headers.get('content-type') ?? '',
        body: await response.text(),
        retryAfter: response.headers.get('retry-after'),
      };
    }

    await response.body?.cancel();

    const hop = parseHop(next, location, scanText);

    if (hop.kind === 'refused') {
      return hop;
    }

    next = hop.url;
  }

  return { kind: 'failed', reason: 'the site sent nixie on too many times' };
}
