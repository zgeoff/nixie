import type { ComputerReply } from '@heynixie/wire/computer';
import invariant from 'tiny-invariant';
import { createPage } from './create-page';
import type { BrowserState } from './types';

// Clears the cookies, local storage, databases and caches that each origin holds in the browser
// profile, a parent domain's cookies for the origin included. The storage clear runs through a
// page of the profile, so it opens a page of its own when no tab is open.
export async function removeSiteData(
  state: BrowserState,
  origins: readonly string[],
): Promise<ComputerReply> {
  const hosts = origins.flatMap((origin) => {
    const host = URL.parse(origin)?.hostname;

    return host === undefined ? [] : [host];
  });

  const held = await state.context.cookies();

  await Promise.all(
    held
      .filter((cookie) => hosts.some((host) => isCookieSentTo(cookie.domain, host)))
      .map((cookie) =>
        state.context.clearCookies({
          name: cookie.name,
          domain: cookie.domain,
          path: cookie.path,
        }),
      ),
  );

  const [open] = [...state.tabs.values()];
  const ownPage = open === undefined ? await createPage(state) : null;
  const page = open?.page ?? ownPage;

  invariant(page, 'a page of the profile exists');

  const session = await state.context.newCDPSession(page);

  try {
    for (const origin of origins) {
      await session.send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' });
    }
  } finally {
    await session.detach().catch(() => null);

    if (open === undefined) {
      await page.close();
    }
  }

  return { kind: 'cleared', ok: true };
}

// Whether the browser sends a cookie of this domain to the host: a host-only cookie names the host,
// and a cookie of a parent domain starts with a dot or names a parent of it
function isCookieSentTo(cookieDomain: string, host: string): boolean {
  const domain = cookieDomain.replace(/^\./u, '').toLowerCase();

  return host === domain || host.endsWith(`.${domain}`);
}
