// Makes the fetch that posts each push notice. A subscription's endpoint is the browser's word, so
// each post leaves through the proxy at proxyURL, which resolves the host once and connects to an
// address it checked as public.
export function makePushFetch(
  proxyURL: string,
  send: typeof fetch,
): (url: string, init: BunFetchRequestInit) => Promise<Response> {
  // Bun's fetch skips even an explicit proxy for a host that NO_PROXY or no_proxy lists, unless
  // respectNoProxy is false
  return (url, init) => send(url, { ...init, proxy: { url: proxyURL, respectNoProxy: false } });
}
