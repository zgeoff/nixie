import { join } from 'node:path';
import { contract } from '../contract/contract.ts';
import { buildContractSnapshot } from './build-contract-snapshot.ts';

// Writes the contract's snapshot, which build-contract-snapshot.test.ts compares with the contract.
await Bun.write(
  join(import.meta.dir, '../../contract-snapshot.json'),
  `${JSON.stringify(buildContractSnapshot(contract), null, 2)}\n`,
);
