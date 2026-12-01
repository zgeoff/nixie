import type { ToolOutcome } from '../types';
import { renderFailureMessage } from './render-failure-message';
import type { ConnectionUnavailable } from './types';

type ErrorOutcome = Extract<ToolOutcome, { readonly status: 'error' }>;

// The error outcome that every connector returns when a call cannot use its connection. A call that
// names a forgotten connection passes nothing, so the model learns neither the connection nor its
// status.
export function buildConnectionUnavailable(unavailable?: ConnectionUnavailable): ErrorOutcome {
  const failure = {
    code: 'connection_unavailable',
    ...(unavailable === undefined ? {} : { unavailable }),
  } as const;

  return {
    status: 'error',
    message: renderFailureMessage(failure, { nowMs: 0, detailChars: 0 }),
    failure,
  };
}
