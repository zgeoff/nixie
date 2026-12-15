import type { Evaluate, Policy } from '@heynixie/core';
import { assemble, host } from '@heynixie/core';
import { openMemoryStore } from '@heynixie/fixtures';
import { notebook } from '@heynixie/notebook';
import { voice } from '@heynixie/voice';
import { openFakeSpeech } from '@heynixie/voice/fake';
import { attachCalls } from './attach-calls.ts';

interface VoiceDependencies {
  policy: Policy;
  evaluate: Evaluate;
}

// what a caller on the phone may reach; remove a line to take it away from every call
const callOperations: readonly string[] = Object.freeze(['notebook.search', 'voice.hangUp']);

// Notebook and voice in one assistant. Voice declares hang-up before assembly; calls attach after.
export function startVoice(dependencies: VoiceDependencies) {
  return host(async (life) => {
    const store = await life.take(() => openMemoryStore());
    const speech = await life.take((signal) => openFakeSpeech(signal));

    const calls = voice(speech);
    const notes = notebook(store.space('notes'));

    const app = assemble({
      policy: dependencies.policy,
      features: [notes, calls],
      evaluate: dependencies.evaluate,
      admit: life.run,
    });

    await attachCalls(life, calls, app, callOperations);

    return { app, speech, store };
  });
}
