import type { ChosenModel, Harness, ModelWait } from '@heynixie/agent';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import invariant from 'tiny-invariant';

// The model of a test distribution, which outlives each host. No model is chosen until the test
// queues a reply, so a thread keeps its messages and waits.
export function createTestModel() {
  let scripted: ReturnType<typeof buildScriptedProvider> | null = buildScriptedProvider();

  const readScript = () => {
    invariant(scripted, 'the test model has closed');

    return scripted;
  };

  const state = { isChosen: false, queued: 0, isReported: false };
  const harness: Harness<unknown> = () => readScript().provider;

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

  // Throws the first time it is called after a request found no reply left.
  const checkReplies = () => {
    // A restart can finish settling after cleanup made the final check.
    if (scripted === null) {
      return;
    }

    // Each request takes one reply, so more requests than replies taken means one found none.
    const taken = state.queued - scripted.countLeft();

    if (scripted.requests.length > taken && !state.isReported) {
      state.isReported = true;
      throw new Error('a model request found no reply left; queue one with model.reply');
    }
  };

  return {
    harness,
    readModel,
    readAskedModel,
    queueReplies: (replies: readonly ScriptedReply[]) => {
      readScript().push(...replies);

      state.queued += replies.length;
      state.isChosen = true;
    },

    checkReplies,
    close: () => {
      try {
        checkReplies();
      } finally {
        // Bun keeps the cleanup callback. Release requests and any unused replies it could reach.
        scripted = null;
      }
    },
  };
}
