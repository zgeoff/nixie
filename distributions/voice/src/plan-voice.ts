import type { Evaluate, Policy } from '@heynixie/core';
import { memoryStore } from '@heynixie/fixtures';
import { knowledge } from '@heynixie/knowledge';
import { plan } from '@heynixie/runtime';
import { fakeSpeech } from '@heynixie/voice/fake';
import { phone } from './phone.ts';

export interface VoiceDependencies {
  policy: Policy;
  evaluate: Evaluate;
}

// what a caller on the phone may reach; remove a line to take it away from every call
const callGrant = Object.freeze(['notebook.search', 'voice.hangUp']);

// Notebook and voice in one assistant. Returns the store and the speech line beside the plan, so
// a caller can seed notes and ring once it starts.
export function planVoice(dependencies: VoiceDependencies) {
  const store = memoryStore();
  const calls = phone(fakeSpeech(), callGrant);
  const features = [knowledge(store), calls] as const;

  return {
    store,
    speech: calls.exports.speech,
    plan: plan({ store, policy: dependencies.policy, evaluate: dependencies.evaluate, features }),
  };
}
