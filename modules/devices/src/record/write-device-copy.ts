import type { APITables } from '@heynixie/api';
import { readErasingImageUUIDs } from '@heynixie/connectors/image';
import { readErasures } from '@heynixie/log/erasure';
import type { Log, WriteTransaction } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import { ToolResultRefusedError } from '@heynixie/tools/definition';

interface DeviceCopy {
  readonly sources: readonly number[];
  readonly imageUUIDs?: readonly string[];
}

// A forget can start during the render. Either it will find the copy, or the result
// transaction must roll back before the copy becomes visible.
export async function writeDeviceCopy(
  tx: WriteTransaction,
  log: Log,
  result: number,
  copy: DeviceCopy,
): Promise<void> {
  const sequences = [...new Set(copy.sources)];

  if (sequences.length === 0) {
    return;
  }

  const current = { ...log, writer: { ...log.writer, db: tx } };

  const erasing = await readErasingImageUUIDs(current, copy.imageUUIDs ?? []);

  if (erasing.size > 0) {
    throw new ToolResultRefusedError('A source image was forgotten.');
  }

  const entries = await readRecords(current, {
    afterSequence: 0,
    sequences,
    limit: sequences.length,
  });

  if (
    entries.length !== sequences.length ||
    entries.some((entry) => entry.record.erasable.status !== 'readable')
  ) {
    throw new ToolResultRefusedError('A source of the device content is no longer available.');
  }

  for (const sequence of sequences) {
    const erasures = await readErasures(current, { kind: 'record', targetID: String(sequence) });

    if (erasures.length > 0) {
      throw new ToolResultRefusedError('A source of the device content was forgotten.');
    }
  }

  await tx
    .$extendTables<APITables>()
    .insertInto('device_content_copies')
    .values(sequences.map((sequence) => ({ source_sequence: sequence, result_sequence: result })))
    .execute();
}
