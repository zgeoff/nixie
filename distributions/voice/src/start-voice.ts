import { start } from '@heynixie/runtime';
import type { VoiceDependencies } from './plan-voice.ts';
import { planVoice } from './plan-voice.ts';

export function startVoice(dependencies: VoiceDependencies) {
  const planned = planVoice(dependencies);

  return { ...start(planned.plan), store: planned.store, speech: planned.speech };
}
