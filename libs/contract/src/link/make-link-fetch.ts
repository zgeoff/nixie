import { requireNoRedirect } from './require-no-redirect.ts';

export type LinkFetch = (url: string, init: RequestInit) => Promise<Response>;

export function makeLinkFetch(send: LinkFetch = sendWithFetch): LinkFetch {
  return async (url, init) => {
    // A followed redirect would carry the session or the token to another host.
    const response = await send(url, { ...init, redirect: 'manual' });

    await requireNoRedirect(response);

    return response;
  };
}

function sendWithFetch(url: string, init: RequestInit): Promise<Response> {
  return fetch(url, init);
}
