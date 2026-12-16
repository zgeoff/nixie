import { buildLoopFeature } from './build-loop-feature.ts';
import { runTranscriptClearing } from './clear/run-transcript-clearing.ts';
import { DEFAULT_LOOP_SETTINGS } from './constants.ts';
import type { ModelLoop } from './types.ts';

// The loop with no model: its transcript and operations stay readable, and no turn runs, so an
// install, an import or a host without a model needs no provider. It still clears transcripts
// after a forget, which needs no model.
export function inactiveModelLoop(): ModelLoop {
  return buildLoopFeature(new Map(), [
    {
      name: 'clear-transcripts',
      everyMs: DEFAULT_LOOP_SETTINGS.everyMs,
      run: runTranscriptClearing,
    },
  ]);
}
