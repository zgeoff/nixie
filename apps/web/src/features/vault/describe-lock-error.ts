import { describePressError } from '../../system/errors/describe-press-error.ts';
import { LockStepError } from './lock-step-error.ts';

export function describeLockError(error: unknown): string {
  return error instanceof LockStepError
    ? error.message
    : describePressError('Nothing changed.', error);
}
