import { controlHeaderName } from './harness/constants.ts';

// Sends a request of the http driver, with the header that the control routes ask for.
export function sendControlRequest(url: URL, init: RequestInit): Promise<Response> {
  const headers = new Headers(init.headers);

  if (url.pathname.startsWith('/control/')) {
    headers.set(controlHeaderName, '1');
  }

  return fetch(url, { ...init, headers });
}
