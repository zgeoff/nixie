import { $ } from 'bun';
import { listCIProbes } from './list-ci-probes.ts';

async function runCLI(): Promise<void> {
  const listing = await $`git ls-files evals/sdk-contract`.text();

  const probes = listCIProbes(listing.split('\n'));

  const result = await $`bun run test:model-api ${probes}`.nothrow();

  process.exitCode = result.exitCode;
}

if (import.meta.main) {
  await runCLI();
}
