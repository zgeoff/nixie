import type { Log } from '@heynixie/kernel';
import { toErrorFields } from '@heynixie/logger';
import type { FailedCheck } from '../types.ts';

// Tells the person who runs nixie of a session check that no response explains.
export function writeCheckFailure(log: Log, failed: FailedCheck): void {
  log('web.session_check_failed', { step: failed.step, ...toErrorFields(failed.error) }, 'warn');
}
