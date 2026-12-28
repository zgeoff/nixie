import { join } from 'node:path';
import { COMMON_ERROR_STATUSES } from '@orpc/client';
import { hostContract } from '../host/host-contract.ts';
import { buildContractSnapshot } from './build-contract-snapshot.ts';

// Writes the host contract's snapshot, which host-contract.test.ts compares with the contract.
await Bun.write(
  join(import.meta.dir, '../host/host-contract-snapshot.json'),
  `${JSON.stringify(buildContractSnapshot(hostContract, COMMON_ERROR_STATUSES), null, 2)}\n`,
);
