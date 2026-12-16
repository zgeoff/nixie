import { parseGuestFrame } from '../protocol/parse-guest-frame.ts';
import type { GuestFrame, HostFrame } from '../protocol/types.ts';
import type { ModelProvider, ProviderEvent, ProviderProfile, ProviderRequest } from '../types.ts';

// One running model guest, as a sandbox's spawn gives it: whole messages each way, framed by the
// sandbox. stop is safe to call twice.
export interface GuestChannel {
  readonly send: (message: Uint8Array) => Promise<void>;
  readonly messages: AsyncIterable<Uint8Array>;
  readonly stop: () => Promise<unknown>;
}

export interface SandboxProviderPlan {
  readonly profile: ProviderProfile;

  // starts a fresh model guest in a sandbox whose broker holds the profile's credential
  readonly startGuest: () => Promise<GuestChannel>;
}

// The production provider: each request runs in a fresh guest, which reads the provider's stream
// with only the stand-in. The host checks every frame, and stops the guest once the request ends.
export function sandboxModelProvider(plan: SandboxProviderPlan): ModelProvider {
  return {
    stream: (request, signal) => streamFromGuest(plan, request, signal),
  };
}

const REQUEST_NUMBER = 0;

const DECODER = new TextDecoder();

async function* streamFromGuest(
  plan: SandboxProviderPlan,
  request: ProviderRequest,
  signal: AbortSignal,
): AsyncGenerator<ProviderEvent> {
  const started = await startGuest(plan);

  if (started.kind === 'failed') {
    yield buildFailure(`no provider guest started: ${started.detail}`);

    return;
  }

  const channel = started.channel;

  const sendAbort = (): void => {
    void sendQuietly(channel, encodeHostFrame({ type: 'abort', request: REQUEST_NUMBER }));
  };

  signal.addEventListener('abort', sendAbort, { once: true });

  try {
    await channel.send(
      encodeHostFrame({
        type: 'request',
        request: REQUEST_NUMBER,
        profile: plan.profile,
        body: request,
      }),
    );

    for await (const message of channel.messages) {
      const frame = parseGuestFrame(parseJSON(DECODER.decode(message)));

      if (frame === null || frame.request !== REQUEST_NUMBER) {
        yield buildFailure('the provider guest sent a frame the host refused');

        return;
      }

      const event = toProviderEvent(frame);

      yield event;

      if (event.kind === 'answer' || event.kind === 'failed') {
        return;
      }
    }

    yield buildFailure('the provider guest closed its channel before it answered');
  } catch (error) {
    yield buildFailure(`the provider guest's channel failed: ${readMessage(error)}`);
  } finally {
    signal.removeEventListener('abort', sendAbort);

    await channel.stop();
  }
}

type GuestStart =
  | { readonly kind: 'started'; readonly channel: GuestChannel }
  | { readonly kind: 'failed'; readonly detail: string };

async function startGuest(plan: SandboxProviderPlan): Promise<GuestStart> {
  try {
    return { kind: 'started', channel: await plan.startGuest() };
  } catch (error) {
    return { kind: 'failed', detail: readMessage(error) };
  }
}

function readMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function buildFailure(detail: string): ProviderEvent {
  return { kind: 'failed', error: 'unknown', detail };
}

// A failed abort needs no answer: the request ends when the guest stops.
async function sendQuietly(channel: GuestChannel, message: Uint8Array): Promise<void> {
  try {
    await channel.send(message);
  } catch {
    // the channel is closing
  }
}

const ENCODER = new TextEncoder();

function encodeHostFrame(frame: HostFrame): Uint8Array {
  return ENCODER.encode(JSON.stringify(frame));
}

function parseJSON(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text);

    return parsed;
  } catch {
    return null;
  }
}

function toProviderEvent(frame: GuestFrame): ProviderEvent {
  const { request: _request, ...event } = frame;

  return event;
}
