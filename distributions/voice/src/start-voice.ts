import type { Evaluate, Policy } from '@heynixie/core';
import { memoryStore } from '@heynixie/fixtures';
import { plan, start } from '@heynixie/runtime';
import { fakeSpeech } from '@heynixie/voice/fake';
import { knowledge } from './knowledge.ts';
import { phone } from './phone.ts';

interface VoiceDependencies {
  policy: Policy;
  evaluate: Evaluate;
}

// what a caller on the phone may reach; remove a line to take it away from every call
const callGrant = Object.freeze(['notebook.search', 'voice.hangUp']);

// Notebook and voice in one assistant. Making the plan opens nothing; start opens the store and
// the speech line, then answers calls.
export function planVoice(dependencies: VoiceDependencies) {
  const store = memoryStore();
  const calls = phone(fakeSpeech(), callGrant);

  return {
    store,
    speech: calls.exports.speech,
    plan: plan({ store, ...dependencies, features: [knowledge(store), calls] }),
  };
}

export function startVoice(dependencies: VoiceDependencies) {
  const planned = planVoice(dependencies);

  return { ...start(planned.plan), store: planned.store, speech: planned.speech };
}
