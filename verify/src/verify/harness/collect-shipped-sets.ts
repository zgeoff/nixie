import { isRecord } from '@zgeoff/std';

export interface ShippedSets {
  readonly published: readonly number[];
  readonly failed: readonly { readonly set: number; readonly failure: string }[];
}

// What one pass of the backup job shipped, from the lines it logs. Text on no line of JSON, such as a
// crash, says nothing of a set.
export function collectShippedSets(printed: string): ShippedSets {
  const records = printed
    .split('\n')
    .map((line) => parseLine(line))
    .filter((record) => isRecord(record));

  return {
    published: records.flatMap((record) =>
      record['event'] === 'backup.published' && typeof record['set'] === 'number'
        ? [record['set']]
        : [],
    ),
    failed: records.flatMap((record) =>
      record['event'] === 'backup.set_failed' && typeof record['set'] === 'number'
        ? [{ set: record['set'], failure: String(record['failure']) }]
        : [],
    ),
  };
}

function parseLine(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}
