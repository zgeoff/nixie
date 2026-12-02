import { expect, test } from 'bun:test';
import { runtime } from '@pulumi/pulumi';
import { createNixie } from '../create-nixie';
import { buildStubResourceMocks } from './build-stub-resource-mocks';
import { buildTestNixieArgs } from './build-test-nixie-args';

test('it builds args that createNixie registers a backup from', async () => {
  const stub = buildStubResourceMocks();

  await runtime.setMocks(stub.mocks, 'assistant', 'test');

  createNixie('nixie', buildTestNixieArgs());

  const cronJob = await stub.whenRegistered('kubernetes:batch/v1:CronJob::nixie-backup');

  expect(cronJob).toMatchObject({ kind: 'CronJob' });
});
