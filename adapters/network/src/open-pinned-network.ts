import { AddressRefusedError } from './address-refused-error.ts';
import { makeAddressCheck } from './address/make-address-check.ts';
import { makeRangeCheck } from './address/make-range-check.ts';
import { toBareHost } from './address/to-bare-host.ts';
import type { AddressRule } from './address/types.ts';
import { openPinnedSocket } from './open-pinned-socket.ts';
import { readCheckedAddress } from './read-checked-address.ts';
import { sendPinnedRequest } from './send-pinned-request.ts';
import type {
  Network,
  NetworkOptions,
  NetworkSocket,
  ReadRange,
  SocketRequest,
  Trust,
  WaysOut,
} from './types.ts';

interface Checks {
  readonly resolveHost: NetworkOptions['resolveHost'];
  readonly publicRule: AddressRule;
  readonly trust: Trust;
}

// Each request resolves its host once, checks every address, and connects to the one it checked.
// A bad denied range throws here, before anything goes out.
export function openPinnedNetwork(options: NetworkOptions, trust: Trust): Network {
  const checks: Checks = {
    resolveHost: options.resolveHost,
    publicRule: {
      check: makeAddressCheck(options.deniedRanges),
      refusal: 'which is not a public address',
    },
    trust,
  };

  const openWaysOut = (readRange: ReadRange): WaysOut => {
    const sendThrough = (url: string, init?: RequestInit): Promise<Response> =>
      sendRequest(checks, readRange, url, init);

    const openThrough = (url: string, request: SocketRequest): Promise<NetworkSocket> =>
      openSocket(checks, readRange, url, request);

    return { fetch: sendThrough, connect: openThrough };
  };

  return { ...openWaysOut(readNoRange), allowing: openWaysOut };
}

async function sendRequest(
  checks: Checks,
  readRange: ReadRange,
  url: string,
  init: RequestInit | undefined,
): Promise<Response> {
  const request = new Request(parseURL(url).href, init);
  const target = new URL(request.url);

  if (target.protocol !== 'https:' && target.protocol !== 'http:') {
    throw new AddressRefusedError(`only http and https URLs are fetched, not ${target.protocol}`);
  }

  const host = toBareHost(target.hostname);
  const bytes = request.body === null ? null : await request.arrayBuffer();
  const body = bytes === null ? null : Buffer.from(bytes);

  const rule = await readRule(checks, readRange, host);

  const address = await readCheckedAddress(host, {
    resolveHost: checks.resolveHost,
    rule,
    signal: request.signal,
  });

  // Nothing waits between this check and the connection, so an abort that came first sends nothing.
  request.signal.throwIfAborted();

  return sendPinnedRequest({ target, host, address, request, body, trust: checks.trust });
}

// A URL that does not parse never leaves, so it is a refusal, and the send ends refused.
function parseURL(url: string): URL {
  const target = URL.parse(url);

  if (target === null) {
    throw new AddressRefusedError(`${url} is not a URL`);
  }

  return target;
}

// A host the user named is checked against its range alone, and every other host against the
// public check.
async function readRule(checks: Checks, readRange: ReadRange, host: string): Promise<AddressRule> {
  const range = await readRange(host);

  if (range === null) {
    return checks.publicRule;
  }

  return { check: makeRangeCheck(range), refusal: `which is outside the range ${range}` };
}

async function openSocket(
  checks: Checks,
  readRange: ReadRange,
  url: string,
  request: SocketRequest,
): Promise<NetworkSocket> {
  const target = parseURL(url);

  if (target.protocol !== 'wss:' && target.protocol !== 'ws:') {
    throw new AddressRefusedError(`only ws and wss URLs are opened, not ${target.protocol}`);
  }

  const host = toBareHost(target.hostname);

  const rule = await readRule(checks, readRange, host);

  const address = await readCheckedAddress(host, {
    resolveHost: checks.resolveHost,
    rule,
    signal: request.signal,
  });

  request.signal.throwIfAborted();

  return openPinnedSocket({ ...request, target, host, address, trust: checks.trust });
}

function readNoRange(): Promise<null> {
  return Promise.resolve(null);
}
