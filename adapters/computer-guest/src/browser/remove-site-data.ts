import type { Cookie } from 'playwright-core';
import invariant from 'tiny-invariant';
import type { BrowserState } from './types.ts';

// Clears the cookies, storage, databases and caches that each origin holds in the browser's profile,
// a parent domain's cookies for the origin included.
export async function removeSiteData(
  state: BrowserState,
  origins: readonly string[],
): Promise<void> {
  const urls = origins.flatMap((origin) => URL.parse(origin) ?? []);

  const held = await state.context.cookies();

  const sent = held.filter((cookie) => urls.some((url) => isCookieSentTo(cookie, url.hostname)));

  await Promise.all(
    sent.map((cookie) =>
      state.context.clearCookies({ name: cookie.name, domain: cookie.domain, path: cookie.path }),
    ),
  );

  const browser = state.context.browser();

  invariant(browser, 'a launched Chromium has a browser');

  // the storage of an origin clears through a page's own session, so it takes a page
  state.isOpening = true;

  const page = await state.context.newPage().finally(() => {
    state.isOpening = false;
  });

  try {
    const session = await state.context.newCDPSession(page);

    for (const url of urls) {
      await session.send('Storage.clearDataForOrigin', { origin: url.origin, storageTypes: 'all' });
    }
  } finally {
    await page.close();
  }
}

// Whether the browser sends a cookie to a host: a cookie of one host names it, and a cookie of a
// parent domain names a parent of it.
function isCookieSentTo(cookie: Cookie, host: string): boolean {
  const domain = cookie.domain.replace(/^\./u, '').toLowerCase();

  return host === domain || host.endsWith(`.${domain}`);
}
