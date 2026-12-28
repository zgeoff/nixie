import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { COMMON_ERROR_STATUSES } from '@orpc/client';
import { buildContractSnapshot } from '../test-utils/build-contract-snapshot.ts';
import { hostContract } from './host-contract.ts';

test('it matches the committed host contract snapshot; run bun run contract:snapshot and review the diff when it fails', async () => {
  const committed: unknown = await Bun.file(
    join(import.meta.dir, 'host-contract-snapshot.json'),
  ).json();

  expect(JSON.stringify(buildContractSnapshot(hostContract, COMMON_ERROR_STATUSES), null, 2)).toBe(
    JSON.stringify(committed, null, 2),
  );
});
