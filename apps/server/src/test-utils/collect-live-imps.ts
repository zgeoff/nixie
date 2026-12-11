import type { TestRecord } from './types';

// The ID of each imp that the records show nixie created and never destroyed, in creation order.
export function collectLiveImps(records: readonly TestRecord[]): readonly string[] {
  const destroyed = new Set(
    records.flatMap((record) =>
      record.kind === 'sandbox.destroyed' && typeof record.payload['sandboxID'] === 'string'
        ? [record.payload['sandboxID']]
        : [],
    ),
  );

  return records.flatMap((record) => {
    const sandboxID = record.payload['sandboxID'];

    return record.kind === 'sandbox.created' &&
      record.payload['adapter'] === 'imp' &&
      typeof sandboxID === 'string' &&
      !destroyed.has(sandboxID)
      ? [sandboxID]
      : [];
  });
}
