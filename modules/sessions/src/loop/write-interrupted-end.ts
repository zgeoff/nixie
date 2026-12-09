import { modelRequestStartedCodec } from '@heynixie/models';
import invariant from 'tiny-invariant';
import { collectTranscript } from './collect-transcript';
import { pickRequestEstimate } from './pick-request-estimate';
import type { LoopStep } from './types';
import { writeRequestEnd } from './write-request-end';

// A request whose step died holds an estimate of its usage, because no frame ended it.
export async function writeInterruptedEnd(loop: LoopStep, request: number): Promise<void> {
  const started = loop.records.find((record) => record.sequence === request);

  invariant(started !== undefined, `the thread holds no request ${request}`);

  const inputBytes = modelRequestStartedCodec.decode(started.payload).inputBytes;
  const usage = pickRequestEstimate(collectTranscript(loop.records), inputBytes);

  await writeRequestEnd(loop, request, { outcome: 'interrupted', usage, isEstimated: true });
}
