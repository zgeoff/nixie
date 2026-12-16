import type { Evaluate, Policy } from '@heynixie/core';
import { memoryStore } from '@heynixie/fixtures';
import { knowledge } from '@heynixie/knowledge';
import { bundle, plan } from '@heynixie/runtime';
import { fakeSpeech } from '@heynixie/voice/fake';
import { phone } from './phone.ts';

export interface VoiceDependencies {
  policy: Policy;
  evaluate: Evaluate;
}

// what a caller on the phone may reach; remove a line to take it away from every call
const callGrant = Object.freeze(['notebook.search', 'voice.hangUp']);

// Returns the store and the speech line beside the plan, so a caller can seed notes and ring once
// it starts.
export function planVoice(dependencies: VoiceDependencies) {
  const store = memoryStore();
  const calls = phone(fakeSpeech(), callGrant);

  // a parent passes on only what it names, so the speech line is re-exported on purpose
  const assistant = bundle({
    features: [knowledge(store), calls],
    exports: { speech: calls.exports.speech },
  });

  return {
    store,
    speech: assistant.exports.speech,
    plan: plan({
      store,
      policy: dependencies.policy,
      evaluate: dependencies.evaluate,
      features: [assistant],
    }),
  };
}
