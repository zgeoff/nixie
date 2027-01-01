import { waitFor } from '@zgeoff/testing';
import type { WaitForOptions } from '@zgeoff/testing';

export function waitForStub(
  attempt: () => void,
  options: Pick<WaitForOptions, 'timeoutMs'> = {},
): Promise<void> {
  return waitFor(attempt, { ...options, intervalMs: 1 });
}
