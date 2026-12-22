import type { Clock } from '@heynixie/clock';
import type { Logger } from '@heynixie/logger';
import type { ExecStream } from '@heynixie/sandbox';
import type {
  CardFramesPicked,
  ComputerHopFrame,
  ComputerReply,
  VNCFrame,
} from '@heynixie/wire/computer';
import {
  decodeComputerGuestFrame,
  decodeVNCFrame,
  encodeComputerMessage,
  encodeVNCFrame,
  vncChunkLimitBytes,
} from '@heynixie/wire/computer';
import { ignoreRejection } from '@zgeoff/std';
import { match } from 'ts-pattern';
import type { TimeLimit } from '../utils/wait-or-time-out';
import { waitOrTimeOut } from '../utils/wait-or-time-out';
import { buildStderrTail } from './build-stderr-tail';
import type { ComputerCall, ComputerScan, ScanVerdict } from './types';

// the scans of a request that no call made, which carry no typed URL to exempt
export interface OutOfCallScans {
  readonly scan: ComputerScan;
  readonly scanText: ComputerScan;
  readonly scanCookies: ComputerScan;
}

interface BrokenResult {
  readonly kind: 'broken';
  readonly message: string;

  // the end of the guest's stderr, when the guest ended with no reply
  readonly stderrTail?: string;
}

type ExchangeResult =
  | { readonly kind: 'reply'; readonly reply: ComputerReply; readonly refusal: string | null }
  | BrokenResult;

// what a VNC stream's owner hears from the guest
interface VNCStreamListener {
  readonly onData: (bytes: Uint8Array) => void;

  // the guest closed the stream, or the guest ended
  readonly onClose: () => void;
}

export interface VNCStream {
  readonly send: (bytes: Uint8Array) => Promise<void>;

  // drops the bytes the guest holds for the stream and has not written to the VNC server
  readonly flush: () => Promise<void>;

  // closes the stream and tells the guest, and the listener hears nothing more
  readonly close: () => void;
}

export interface GuestSession {
  // Opens a VNC stream to the guest. The guest answers with data, or with a close when its VNC
  // server refuses. A stream runs beside the guest's calls and never takes the turn.
  readonly openStream: (listener: VNCStreamListener) => VNCStream;

  // Sends one request and waits for its reply. A guest that exits, sends nonsense or passes the
  // call's time limit leaves the exchange broken, and the caller stops the guest.
  readonly exchange: (call: ComputerCall) => Promise<ExchangeResult>;
  readonly stream: ExecStream;
}

export interface GuestSessionOptions {
  readonly stream: ExecStream;
  readonly scans: OutOfCallScans;
  readonly clock: Clock;
  readonly logger: Logger;

  // runs once the guest's output ends or fails, for a guest that stops on its own
  readonly onClosed?: () => void;
}

interface ActiveCall {
  readonly call: ComputerCall;
  readonly reply: PromiseWithResolvers<ExchangeResult>;
  refusal: string | null;
}

interface ActiveRef {
  current: ActiveCall | null;

  // how the guest ended, with the end of its stderr, once its output has ended or failed, for a
  // call that comes after
  ended: Promise<BrokenResult> | null;
}

// Reads the guest's frames for as long as the guest lives. A hop frame is a request about to leave.
// The running call's scans answer a hop during a call. Any other hop is scanned with no typed URL
// to exempt it, and a refusal writes no record: the request fails in the page.
export function makeGuestSession(options: GuestSessionOptions): GuestSession {
  const active: ActiveRef = { current: null, ended: null };

  const streams = new Map<string, VNCStreamListener>();

  ignoreRejection(
    pumpFrames(options, active, streams),
    'a failed read ends the guest and gives the running call its reason',
  );

  return {
    stream: options.stream,
    openStream: (listener) => openStream(options, streams, listener),
    exchange: (call) => exchange(options, active, call),
  };
}

const closedMessage = 'the guest closed its output with no reply';

async function pumpFrames(
  options: GuestSessionOptions,
  active: ActiveRef,
  streams: Map<string, VNCStreamListener>,
): Promise<void> {
  try {
    for await (const bytes of options.stream.messages) {
      const decoded = readGuestFrame(bytes);

      if (decoded.kind === 'vnc') {
        routeStreamFrame(streams, decoded.frame);
        continue;
      }

      const frame = decoded.frame;

      if (frame.kind === 'card_frames_picked') {
        await answerFramesPicked(options, active.current, frame);
      } else if (
        frame.kind === 'hop' ||
        frame.kind === 'hop-content' ||
        frame.kind === 'hop-browser-url' ||
        frame.kind === 'hop-browser-content' ||
        frame.kind === 'hop-cookies'
      ) {
        await answerHop(options, active.current, frame);
      } else {
        const running = active.current;

        running?.reply.resolve({ kind: 'reply', reply: frame, refusal: running.refusal });
      }
    }

    closeStreams(streams);

    await endGuest(options, active, closedMessage);
  } catch (error) {
    closeStreams(streams);

    const message = error instanceof Error ? error.message : String(error);

    if (error instanceof UnreadableFrameError) {
      active.current?.reply.resolve({ kind: 'broken', message });
      options.onClosed?.();

      return;
    }

    await endGuest(options, active, message);
  }
}

