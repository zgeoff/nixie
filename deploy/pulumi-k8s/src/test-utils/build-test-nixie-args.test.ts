import { expect, onTestFinished, test } from 'bun:test';
import { runtime } from '@pulumi/pulumi';
import { createNixie } from '../create-nixie.ts';
import { buildStubResourceMocks } from './build-stub-resource-mocks.ts';
import { buildTestNixieArgs } from './build-test-nixie-args.ts';

test('it builds args that createNixie registers nixie from', async () => {
  const stub = buildStubResourceMocks();

  await runtime.setMocks(stub.mocks, 'assistant', 'test');

  onTestFinished(() => {
    runtime.resetOptions('', '', -1, '', '', false, '');
  });

  createNixie('nixie', buildTestNixieArgs());

  const statefulSet = await stub.whenRegistered('kubernetes:apps/v1:StatefulSet::nixie');

  expect(statefulSet).toMatchObject({ kind: 'StatefulSet' });
});
