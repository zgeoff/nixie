export interface CallsSearch {
  // the ring that a notification led here for
  readonly ring?: string;
}

// The Calls page's search from the address bar.
export function readCallsSearch(search: Record<string, unknown>): CallsSearch {
  const ring = search['ring'];

  return typeof ring === 'string' && ring !== '' ? { ring } : {};
}
