import type { LogFields } from '@heynixie/logger';

// The log of a test's store, which fails the write whose commit hook threw.
export function throwHookFailure(event: string, fields?: LogFields): void {
  if (event === 'store.commit_hook_failed') {
    throw new Error(`a commit hook failed: ${JSON.stringify(fields)}`);
  }
}
