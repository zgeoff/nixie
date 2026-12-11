import type { LogRecord, RecordInput } from '@heynixie/log/records';
import { requireStepUncut } from './require-step-uncut';
import type { StepWriter } from './types';
import type { LoopWrite } from './write-loop-records';
import { writeLoopRecords } from './write-loop-records';

// Writes the records behind the step's lease and its cut, and keeps what it wrote among the step's
// records.
export async function writeStepRecords(
  loop: StepWriter,
  records: readonly RecordInput[],
  write: Omit<LoopWrite, 'requireUncut'> = {},
): Promise<readonly LogRecord[] | null> {
  const written = await writeLoopRecords(loop.step.run.context, loop.step.input, records, {
    ...write,
    requireUncut: (tx) => requireStepUncut(tx, loop),
  });

  loop.records.push(...(written ?? []));

  return written;
}
