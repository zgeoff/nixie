import { expect, onTestFinished, test } from 'bun:test';
import { runtime } from '@pulumi/pulumi';
import { createNixie } from '../create-nixie.ts';
import { buildStubResourceMocks } from './build-stub-resource-mocks.ts';
import { buildTestNixieArgs } from './build-test-nixie-args.ts';

test('it builds args that createNixie registers a backup from', async () => {
  const stub = buildStubResourceMocks();

  await runtime.setMocks(stub.mocks, 'assistant', 'test');

  onTestFinished(() => {
    runtime.resetOptions('', '', -1, '', '', false, '');
  });

  createNixie('nixie', buildTestNixieArgs());

  const cronJob = await stub.whenRegistered('kubernetes:batch/v1:CronJob::nixie-backup');

  expect(cronJob).toMatchObject({ kind: 'CronJob' });
});
