import { buildImpPort } from '@heynixie/sandbox-imp';
import { collectLiveImps } from './collect-live-imps';
import type { TestRecord } from './types';
import type { TestImpd } from './write-boot-files';

// Removes each imp that a spawned nixie created and left, so a test on a shared impd leaves nothing
// of its own behind and touches no imp it did not create.
export async function removeCreatedImps(
  impd: TestImpd,
  readRecords: () => Promise<readonly TestRecord[]>,
): Promise<void> {
  const port = buildImpPort({ url: impd.url, token: impd.token });

  const records = await readRecords();

  const imps = collectLiveImps(records);

  const results = await Promise.allSettled(imps.map((name) => port.removeImp(name)));

  const errors = results.flatMap((result): unknown[] =>
    result.status === 'rejected' ? [result.reason] : [],
  );

  if (errors.length > 0) {
    throw new AggregateError(errors, `${String(errors.length)} test imps failed to go`);
  }
}
