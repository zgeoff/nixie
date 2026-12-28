import { expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { updateEnv } from '@zgeoff/testing';
import { createTempDir } from '@zgeoff/testing/fs';
import { readProdVersion } from './read-prod-version.ts';

function setupTest() {
  const folder = createTempDir('prod-version').path;

  updateEnv('PATH', folder);

  const writeKubectl = (status: unknown, podRevision?: string) => {
    const spec = { containers: [{ name: 'nixie', image: 'example.test/nixie:2.4.0' }] };

    const pod = {
      metadata: { labels: { 'controller-revision-hash': podRevision } },
      spec,
      status: { conditions: [{ type: 'Ready', status: 'True' }] },
    };

    const statefulSet = { metadata: { generation: 4 }, spec: { template: { spec } }, status };

    writeFileSync(
      join(folder, 'kubectl'),
      [
        '#!/bin/sh',
        'case "$*" in',
        `  *"get pod nixie-0"*) echo '${JSON.stringify(pod)}';;`,
        `  *"get statefulset nixie"*) echo '${JSON.stringify(statefulSet)}';;`,
        '  *) exit 1;;',
        'esac',
      ].join('\n'),
      { mode: 0o755 },
    );
  };

  return { writeKubectl, env: { NIXIE_PROD_KUBECONFIG: join(folder, 'unused') } };
}

test.each([
  [
    'generation',
    { observedGeneration: 3, currentRevision: 'blue', updateRevision: 'blue' },
    'blue',
  ],
  [
    'StatefulSet revision',
    { observedGeneration: 4, currentRevision: 'blue', updateRevision: 'green' },
    'green',
  ],
  [
    'pod revision',
    { observedGeneration: 4, currentRevision: 'green', updateRevision: 'green' },
    'blue',
  ],
  ['generation', { currentRevision: 'green', updateRevision: 'green' }, 'green'],
  ['StatefulSet revision', { observedGeneration: 4 }, undefined],
  [
    'pod revision',
    { observedGeneration: 4, currentRevision: 'green', updateRevision: 'green' },
    undefined,
  ],
] as const)(
  'it refuses a ready pod on the same image with a stale or missing %s (status %j, pod %s)',
  async (reason, status, podRevision) => {
    const ctx = setupTest();

    ctx.writeKubectl(status, podRevision);

    await expect(readProdVersion(ctx.env)).rejects.toThrow(
      `nixie's pod runs 2.4.0, but the rollout has not finished: ${reason}`,
    );
  },
);

test('it returns the version when the ready pod matches the observed rollout', async () => {
  const ctx = setupTest();

  ctx.writeKubectl(
    { observedGeneration: 4, currentRevision: 'green', updateRevision: 'green' },
    'green',
  );

  const result = await readProdVersion(ctx.env);

  expect(result).toStrictEqual({ version: '2.4.0' });
});
