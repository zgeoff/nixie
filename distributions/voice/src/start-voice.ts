import type { Evaluate, Policy } from '@heynixie/core';
import { memoryStore } from '@heynixie/fixtures';
import { knowledge } from '@heynixie/knowledge';
import { plan, start } from '@heynixie/runtime';
import { fakeSpeech } from '@heynixie/voice/fake';
import { phone } from './phone.ts';

interface VoiceDependencies {
  policy: Policy;
  evaluate: Evaluate;
}

// Notebook and voice in one assistant. A call reaches only the notebook's reads and hang-up.
// Planning opens nothing; start opens the store and the speech line, then answers calls.
export function planVoice(dependencies: VoiceDependencies) {
  const store = memoryStore();
  const library = knowledge(store);
  const calls = phone(fakeSpeech(), library.exports.reads);

  return {
    store,
    speech: calls.exports.speech,
    plan: plan({ store, ...dependencies, features: [library, calls] }),
  };
}

export function startVoice(dependencies: VoiceDependencies) {
  const planned = planVoice(dependencies);

  return { ...start(planned.plan), store: planned.store, speech: planned.speech };
}