type GuestFrame =
  | { readonly kind: 'vnc'; readonly frame: VNCFrame }
  | { readonly kind: 'computer'; readonly frame: ReturnType<typeof decodeComputerGuestFrame> };

// a guest that still lives but sent a frame that cannot be read
class UnreadableFrameError extends Error {
  constructor(message: string) {
    super(message);

    this.name = 'UnreadableFrameError';
  }
}

// A frame that cannot be read fails with a fixed message, because the parser's own message can name
// a key or a value of the page's text, and the message reaches the log.
function readGuestFrame(bytes: Uint8Array): GuestFrame {
  const vncFrame = decodeVNCFrame(bytes);

  if (vncFrame !== null) {
    return { kind: 'vnc', frame: vncFrame };
  }

  try {
    return { kind: 'computer', frame: decodeComputerGuestFrame(bytes) };
  } catch {
    throw new UnreadableFrameError('the guest sent a frame that could not be read');
  }
}

// A frame for a stream that is not open, such as a late one after a close, is dropped.
function routeStreamFrame(streams: Map<string, VNCStreamListener>, frame: VNCFrame): void {
  const listener = streams.get(frame.stream);

  if (listener === undefined) {
    return;
  }

  if (frame.kind === 'vnc-data') {
    listener.onData(frame.data);
  } else if (frame.kind === 'vnc-close') {
    streams.delete(frame.stream);
    listener.onClose();
  }
}

// A card fill's tell of the frames it picked. Only a running call that asks for it may answer, and a
// pick that fails to answer stops the fill.
async function answerFramesPicked(
  options: GuestSessionOptions,
  running: ActiveCall | null,
  frame: CardFramesPicked,
): Promise<void> {
  const verdict = await probePickedFrames(options, running, frame);

  const answer =
    verdict.kind === 'pass'
      ? { kind: 'hop-pass' as const }
      : { kind: 'hop-refuse' as const, reason: verdict.reason };

  await options.stream.send(encodeComputerMessage(answer));
}

async function probePickedFrames(
  options: GuestSessionOptions,
  running: ActiveCall | null,
  frame: CardFramesPicked,
): Promise<ScanVerdict> {
  if (running?.call.probePickedFrames === undefined) {
    return { kind: 'refuse', reason: 'no card fill is running, so no frames were picked' };
  }

  try {
    return await running.call.probePickedFrames(frame.origins);
  } catch (error) {
    options.logger('computer.scan_failed', { reason: String(error) }, 'warn');

    return {
      kind: 'refuse',
      reason: 'the picked frames could not be checked, so nothing was typed',
    };
  }
}

type ScanHop = Exclude<ComputerHopFrame, CardFramesPicked>;

async function answerHop(
  options: GuestSessionOptions,
  running: ActiveCall | null,
  frame: ScanHop,
): Promise<void> {
  const scans = running?.call ?? options.scans;

  const verdict = await scanHop(options, scans, frame);

  // Browser traffic can come from any tab. The guest reports a refused navigation separately.
  if (
    verdict.kind === 'refuse' &&
    running !== null &&
    (frame.kind === 'hop' || frame.kind === 'hop-content')
  ) {
    running.refusal = verdict.reason;
  }

  const answer =
    verdict.kind === 'pass'
      ? { kind: 'hop-pass' as const }
      : { kind: 'hop-refuse' as const, reason: verdict.reason };

  await options.stream.send(encodeComputerMessage(answer));
}

// A scan that fails leaves its request refused, so a broken scan never lets a request through.
async function scanHop(
  options: GuestSessionOptions,
  scans: OutOfCallScans,
  frame: ScanHop,
): Promise<ScanVerdict> {
  try {
    return await match(frame)
      .with({ kind: 'hop' }, (hop) => scans.scan(hop.url))
      .with({ kind: 'hop-content' }, (hop) => scans.scanText(hop.text))
      .with({ kind: 'hop-browser-url' }, (hop) => scans.scan(hop.url, 'browser'))
      .with({ kind: 'hop-browser-content' }, (hop) => scans.scanText(hop.text, 'browser'))
      .with({ kind: 'hop-cookies' }, (hop) => scans.scanCookies(hop.text))
      .exhaustive();
  } catch (error) {
    options.logger('computer.scan_failed', { reason: String(error) }, 'warn');

    return { kind: 'refuse', reason: 'the request could not be scanned, so it was not sent' };
  }
}

function closeStreams(streams: Map<string, VNCStreamListener>): void {
  const closing = [...streams.values()];

  streams.clear();

  for (const listener of closing) {
    listener.onClose();
  }
}

