import { join } from 'node:path';
import { buildContractSnapshot } from '@heynixie/contract/test-utils';
import { hostContract } from '../host-contract.ts';

// Writes the host contract's snapshot, which host-contract.test.ts compares with the contract.
await Bun.write(
  join(import.meta.dir, '../host-contract-snapshot.json'),
  `${JSON.stringify(buildContractSnapshot(hostContract), null, 2)}\n`,
);
