import { PlaceRefusedError, checkNetworkPass, readRequestBody } from '@heynixie/kernel';
import type {
  CheckedPass,
  NetworkPass,
  NetworkRequest,
  NetworkSocket,
  NetworkSocketRequest,
} from '@heynixie/kernel';
import { createAddressRules } from './address/create-address-rules.ts';
import type { AddressedPlace } from './address/create-address-rules.ts';
import { toBareHost } from './address/to-bare-host.ts';
import type { FindAddressRefusal } from './address/types.ts';
import { openPinnedSocket } from './open-pinned-socket.ts';
import { readCheckedAddress } from './read-checked-address.ts';
import { sendPinnedRequest } from './send-pinned-request.ts';
import type { Network, NetworkOptions, Trust } from './types.ts';

interface Checks {
  readonly resolveHost: NetworkOptions['resolveHost'];
  readonly localOrigins: ReadonlySet<string>;
  readonly makeRule: (place: AddressedPlace) => FindAddressRefusal;
  readonly trust: Trust;
}

// Each request shows its pass, resolves its host once, checks every address, and connects to the one
// it checked. A bad setting throws here, before anything goes out.
export function openPinnedNetwork(options: NetworkOptions, trust: Trust): Network {
  const checks: Checks = {
    resolveHost: options.resolveHost,
    localOrigins: new Set(options.localOrigins.map((origin) => parseOrigin(origin))),
    makeRule: createAddressRules(options),
    trust,
  };

  const sendThrough = (
    pass: NetworkPass,
    url: string,
    init: NetworkRequest = {},
  ): Promise<Response> =>
    runChecked(pass, url, (checked) => sendRequest(checks, checked, url, init));

  const openThrough = (
    pass: NetworkPass,
    url: string,
    init: NetworkSocketRequest = {},
  ): Promise<NetworkSocket> =>
    runChecked(pass, url, (checked) => openSocket(checks, checked, url, init));

  return { fetch: sendThrough, connect: openThrough, localOrigins: checks.localOrigins };
}

function parseOrigin(text: string): string {
  const origin = URL.parse(text)?.origin;

  if (origin !== text) {
    throw new Error(`${text} is not an origin: write it as http://localhost:11434`);
  }

  return origin;
}

// Checks the pass before anything else, so a place that no rule allowed has no name looked up. A
// request counts as one that left, until its error shows that no connection opened.
async function runChecked<T>(
  pass: NetworkPass,
  url: string,
  open: (checked: CheckedPass) => Promise<T>,
): Promise<T> {
  const checked = checkNetworkPass(pass, url);

  try {
    return await open(checked);
  } catch (error) {
    if (error instanceof PlaceRefusedError || error instanceof NeverOpenedError) {
      checked.takeBack();
    }

    throw error instanceof NeverOpenedError ? error.cause : error;
  }
}

// Wraps an error that is no refusal and came before any connection, such as an abort.
class NeverOpenedError extends Error {
  constructor(cause: unknown) {
    super('nothing left nixie', { cause });

    this.name = 'NeverOpenedError';
  }
}

// What a reply may weigh when the caller says nothing of it.
const REPLY_MOST_BYTES = 32 * 1024 * 1024;

async function sendRequest(
  checks: Checks,
  checked: CheckedPass,
  url: string,
  init: NetworkRequest,
): Promise<Response> {
  const maxBytes = init.maxBytes ?? REPLY_MOST_BYTES;

  const prepared = await prepare(async () => {
    // A limit that no count reaches would let one reply go on for good.
    if (!Number.isSafeInteger(maxBytes)) {
      throw new RangeError(`maxBytes is ${String(maxBytes)}: give a whole number of bytes`);
    }

    const built = new Request(url, init);

    const either = AbortSignal.any([checked.signal, built.signal]);

    const bytes = await readRequestBody(built, either);

    return { request: built, signal: either, body: bytes === null ? null : Buffer.from(bytes) };
  });

  const request = prepared.request;
  const signal = prepared.signal;

  const target = new URL(request.url);

  requireScheme(target, ['https:', 'http:']);
  requireNoHost(target, request.headers);

  const address = await readAddress(checks, checked, target, signal);

  requireRunning(signal);

  checked.noteHeard();

  return sendPinnedRequest({
    target,
    host: toBareHost(target.hostname),
    address,
    request,
    body: prepared.body,
    signal,
    maxBytes,
    noteHeard: checked.noteHeard,
    trust: checks.trust,
  });
}

// Runs work that comes before the connection, so whatever it throws says that nothing left.
async function prepare<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof PlaceRefusedError) {
      throw error;
    }

    throw new NeverOpenedError(error);
  }
}

function requireScheme(target: URL, schemes: readonly string[]): void {
  if (!schemes.includes(target.protocol)) {
    const named = schemes.map((scheme) => scheme.slice(0, -1)).join(' or ');

    throw new PlaceRefusedError(target.host, `this goes over ${named}, not ${target.protocol}`);
  }
}

// Another Host would have one site answer for the place that was allowed.
function requireNoHost(target: URL, headers: Headers): void {
  if (headers.has('host')) {
    throw new PlaceRefusedError(target.origin, 'only the network sets the Host header');
  }
}

// The address to connect to.
function readAddress(
  checks: Checks,
  checked: CheckedPass,
  target: URL,
  signal: AbortSignal,
): Promise<string> {
  const isSecure = target.protocol === 'https:' || target.protocol === 'wss:';
  const origin = `${isSecure ? 'https' : 'http'}://${target.host}`;
  const isLocal = checks.localOrigins.has(origin);

  return prepare(async () => {
    const address = await readCheckedAddress(toBareHost(target.hostname), {
      resolveHost: checks.resolveHost,
      findRefusal: checks.makeRule({ within: checked.within, isLocal, isSecure }),
      signal,
      origin,
    });

    return address;
  });
}

// Nothing waits between this check and the connection, so an abort that came first sends nothing.
function requireRunning(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new NeverOpenedError(signal.reason);
  }
}

async function openSocket(
  checks: Checks,
  checked: CheckedPass,
  url: string,
  init: NetworkSocketRequest,
): Promise<NetworkSocket> {
  const target = new URL(url);
  const headers = new Headers(init.headers);

  const callers = init.signal === undefined ? [] : [init.signal];
  const signal = AbortSignal.any([checked.signal, ...callers]);

  requireScheme(target, ['wss:', 'ws:']);
  requireNoHost(target, headers);

  const address = await readAddress(checks, checked, target, signal);

  requireRunning(signal);

  return openPinnedSocket({
    target,
    host: toBareHost(target.hostname),
    address,
    headers,
    signal,
    trust: checks.trust,
  });
}
