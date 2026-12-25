import type { InputOf, OperationName } from '@heynixie/contract';
import { buildConnectionURL } from './build-connection-url.ts';
import type { ConnectionSocket } from './types.ts';

// The browser sends the session cookie with the request, as it does with each call.
export function openBrowserSocket<Name extends OperationName>(
  operation: Name,
  input: InputOf<Name>,
): ConnectionSocket {
  return new WebSocket(buildConnectionURL(globalThis.location.origin, operation, input));
}
