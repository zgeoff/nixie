import type { Clock } from '@heynixie/clock';
import { systemClock } from '@heynixie/clock';
import type { ExecStream, Sandbox, SandboxAdapter, SandboxLimits } from '@heynixie/sandbox';
import { buildSandboxSpec } from '@heynixie/sandbox';
import type {
  BodyReply,
  FetchLimits,
  FetchMode,
  FetchReply,
  PackageReply,
  PageReply,
} from '@heynixie/wire/fetch';
import { decodeFetchGuestFrame, encodeFetchMessage } from '@heynixie/wire/fetch';
import { getLinkTargetLimit } from '@heynixie/wire/text';
import { ignoreRejection } from '@zgeoff/std';
import type { HopScan } from '../page/gate-page-hops';
import { gatePageHops } from '../page/gate-page-hops';
import type { TimeLimit } from '../utils/wait-or-time-out';
import { waitOrTimeOut } from '../utils/wait-or-time-out';

export interface FetchSandboxOptions {
  readonly adapter: SandboxAdapter;
  readonly image: string;

  readonly argv: readonly string[];
  readonly limits: FetchLimits;

  readonly deniedRanges: readonly string[];
  readonly sandboxLimits: SandboxLimits;

  // a second fetch sandbox in one process takes an owner of its own, because each one's sweep
  // removes every sandbox of its owner, which would end the other's fetch
  readonly owner?: string;

  readonly replyGraceMs?: number;

  readonly sandboxCallTimeoutMs?: number;

  readonly clock?: Clock;
}

interface FetchPageOptions {
  readonly scanHop?: HopScan;
}

export interface FetchSandbox {
  readonly readPage: (url: string, options?: FetchPageOptions) => Promise<PageReply>;

  // Reads the text and the links of an HTML document the caller holds, in a fetch sandbox, and
  // makes no request. The reply is a page, or a failure.
  readonly readHTML: (html: string) => Promise<PageReply>;

  // Reads the response as text with no reading of its HTML, or an npm tarball unpacked into its
  // files after its integrity matches. A reply is a body, a package, or a failure or refusal.
  readonly readBody: (url: string, options?: FetchPageOptions) => Promise<BodyReply>;
  readonly readPackage: (
    url: string,
    request: Extract<FetchMode, { readonly kind: 'package' }>,
    options?: FetchPageOptions,
  ) => Promise<PackageReply>;

  readonly stop: () => Promise<void>;
}

interface FetchSandboxState {
  queue: Promise<void>;
  isStopped: boolean;

  // true until a sweep removes the fetch sandboxes a past process or a failed destroy left
  needsSweep: boolean;
}

// the address that the links of a document with none resolve against
const htmlBaseURL = 'about:blank';

interface FetchTarget {
  readonly url: string;
  readonly scanHop: HopScan | undefined;

  // the HTML of a document read in place of a page
  readonly html?: string;

  readonly mode?: FetchMode;
}

export function startFetchSandbox(options: FetchSandboxOptions): FetchSandbox {
  const state: FetchSandboxState = { queue: Promise.resolve(), isStopped: false, needsSweep: true };

  const enqueue = async (target: FetchTarget): Promise<FetchReply> => {
    const previous = state.queue;
    const ended = Promise.withResolvers<void>();

    state.queue = ended.promise;

    await previous;

    if (state.isStopped) {
      ended.resolve();

      return {
        kind: 'failed',
        reason: 'the fetch sandbox is stopped',
        isGated: target.scanHop !== undefined,
      };
    }

    return runFetch(options, state, target, ended.resolve);
  };

  return {
    readPage: (url, readOptions) =>
      readReply(enqueue({ url, scanHop: readOptions?.scanHop }), isPageReply),
    readHTML: (html) =>
      readReply(enqueue({ url: htmlBaseURL, scanHop: undefined, html }), isPageReply),
    readBody: (url, readOptions) =>
      readReply(
        enqueue({ url, scanHop: readOptions?.scanHop, mode: { kind: 'body' } }),
        isBodyReply,
      ),
    readPackage: (url, request, readOptions) =>
      readReply(enqueue({ url, scanHop: readOptions?.scanHop, mode: request }), isPackageReply),
    stop: async () => {
      state.isStopped = true;

      await state.queue;
    },
  };
}

