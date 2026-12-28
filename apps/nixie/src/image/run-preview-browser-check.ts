import type { LinkFetch } from '@heynixie/contract';
import { buildNixieClient, clientHeaderName, sessionCookieName } from '@heynixie/contract';
import { collectClientFailures } from './collect-client-failures.ts';
import { readClientPage } from './read-client-page.ts';

export async function runPreviewBrowserCheck(url: string, send: LinkFetch): Promise<string[]> {
  const headers = { 'sec-fetch-dest': 'document' };

  const page = await send(url, { headers, redirect: 'manual' });

  const cookie = page.headers
    .getSetCookie()
    .find((line) => line.startsWith(`${sessionCookieName}=`))
    ?.split(';')[0];

  if (!cookie || cookie === `${sessionCookieName}=`) {
    return ['the preview served no session cookie on document navigation'];
  }

  const client = buildNixieClient({
    baseURL: url,
    headers: { [clientHeaderName]: 'preview-check', cookie },
    fetch: send,
  });

  const listed = await client.list({});
  const pageFailures = await readClientPage(url, page, send);

  const failures = collectClientFailures({
    url,
    pageFailures,
    operations: listed.operations.map((listing) => listing.operation),
  });

  if (!page.headers.get('cache-control')?.includes('no-store')) {
    failures.push('the preview must serve a no-store page when signing in a browser');
  }

  const again = await send(url, { headers: { ...headers, cookie }, redirect: 'manual' });

  if (
    again.status !== 200 ||
    again.headers.getSetCookie().some((line) => line.startsWith(`${sessionCookieName}=`))
  ) {
    failures.push('the preview did not keep the browser signed in on the next navigation');
  }

  return failures;
}
