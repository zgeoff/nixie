import { streamModelAnswer } from '../guest/stream-model-answer.ts';
import type {
  ModelProvider,
  ProviderEvent,
  ProviderProfile,
  ProviderRequest,
  SendRequest,
} from '../types.ts';
import { makeBrokerSend } from './make-broker-send.ts';
import { parseProviderEvent } from './parse-provider-event.ts';

export interface ModelProviderPlan {
  readonly profile: ProviderProfile;
  readonly readSecret: () => Promise<string>;
  readonly send?: SendRequest;
}

// The production provider in one process. The guest half reads the provider's stream with only the
// stand-in, each event crosses to the host as plain JSON that the host checks, and the broker adds
// the secret on the way out. A sandbox guest can replace the in-process guest call.
export function modelProvider(plan: ModelProviderPlan): ModelProvider {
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
  request: ProviderRequest,
  send: SendRequest,
  signal: AbortSignal,
): AsyncGenerator<ProviderEvent> {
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
