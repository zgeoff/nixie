import { requireNoRedirect } from './require-no-redirect.ts';

export type LinkFetch = (url: string, init: RequestInit) => Promise<Response>;

export function makeLinkFetch(send: LinkFetch): LinkFetch {
  return async (url, init) => {
    // A followed redirect would carry the session or the token to another host.
    const response = await send(url, { ...init, redirect: 'manual' });

    await requireNoRedirect(response);

    return response;
  };
}
