// Each process sandbox preloads this into the Bun process it starts, in place of a tool route. A
// request to the tool port goes to the host socket that the last argument names, and any other
// request fails, as it does in a sandbox with no network.
import { GUEST_TOOL_PORT } from '@heynixie/sandbox';
import invariant from 'tiny-invariant';

const socketPath = process.argv.at(-1) ?? '';

invariant(socketPath !== '', 'the process names no socket for its tool route');

const send = globalThis.fetch;
const routeOrigin = `http://127.0.0.1:${String(GUEST_TOOL_PORT)}`;

globalThis.fetch = Object.assign(sendThroughRoute, { preconnect: send.preconnect });

function sendThroughRoute(
  input: Parameters<typeof fetch>[0],
  init?: RequestInit,
): Promise<Response> {
  const url = input instanceof Request ? input.url : String(input);

  if (new URL(url).origin !== routeOrigin) {
    return Promise.reject(new Error(`the sandbox has no route to ${url}`));
  }

  return send(input, { ...init, unix: socketPath });
}
