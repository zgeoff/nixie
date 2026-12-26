import type { ChosenModel, Harness, ModelEvent, ModelWait } from '@heynixie/agent';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import type { ScriptedReply } from '@heynixie/agent/test-utils';

// The model of a test distribution, which outlives each host. No model is chosen until the test
// queues a reply, so a thread keeps its messages and waits.
export function createTestModel() {
  const scripted = buildScriptedProvider();
  const state = { isChosen: false, hasRunDry: false, isReported: false };

  const harness: Harness<unknown> = () => ({
    stream: (request, signal) =>
      streamNoted(scripted.provider.stream(request, signal), () => {
        state.hasRunDry = true;
      }),
  });

  const chosen: ChosenModel<unknown> = {
    kind: 'ready',
    provider: 'scripted',
    choice: { provider: 'scripted', model: 'scripted', effort: 'high' },
    profile: null,
    model: 'scripted',
    contextWindow: 200_000,
    isPriced: true,
    reaches: [],
    send: () => Promise.resolve(new Response('{}')),
  };

  const readModel = (): Promise<ChosenModel<unknown> | ModelWait> => {
    const wait: ModelWait = { kind: 'model', provider: null, text: 'No model is chosen yet.' };
    const read = state.isChosen ? chosen : wait;

    return Promise.resolve(read);
  };

  // The model for a feature's question, whichever role it names.
  const readAskedModel = (): Promise<ChosenModel<unknown> | null> => {
    const read = state.isChosen ? chosen : null;

    return Promise.resolve(read);
  };

  return {
    harness,
    readModel,
    readAskedModel,
    queueReplies: (replies: readonly ScriptedReply[]) => {
      scripted.push(...replies);

      state.isChosen = true;
    },

    // Throws the first time it is called after a request found no reply left.
    checkReplies: () => {
      if (state.hasRunDry && !state.isReported) {
        state.isReported = true;
        throw new Error('a model request found no reply left; queue one with model.reply');
      }
    },
  };
}

const RAN_DRY = 'the script has no reply left';

// Passes the answer on, and says when it was that no reply was left.
async function* streamNoted(events: AsyncIterable<ModelEvent>, noteRunDry: () => void) {
  for await (const event of events) {
    if (event.kind === 'failed' && event.detail === RAN_DRY) {
      noteRunDry();
    }

    yield event;
  }
}