// returns the reply as soon as the fetcher sends it, and destroys the sandbox after, off the reply's
// path
async function runFetch(
  options: FetchSandboxOptions,
  state: FetchSandboxState,
  target: FetchTarget,
  onEnded: () => void,
): Promise<FetchReply> {
  const creating = createWithinLimit(options, state);

  const reply = await tryRunFetcher(creating, options, target);

  ignoreRejection(
    removeSandbox(options, state, creating, onEnded),
    'a failed destroy marks the sandbox for the next sweep',
  );

  return reply;
}

// A create that passes its time limit stops before its next adapter call, and a sandbox it still
// makes is destroyed as soon as it arrives, so a slow create never leaves one beside a later fetch.
async function createWithinLimit(
  options: FetchSandboxOptions,
  state: FetchSandboxState,
): Promise<Sandbox> {
  const late = new AbortController();

  const created = createFetchSandbox(options, state, late.signal);

  try {
    return await waitOrTimeOut(created, buildSandboxCallLimit(options));
  } catch (error) {
    late.abort();

    ignoreRejection(
      removeLateSandbox(options, state, created),
      'a failed destroy marks the sandbox for the next sweep',
    );

    throw error;
  }
}

// the owner of every fetch sandbox, which a new sandbox's start reads to remove any left behind
export const fetchSandboxOwner = 'web_fetch';

// destroys every fetch sandbox a past process, a failed create or a failed destroy left, when a sweep
// is due, then creates a new one
async function createFetchSandbox(
  options: FetchSandboxOptions,
  state: FetchSandboxState,
  late: AbortSignal,
): Promise<Sandbox> {
  if (state.needsSweep) {
    const leftovers = await options.adapter.list(options.owner ?? fetchSandboxOwner);

    late.throwIfAborted();

    await Promise.all(leftovers.map((sandbox) => sandbox.destroy()));

    late.throwIfAborted();

    state.needsSweep = false;
  }

  try {
    return await options.adapter.create(
      buildSandboxSpec({
        kind: 'fetch',
        image: options.image,
        owner: options.owner ?? fetchSandboxOwner,
        limits: options.sandboxLimits,
      }),
    );
  } catch (error) {
    // an adapter that fails a create after its runtime made the sandbox can fail to remove it too
    state.needsSweep = true;
    throw error;
  }
}

const defaultSandboxCallTimeoutMs = 120_000;

function buildSandboxCallLimit(options: FetchSandboxOptions): TimeLimit {
  const clock = options.clock ?? systemClock;

  return {
    clock,
    deadline: clock.now() + (options.sandboxCallTimeoutMs ?? defaultSandboxCallTimeoutMs),
    message: 'the sandbox call passed its time limit',
  };
}

// destroys the sandbox a create made after its time limit, once it arrives
async function removeLateSandbox(
  options: FetchSandboxOptions,
  state: FetchSandboxState,
  created: Promise<Sandbox>,
): Promise<void> {
  try {
    const sandbox = await created;

    await destroyOrSweepLater(options, state, sandbox);
  } catch {
    // a create that failed or stopped at its time limit made nothing to destroy
  }
}

// a destroy that fails or never ends leaves the sandbox to a sweep before the next create
async function destroyOrSweepLater(
  options: FetchSandboxOptions,
  state: FetchSandboxState,
  sandbox: Sandbox,
): Promise<void> {
  try {
    await waitOrTimeOut(sandbox.destroy(), buildSandboxCallLimit(options));
  } catch {
    state.needsSweep = true;
  }
}

// the reply, or a failure when the sandbox or the fetcher went wrong
async function tryRunFetcher(
  creating: Promise<Sandbox>,
  options: FetchSandboxOptions,
  target: FetchTarget,
): Promise<FetchReply> {
  try {
    const sandbox = await creating;

    return await runFetcher(sandbox, options, target);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    return {
      kind: 'failed',
      reason: `the fetch sandbox failed: ${message}`,
      isGated: target.scanHop !== undefined,
    };
  }
}

const defaultReplyGraceMs = 5000;

