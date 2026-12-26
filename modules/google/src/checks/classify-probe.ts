import { match } from 'ts-pattern';
import type { PermissionState } from '../types.ts';
import type { GoogleReply } from '../wire/call-google.ts';

const API_OFF_REASONS: ReadonlySet<string> = new Set(['accessNotConfigured', 'SERVICE_DISABLED']);

// What the cheap read of a permission says about it, or null when it says nothing, such as for a limit
// or an error of Google's servers.
export function classifyProbe(reply: GoogleReply): PermissionState | null {
  return match(reply)
    .returnType<PermissionState | null>()
    .with({ kind: 'ok' }, () => 'granted')
    .with({ kind: 'refused', status: 403 }, (refused) =>
      refused.reasons.some((reason) => API_OFF_REASONS.has(reason)) ? 'api-off' : 'left-out',
    )
    .with(
      { kind: 'refused' },
      { kind: 'rate-limited' },
      { kind: 'server-error' },
      { kind: 'ended' },
      { kind: 'unauthorised' },
      () => null,
    )
    .exhaustive();
}
