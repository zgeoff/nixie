import { use } from 'react';
import invariant from 'tiny-invariant';
import { BrowserLockContext } from './browser-lock-context.ts';
import type { BrowserLock } from './types.ts';

export function useBrowserLock(): BrowserLock {
  const lock = use(BrowserLockContext);

  invariant(lock, 'render inside the app, which provides the lock');

  return lock;
}
