import type { Log } from '@heynixie/kernel';
import { toErrorFields } from '@heynixie/logger';

// Logs a request that failed in a way nixie did not expect, with no word of the request.
export function makeFaultLog(
  log: Log,
  event: 'web.request_failed' | 'host.request_failed',
): (error: unknown) => void {
  return (error) => {
    log(event, { ...toErrorFields(error) }, 'error');
  };
}
