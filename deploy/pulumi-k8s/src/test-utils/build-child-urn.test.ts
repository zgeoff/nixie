import { expect, test } from 'bun:test';
import { runtime } from '@pulumi/pulumi';
import { createNixie } from '../create-nixie';
import { buildChildURN } from './build-child-urn';
import { buildStubResourceMocks } from './build-stub-resource-mocks';
import { buildTestNixieArgs } from './build-test-nixie-args';
import { readURN } from './read-urn';

test("it builds the URN that the mock monitor gives the component's StatefulSet", async () => {
  const stub = buildStubResourceMocks();

  await runtime.setMocks(stub.mocks, 'assistant', 'test');

  const nixie = createNixie('nixie', buildTestNixieArgs());

  const urn = await readURN(nixie.statefulSet);

  expect(urn).toBe(buildChildURN('kubernetes:apps/v1:StatefulSet', 'nixie'));
});
