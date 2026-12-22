// Each process sandbox preloads this into the Bun process it starts. A request to the port that a
// guest asks on goes to the host's port that the last argument names, and any other request fails,
// as it does in a sandbox with no network.
import { GUEST_TOOL_PORT } from '@heynixie/sandbox';
import invariant from 'tiny-invariant';

const answerPort = Number(process.argv.at(-1));

invariant(Number.isInteger(answerPort), 'the process names no port for its answer');

const send = globalThis.fetch;
const routeOrigin = `http://127.0.0.1:${String(GUEST_TOOL_PORT)}`;

globalThis.fetch = Object.assign(sendThroughRoute, { preconnect: send.preconnect });

function sendThroughRoute(
  input: Parameters<typeof fetch>[0],
  init?: RequestInit,
): Promise<Response> {
  const request =
    input instanceof Request ? new Request(input, init) : new Request(String(input), init);

  const url = new URL(request.url);

  if (url.origin !== routeOrigin) {
    return Promise.reject(new Error(`the sandbox has no route to ${request.url}`));
  }

  url.port = String(answerPort);

  return send(new Request(url.href, request));
}
