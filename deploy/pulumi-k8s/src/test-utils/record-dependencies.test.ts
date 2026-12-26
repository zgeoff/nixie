import { expect, onTestFinished, test } from 'bun:test';
import { core } from '@pulumi/kubernetes';
import { runtime } from '@pulumi/pulumi';
import { buildStubResourceMocks } from './build-stub-resource-mocks.ts';
import { readURN } from './read-urn.ts';
import { recordDependencies } from './record-dependencies.ts';

test('it records the URNs a registration depends on', async () => {
  const stub = buildStubResourceMocks();

  await runtime.setMocks(stub.mocks, 'assistant', 'test');

  onTestFinished(() => {
    runtime.resetOptions('', '', -1, '', '', false, '');
  });

  const recorded = recordDependencies();

  const first = new core.v1.ConfigMap('first');
  const second = new core.v1.ConfigMap('second', {}, { dependsOn: [first] });

  const firstURN = await readURN(first);

  await readURN(second);

  expect(recorded.of('kubernetes:core/v1:ConfigMap', 'second')).toStrictEqual([firstURN]);
  expect(recorded.all()).toStrictEqual([[], [firstURN]]);
});
