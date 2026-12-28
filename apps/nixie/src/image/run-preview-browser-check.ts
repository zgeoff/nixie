import type { LinkFetch } from '@heynixie/contract';
import {
  buildNixieClient,
  clientHeaderName,
  readErrorStatus,
  sessionCookieName,
} from '@heynixie/contract';
import { toSettledResult } from '@zgeoff/std';
import { readClientPage } from './read-client-page.ts';

interface BrowserObservations {
  readonly pageFailures: readonly string[];
  readonly browserOperations?: readonly string[];
}

export async function runPreviewBrowserCheck(
  url: string,
  send: LinkFetch,
): Promise<BrowserObservations> {
  const headers = { 'sec-fetch-dest': 'document' };

  const page = await send(url, { headers, redirect: 'manual' });

  const cookie = page.headers
    .getSetCookie()
    .find((line) => line.startsWith(`${sessionCookieName}=`))
    ?.split(';')[0];

  if (cookie === undefined || cookie === '' || cookie === `${sessionCookieName}=`) {
    return { pageFailures: ['the preview served no session cookie on document navigation'] };
  }

  const client = buildNixieClient({
    baseURL: url,
    headers: { [clientHeaderName]: 'preview-check', cookie },
    fetch: send,
  });

  const listed = await toSettledResult(client.list({}));
  const failures = await readClientPage(url, page, send);

  if (listed.status === 'rejected') {
    const status = readErrorStatus(listed.reason);
    const detail = status === undefined ? '' : ` (HTTP ${status})`;

    failures.push(`the browser could not list operations with the preview session cookie${detail}`);
  }

  if (page.headers.get('cache-control')?.includes('no-store') !== true) {
    failures.push('the preview must serve a no-store page when signing in a browser');
  }

  const again = await send(url, { headers: { ...headers, cookie }, redirect: 'manual' });

  if (
    again.status !== 200 ||
    again.headers.getSetCookie().some((line) => line.startsWith(`${sessionCookieName}=`))
  ) {
    failures.push('the preview did not keep the browser signed in on the next navigation');
  }

  return {
    pageFailures: failures,
    ...(listed.status === 'fulfilled'
      ? { browserOperations: listed.value.operations.map((listing) => listing.operation) }
      : {}),
  };
}
