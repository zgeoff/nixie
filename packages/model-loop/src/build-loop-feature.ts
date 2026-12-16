import type { Worker } from '@heynixie/core';
import { buildInterrupt } from './operations/build-interrupt.ts';
import { buildReadTranscript } from './operations/build-read-transcript.ts';
import { forgetsProjection } from './state/forgets-projection.ts';
import { LOOP_SCHEMA } from './state/loop-schema.ts';
import { readIdleSinceMs } from './state/read-idle-since-ms.ts';
import { recordsProjection } from './state/records-projection.ts';
import { writeWake } from './state/write-wake.ts';
import type { ModelLoop } from './types.ts';

// The loop's schema, transcript and operations, with the workers that run its turns.
export function buildLoopFeature(
  active: ReadonlyMap<string, AbortController>,
  workers: readonly Worker[],
): ModelLoop {
  return {
    name: 'loop',
    schema: LOOP_SCHEMA,
    projections: [recordsProjection, forgetsProjection],
    operations: {
      'loop.interrupt': buildInterrupt(active),
      'loop.transcript': buildReadTranscript(),
    },
    workers,
    wake: writeWake,
    readIdleSinceMs,
  };
}
