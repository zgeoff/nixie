import type { ComputerReply } from '@heynixie/wire/computer';
import invariant from 'tiny-invariant';
import { createPage } from './create-page';
import type { BrowserState } from './types';

// Clears the cookies, the local storage, the databases and the caches that each origin holds in the
// browser profile. The storage clear runs through a page of the profile, so it opens a page of its
// own when no tab is open and closes it again.
export async function clearSite(
  state: BrowserState,
  origins: readonly string[],
): Promise<ComputerReply> {
  const hosts = origins.flatMap((origin) => {
    const host = URL.parse(origin)?.hostname;

    return host === undefined ? [] : [host];
  });

  await Promise.all(hosts.map((domain) => state.context.clearCookies({ domain })));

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
