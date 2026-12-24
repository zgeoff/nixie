import { ActionFailureError } from '../../system/act/action-failure-error.ts';

// Whether nixie answered that this session has no such operation, as in an app without the feature.
export function isOutOfReach(error: Error | null): boolean {
  return error instanceof ActionFailureError && error.result.kind === 'unreachable';
}
