import { expect, onTestFinished, test } from 'bun:test';
import { core } from '@pulumi/kubernetes';
import { runtime } from '@pulumi/pulumi';
import { buildStubResourceMocks } from './build-stub-resource-mocks.ts';
import { readURN } from './read-urn.ts';

test("it reads a resource's URN once the resource is registered", async () => {
  await runtime.setMocks(buildStubResourceMocks().mocks, 'assistant', 'test');

  onTestFinished(() => {
    runtime.resetOptions('', '', -1, '', '', false, '');
  });

  const resource = new core.v1.ConfigMap('settings');

  const urn = await readURN(resource);

  expect(urn).toBe('urn:pulumi:test::assistant::kubernetes:core/v1:ConfigMap::settings');
});