// The guest's output has ended or failed, so the guest has gone. The running call and each later one
// fail with the end of its stderr.
async function endGuest(
  options: GuestSessionOptions,
  active: ActiveRef,
  message: string,
): Promise<void> {
  active.ended = readEndedResult(options, message);

  const ended = await active.ended;

  active.current?.reply.resolve(ended);
  options.onClosed?.();
}

async function readEndedResult(
  options: GuestSessionOptions,
  message: string,
): Promise<BrokenResult> {
  const stderrTail = await readStderrTail(options);

  return { kind: 'broken', message, stderrTail };
}

const exitWaitMs = 2000;

// The guest's output has ended, so its exit follows at once. A guest that never reports one leaves
// the tail empty after a short wait.
async function readStderrTail(options: GuestSessionOptions): Promise<string> {
  try {
    const exit = await waitOrTimeOut(options.stream.exit, {
      clock: options.clock,
      deadline: options.clock.now() + exitWaitMs,
      message: 'the guest did not report its exit',
    });

    return buildStderrTail(exit.stderr.bytes);
  } catch {
    return '';
  }
}

function openStream(
  options: GuestSessionOptions,
  streams: Map<string, VNCStreamListener>,
  listener: VNCStreamListener,
): VNCStream {
  const id = crypto.randomUUID();

  streams.set(id, listener);

  const sendFrame = (frame: Parameters<typeof encodeVNCFrame>[0]): Promise<void> =>
    options.stream.send(encodeVNCFrame(frame));

  ignoreRejection(
    sendOpen(sendFrame({ kind: 'vnc-open', stream: id }), options.logger, () => {
      if (streams.delete(id)) {
        listener.onClose();
      }
    }),
    'a failed open is logged and closes the listener',
  );

  return {
    send: async (bytes) => {
      for (let start = 0; start < bytes.byteLength; start += vncChunkLimitBytes) {
        const data = new Uint8Array(bytes.subarray(start, start + vncChunkLimitBytes));

        await sendFrame({ kind: 'vnc-data', stream: id, data });
      }
    },
    flush: () => sendFrame({ kind: 'vnc-flush', stream: id }),
    close: () => {
      if (streams.delete(id)) {
        ignoreRejection(
          sendQuietly(sendFrame({ kind: 'vnc-close', stream: id }), options.logger),
          'a failed send is logged, and the stream has closed here',
        );
      }
    },
  };
}

// A stream the guest never heard of can carry nothing, so a failed open ends it for its owner.
async function sendOpen(
  sending: Promise<void>,
  logger: Logger,
  onFailure: () => void,
): Promise<void> {
  try {
    await sending;
  } catch (error) {
    logger('computer.vnc_send_failed', { reason: String(error) }, 'warn');
    onFailure();
  }
}

async function sendQuietly(sending: Promise<void>, logger: Logger): Promise<void> {
  try {
    await sending;
  } catch (error) {
    logger('computer.vnc_send_failed', { reason: String(error) }, 'warn');
  }
}

async function exchange(
  options: GuestSessionOptions,
  active: ActiveRef,
  call: ComputerCall,
): Promise<ExchangeResult> {
  const limit: TimeLimit = {
    clock: options.clock,
    deadline: options.clock.now() + call.timeoutMs,
    message: 'the guest passed its time limit',
  };

  const running: ActiveCall = { call, reply: Promise.withResolvers(), refusal: null };

  active.current = running;

  try {
    if (active.ended !== null) {
      return await active.ended;
    }

    const sent = await waitOrTimeOut(sendRequest(options.stream, call), limit);

    if (sent.kind === 'refused') {
      return await (active.ended ?? readEndedResult(options, sent.message));
    }

    return await waitOrTimeOut(running.reply.promise, limit);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    const stderrTail = await readKnownStderrTail(options.stream);

    return stderrTail === null
      ? { kind: 'broken', message }
      : { kind: 'broken', message, stderrTail };
  } finally {
    active.current = null;
  }
}

type SendOutcome =
  | { readonly kind: 'sent' }
  | { readonly kind: 'refused'; readonly message: string };

// A guest whose input refuses a request has gone, though its exit may not have arrived yet.
async function sendRequest(stream: ExecStream, call: ComputerCall): Promise<SendOutcome> {
  try {
    await stream.send(encodeComputerMessage(call.request));

    return { kind: 'sent' };
  } catch (error) {
    return { kind: 'refused', message: error instanceof Error ? error.message : String(error) };
  }
}

// The tail of a guest whose exit is already known, for a call that passed its time limit. A guest
// that still lives has no exit, and gives null at once.
async function readKnownStderrTail(stream: ExecStream): Promise<string | null> {
  try {
    const exit = await Promise.race([stream.exit, Promise.resolve(null)]);

    return exit === null ? null : buildStderrTail(exit.stderr.bytes);
  } catch {
    return null;
  }
}
