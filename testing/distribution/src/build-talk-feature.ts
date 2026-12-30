import { agent } from '@heynixie/agent';
import { defineFeature } from '@heynixie/kernel';
import type { WriteTx } from '@heynixie/kernel';

interface TalkScope {
  readonly name: 'talk';
  readonly tables: object;
  readonly subjects: 'talk.model';
}

// The subject that a turn waiting for a model looks again on.
export const TALK_MODEL_SUBJECT = 'talk.model';

// The feature that runs the test's one thread on the agent, as a distribution runs the thread where
// you talk to the assistant.
export function buildTalkFeature() {
  const work = agent.modelThreads.use<TalkScope>({
    slots: 1,
    readPrompt: () => Promise.resolve({ system: 'You are the assistant of a test.' }),
  });

  const kit = defineFeature<object>()({
    name: 'talk',
    subjects: { model: { shortIDPrefix: 'tkm', forget: 'plain' } },
    migrations: [],
    uses: { work },
  });

  // An event needs a projection that lists its kind, though nothing here reads one.
  const chosen = kit.projection({
    name: 'model-chosen',
    version: 1,
    kinds: ['talk.model-chosen'],
    reset: () => Promise.resolve(),
    apply: () => Promise.resolve(),
    forget: () => Promise.resolve(),
  });

  return {
    feature: kit.feature({ operations: {}, projections: [chosen] }),
    work: kit.uses.work,

    // Records that a model is there, which wakes each turn that waits for one.
    writeModelChosen: async (tx: WriteTx<TalkScope>): Promise<void> => {
      await tx.append({ kind: 'talk.model-chosen', subject: tx.newSubject(TALK_MODEL_SUBJECT) });
    },
  };
}
