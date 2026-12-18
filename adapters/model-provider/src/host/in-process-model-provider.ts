import type { SendOut } from '@heynixie/agent';
import { streamModelAnswer } from '../guest/stream-model-answer.ts';
import type {
  ModelEvent,
  ModelProvider,
  ModelRequest,
  ProviderProfile,
  SendRequest,
} from '../types.ts';
import { makeBrokerSend } from './make-broker-send.ts';
import { parseProviderEvent } from './parse-provider-event.ts';

export interface ModelProviderPlan {
  readonly profile: ProviderProfile;
  readonly readSecret: () => Promise<string>;
  readonly send?: SendRequest;
}

// For the offline test stage only: it runs the guest half in this process, so it doesn't meet the
// decision to parse provider streams in a sandbox. Never wire it as a distribution's provider.
export function inProcessHarness(profile: ProviderProfile, send: SendOut): ModelProvider {
  return { stream: (request, signal) => streamFrames(profile, request, send, signal) };
}

// The same, with the broker that reads a key file.
export function inProcessModelProvider(plan: ModelProviderPlan): ModelProvider {
  const send = makeBrokerSend({
    profile: plan.profile,
    readSecret: plan.readSecret,
    send: plan.send ?? ((url, init) => fetch(url, init)),
  });

  return {
    stream: (request, signal) => streamFrames(plan.profile, request, send, signal),
  };
}

async function* streamFrames(
  profile: ProviderProfile,
  request: ModelRequest,
  send: SendRequest,
  signal: AbortSignal,
): AsyncGenerator<ModelEvent> {
  try {
    for await (const event of streamModelAnswer(profile, request, send, signal)) {
      const frameText = JSON.stringify(event);
      const frame = parseProviderEvent(JSON.parse(frameText));

      if (frame === null) {
        yield {
          kind: 'failed',
          error: 'unknown',
          detail: 'the provider guest sent a frame the host refused',
        };

        return;
      }

      yield frame;
    }
  } catch (error) {
    yield {
      kind: 'failed',
      error: 'unknown',
      detail: `the provider guest failed: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}
