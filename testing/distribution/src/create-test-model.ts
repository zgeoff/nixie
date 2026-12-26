import type { ChosenModel, Harness, ModelWait } from '@heynixie/agent';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import type { ScriptedReply } from '@heynixie/agent/test-utils';

// The model of a test distribution, which outlives each host. No model is chosen until the test
// queues a reply, so a thread keeps its messages and waits.
export function createTestModel() {
  const scripted = buildScriptedProvider();
  const state = { isChosen: false, queued: 0, isReported: false };
  const harness: Harness<unknown> = () => scripted.provider;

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

      state.queued += replies.length;
      state.isChosen = true;
    },

    // Throws the first time it is called after a request found no reply left.
    checkReplies: () => {
      // Each request takes one reply, so more requests than replies taken means one found none.
      const taken = state.queued - scripted.countLeft();

      if (scripted.requests.length > taken && !state.isReported) {
        state.isReported = true;
        throw new Error('a model request found no reply left; queue one with model.reply');
      }
    },
  };
}
