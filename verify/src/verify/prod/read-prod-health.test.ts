import { expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { updateEnv } from '@zgeoff/testing';
import { createTempDir } from '@zgeoff/testing/fs';
import { readProdHealth } from './read-prod-health.ts';

function setupTest() {
  const folder = createTempDir('prod-health').path;

  updateEnv('PATH', folder);

  const writeKubectl = (probe: string, logs: string) => {
    writeFileSync(
      join(folder, 'kubectl'),
      [
        '#!/bin/sh',
        'echo "$5" >> "$0.calls"',
        'case "$*" in',
        `  *"get --raw /api/v1/namespaces/nixie/services/http:nixie:http/proxy/health/ready") ${probe};;`,
        `  *"logs nixie-0 --container nixie") ${logs};;`,
        '  *) exit 97;;',
        'esac',
      ].join('\n'),
      { mode: 0o755 },
    );
  };

  return {
    writeKubectl,
    callsPath: join(folder, 'kubectl.calls'),
    env: { NIXIE_PROD_KUBECONFIG: join(folder, 'unused') },
  };
}

test('it returns ready without requesting pod logs', async () => {
  const ctx = setupTest();

  ctx.writeKubectl(`echo '{"status":"ready"}'`, "echo 'Forbidden: pods/log' >&2; exit 1");

  const result = await readProdHealth(ctx.env);

  expect({ result, calls: readFileSync(ctx.callsPath, 'utf8') }).toStrictEqual({
    result: { status: 'ready', downParts: [] },
    calls: 'get\n',
  });
});

test.each([
  ['degraded', `echo '{"status":"degraded"}'`],
  ['unready', "echo 'no endpoints available' >&2; exit 1"],
])('it reports the down part from pod logs when %s', async (status, probe) => {
  const ctx = setupTest();

  ctx.writeKubectl(probe, `echo '{"event":"health.part_unready","part":"disk","reason":"full"}'`);

  await expect(readProdHealth(ctx.env)).rejects.toThrow(`nixie reports ${status}: disk (full)`);
});
