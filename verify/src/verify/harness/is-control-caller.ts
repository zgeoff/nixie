import { controlHeaderName } from './constants.ts';

// Whether a request comes from the verify CLI, never from a page. A browser adds an `Origin` to every
// POST, even to its own site, and no page can leave it off, so a page whose name was pointed at this
// address is refused too.
export function isControlCaller(request: Pick<Request, 'method' | 'headers'>): boolean {
  return (
    request.method === 'POST' &&
    request.headers.get(controlHeaderName) !== null &&
    request.headers.get('origin') === null
  );
}
