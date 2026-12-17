import type { Parsed } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';
import type { JobIDInput } from '../types.ts';

export function parseJobIDInput(input: unknown): Parsed<JobIDInput> {
  const jobID = isRecord(input) ? input['jobID'] : undefined;

  return typeof jobID === 'string' && jobID !== ''
    ? { kind: 'valid', input: { jobID } }
    : { kind: 'invalid', issue: 'set jobID to the ID of a scheduled task' };
}
