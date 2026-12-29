import { PlaceRefusedError } from '@heynixie/kernel';
import type { PageAddress } from '../address/parse-page-address.ts';
import { MOST_FILE_BYTES } from '../constants.ts';
import type { WebSettings } from '../types.ts';
import type { FetchContext } from './types.ts';

const HEADERS = {
  'user-agent': 'Mozilla/5.0 (compatible; nixie-fetch/1.0)',
  accept:
    'text/markdown, text/html;q=0.9, application/xhtml+xml;q=0.9, text/plain;q=0.8, */*;q=0.7',
};

export interface OpenedPage {
  // The URL that the reply came from.
  readonly url: string;
  readonly response: Response;
}

// Asks for a page. An http address that names no port is tried over https first, and over http only
// when no https connection opened.
export async function openPage(
  address: PageAddress,
  mayTryHTTPS: boolean,
  limits: Pick<WebSettings, 'pageBytes'>,
  context: Pick<FetchContext, 'network' | 'signal'>,
): Promise<OpenedPage> {
  const send = async (url: string): Promise<OpenedPage> => ({
    url,
    response: await context.network.fetch(url, {
      headers: HEADERS,
      redirect: 'manual',
      signal: context.signal,

      // The reader stops at its own limit, and the network fails a reply past this one.
      maxBytes: Math.max(limits.pageBytes, MOST_FILE_BYTES) * 2,
    }),
  });

  if (!mayTryHTTPS || address.origins.length === 1) {
    return send(address.href);
  }

  try {
    return await send(toHTTPS(address.href));
  } catch (error) {
    if (!(error instanceof PlaceRefusedError) || context.signal.aborted) {
      throw error;
    }

    return send(address.href);
  }
}

function toHTTPS(href: string): string {
  const url = new URL(href);

  url.protocol = 'https:';

  return url.href;
}
