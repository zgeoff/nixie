import type { Log } from '@heynixie/kernel';
import { toErrorFields } from '@heynixie/logger';
import { ORPCError } from '@orpc/server';

// Logs an error that no procedure refused with. oRPC answers it as a refusal and tells nobody. One
// that comes after the client went away is the call being called off.
export function writeRequestFailure(
  log: Log,
  error: unknown,
  signal: AbortSignal | undefined,
): void {
  if (!(error instanceof ORPCError) && signal?.aborted !== true) {
    log('web.request_failed', { ...toErrorFields(error) }, 'error');
  }
}
