import type { HostRequested } from './request-host.ts';
import { requestHost } from './request-host.ts';

export type RequestedCode =
  | { readonly kind: 'issued'; readonly code: string; readonly expiresAtMs: number }
  | Exclude<HostRequested<never>, { readonly kind: 'answered' }>;

// Asks the running host for an enrolment code over its socket.
export async function requestOperatorCode(
  socketPath: string,
  send: typeof fetch,
): Promise<RequestedCode> {
  const requested = await requestHost(socketPath, send, (client, options) =>
    client.issueCode({}, options),
  );

  return requested.kind === 'answered'
    ? {
        kind: 'issued',
        code: requested.value.code,
        expiresAtMs: requested.value.expiresAtMs,
      }
    : requested;
}
