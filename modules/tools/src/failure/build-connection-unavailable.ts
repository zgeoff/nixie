import type { ToolOutcome } from '../types';
import { renderFailureMessage } from './render-failure-message';
import type { ConnectionUnavailable } from './types';

type ErrorOutcome = Extract<ToolOutcome, { readonly status: 'error' }>;

// The error outcome that every connector returns when a call cannot use its connection. A call that
// names a forgotten connection passes nothing. A call that names none while several are live passes
// `detail`, which lists the ones to name.
export function buildConnectionUnavailable(
  unavailable?: ConnectionUnavailable,
  detail?: string,
): ErrorOutcome {
  const failure = {
    code: 'connection_unavailable',
    ...(unavailable === undefined ? {} : { unavailable }),
    ...(detail === undefined ? {} : { detail }),
  } as const;

  return {
    status: 'error',
    message: renderFailureMessage(failure, { nowMs: 0, detailChars: 1000 }),
    failure,
  };
}
