import { controlHeaderName } from './harness/constants.ts';

// Sends a request of the http driver, with the header that the control routes ask for. A control
// request follows no redirect, because it goes to the program of its own target alone.
export function sendControlRequest(url: URL, init: RequestInit): Promise<Response> {
  if (!url.pathname.startsWith('/control/')) {
    return fetch(url, init);
  }

  const headers = new Headers(init.headers);

  headers.set(controlHeaderName, '1');

  return fetch(url, { ...init, headers, redirect: 'manual' });
}
