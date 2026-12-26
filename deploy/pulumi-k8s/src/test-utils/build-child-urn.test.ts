import { expect, test } from 'bun:test';
import { runtime } from '@pulumi/pulumi';
import { createNixie } from '../create-nixie.ts';
import { buildChildURN } from './build-child-urn.ts';
import { buildStubResourceMocks } from './build-stub-resource-mocks.ts';
import { buildTestNixieArgs } from './build-test-nixie-args.ts';
import { readURN } from './read-urn.ts';

test("it builds the URN that the mock monitor gives the component's StatefulSet", async () => {
  const stub = buildStubResourceMocks();

  await runtime.setMocks(stub.mocks, 'assistant', 'test');

  const nixie = createNixie('nixie', buildTestNixieArgs());

  const urn = await readURN(nixie.statefulSet);

  expect(urn).toBe(buildChildURN('kubernetes:apps/v1:StatefulSet', 'nixie'));
});
