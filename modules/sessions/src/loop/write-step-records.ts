import type { LogRecord, RecordInput } from '@heynixie/log/records';
import type { LoopStep } from './types';
import { writeLoopRecords } from './write-loop-records';

// Writes the records behind the step's lease, and keeps what it wrote among the step's records.
export async function writeStepRecords(
  loop: LoopStep,
  records: readonly RecordInput[],
  openRequest?: number,
): Promise<readonly LogRecord[] | null> {
  const written = await writeLoopRecords(
    loop.step.run.context,
    loop.step.input,
    records,
    openRequest,
  );

  loop.records.push(...(written ?? []));

  return written;
}
