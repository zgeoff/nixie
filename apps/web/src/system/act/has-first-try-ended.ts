import type { FetchStatus } from '@tanstack/react-query';

export interface ReadProgress {
  // whether the read has ever ended, loaded or failed
  readonly isFetched: boolean;
  readonly failureCount: number;
  readonly fetchStatus: FetchStatus;
}

// Whether a read has answered or failed once. A read that waits to try again counts as ended, because
// nixie may stay out of reach for minutes, and so does one the browser holds back while offline.
export function hasFirstTryEnded(read: ReadProgress): boolean {
  return read.isFetched || read.failureCount > 0 || read.fetchStatus === 'paused';
}
