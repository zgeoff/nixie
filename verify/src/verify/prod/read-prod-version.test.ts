import { expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { updateEnv } from '@zgeoff/testing';
import { createTempDir } from '@zgeoff/testing/fs';
import { readProdVersion } from './read-prod-version.ts';

function setupTest() {
  const folder = createTempDir('prod-version').path;

  updateEnv('PATH', folder);

  const writeKubectl = (podRevision: string) => {
    const spec = { containers: [{ name: 'nixie', image: 'example.test/nixie:2.4.0' }] };

    const pod = {
      metadata: { labels: { 'controller-revision-hash': podRevision } },
      spec,
      status: { conditions: [{ type: 'Ready', status: 'True' }] },
    };

    const statefulSet = {
      metadata: { generation: 4 },
      spec: { template: { spec } },
      status: { observedGeneration: 4, currentRevision: 'green', updateRevision: 'green' },
    };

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

test('it reports the stale revision of a ready pod on the template image', async () => {
  const ctx = setupTest();

  ctx.writeKubectl('blue');

  await expect(readProdVersion(ctx.env)).rejects.toThrow(
    "nixie's pod runs 2.4.0, but the rollout has not finished: pod revision blue, update revision green",
  );
});

test('it returns the version when the ready pod matches the observed rollout', async () => {
  const ctx = setupTest();

  ctx.writeKubectl('green');

  const result = await readProdVersion(ctx.env);

  expect(result).toStrictEqual({ version: '2.4.0' });
});