async function runFetcher(
  sandbox: Sandbox,
  options: FetchSandboxOptions,
  target: FetchTarget,
): Promise<FetchReply> {
  const clock = options.clock ?? systemClock;

  const limit = {
    clock,
    deadline:
      clock.now() + options.limits.timeoutMs + (options.replyGraceMs ?? defaultReplyGraceMs),
    message: 'the fetcher passed its time limit',
  };

  const stream = await waitOrTimeOut(
    sandbox.spawn({
      argv: options.argv,
      maxMessageBytes: getReplyLimit(options.limits, target.mode),
    }),
    limit,
  );

  const request = {
    url: target.url,
    limits: options.limits,
    deniedRanges: options.deniedRanges,
    hops: target.scanHop === undefined ? ('none' as const) : ('ask' as const),
    ...(target.html === undefined ? {} : { html: target.html }),
    ...(target.mode === undefined ? {} : { mode: target.mode }),
  };

  try {
    await waitOrTimeOut(stream.send(encodeFetchMessage(request)), limit);

    if (target.scanHop === undefined) {
      return await readUngatedReply(stream, limit);
    }

    return await gatePageHops(stream, {
      sentURL: target.url,
      redirects: options.limits.redirects,
      scanHop: target.scanHop,
      limit,
    });
  } catch (error) {
    await stream.stop();

    throw error;
  }
}

// the paths and JSON of a package reply, beside the base64 of its files
const packageReplyExtraBytes = 2 * 1024 * 1024;

// the rest of a reply fits in 64 KiB
const replyOverheadBytes = 65_536;

// JSON escapes a byte of text as at most 6 bytes and a byte of a serialized URL as at most 2, and
// each target's quotes and comma take 3 bytes beside a mark of at least 7 bytes in the text. A reply
// holds text or an image, never both, and base64 writes 3 bytes of an image as 4.
function getReplyLimit(limits: FetchLimits, mode: FetchMode | undefined): number {
  if (mode?.kind === 'package') {
    return Math.ceil(mode.unpackedBytes / 3) * 4 + packageReplyExtraBytes;
  }

  const textReplyBytes =
    limits.textBytes * 6 + getLinkTargetLimit(limits.textBytes) * 2 + limits.textBytes;

  const imageReplyBytes = Math.ceil(limits.imageBytes / 3) * 4;

  return Math.max(textReplyBytes, imageReplyBytes) + replyOverheadBytes;
}

async function readUngatedReply(stream: ExecStream, limit: TimeLimit): Promise<FetchReply> {
  const reply = await waitOrTimeOut(readFirstMessage(stream.messages), limit);

  const frame = reply === null ? null : decodeFetchGuestFrame(reply);

  if (frame?.kind === 'hop') {
    throw new Error('the fetcher asked before a hop of a fetch that is not gated');
  }

  const exit = await waitOrTimeOut(stream.exit, limit);

  if (exit.code !== 0) {
    throw new Error(`the fetcher exited with ${exit.code ?? exit.signal ?? 'no code'}`);
  }

  if (frame === null) {
    throw new Error('the fetcher closed its output with no reply');
  }

  return frame;
}

async function readFirstMessage(messages: AsyncIterable<Uint8Array>): Promise<Uint8Array | null> {
  const first = await messages[Symbol.asyncIterator]().next();

  return first.done === true ? null : first.value;
}

async function removeSandbox(
  options: FetchSandboxOptions,
  state: FetchSandboxState,
  creating: Promise<Sandbox>,
  onRemoved: () => void,
): Promise<void> {
  try {
    const created = await creating;

    await destroyOrSweepLater(options, state, created);
  } catch {
    // a create that failed made nothing to destroy, and one that passed its limit removes its own
  } finally {
    onRemoved();
  }
}

// A reply of a kind the call did not ask for is a fault of the fetcher.
async function readReply<Reply extends FetchReply>(
  replying: Promise<FetchReply>,
  isExpected: (reply: FetchReply) => reply is Reply,
): Promise<Reply | Extract<FetchReply, { readonly kind: 'failed' }>> {
  const reply = await replying;

  return isExpected(reply)
    ? reply
    : { kind: 'failed', reason: 'the fetcher answered with another kind of reply', isGated: false };
}

function isPageReply(reply: FetchReply): reply is PageReply {
  return reply.kind !== 'body' && reply.kind !== 'package';
}

function isBodyReply(reply: FetchReply): reply is BodyReply {
  return reply.kind === 'body' || reply.kind === 'refused' || reply.kind === 'failed';
}

function isPackageReply(reply: FetchReply): reply is PackageReply {
  return reply.kind === 'package' || reply.kind === 'refused' || reply.kind === 'failed';
}
