import { expect, test } from 'bun:test';
import { listOperations } from '@heynixie/kernel/test-utils';
import { buildListedNixie } from '../start/build-listed-nixie.ts';
import { readForgetNames } from './read-forget-names.ts';

test("it reads each forget that the distribution's features declare, and leaves out the kernel's", async () => {
  const plan = buildListedNixie().plan;
  const installed = listOperations(plan.features, plan.services).map((listed) => listed.operation);

  const names = await readForgetNames();

  expect(names).toIncludeSameMembers(
    installed.filter((name) => /\.forget(?:-|$)/u.test(name) && name !== 'kernel.forget'),
  );
});
