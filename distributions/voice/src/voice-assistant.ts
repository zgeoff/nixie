import { bundle } from '@heynixie/core';
import { createMemoryStore } from '@heynixie/fixtures';
import { notebook } from '@heynixie/notebook';
import { createFakeSpeech } from '@heynixie/voice/fake';
import { phoneCalls } from './phone-calls.ts';

// what a caller on the phone may reach; remove a line to take it away from every call
const callOperations: readonly string[] = Object.freeze(['notebook.search', 'voice.hangUp']);

// Notebook and voice in one assistant. The store and speech are exported so a trial can seed notes
// and ring the line.
export function voiceAssistant() {
  const store = createMemoryStore();
  const speech = createFakeSpeech();

  return bundle({
    features: [notebook(store.space('notes')), phoneCalls(speech, callOperations)],
    resources: [store],
    exports: { store, speech },
  });
}
