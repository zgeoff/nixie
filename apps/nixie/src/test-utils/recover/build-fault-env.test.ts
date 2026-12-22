import { expect, test } from 'bun:test';
import { updateEnv } from '@zgeoff/testing';
import { run } from '@zgeoff/testing/process';
import { buildFaultEnv } from './build-fault-env.ts';

test('it starts a child with the settings it is given, and none of nixie it inherits', async () => {
  updateEnv('NIXIE_FILES_DIR', '/srv/garden');
  updateEnv('NIXIE_PORT', '4000');
  updateEnv('GARDEN', 'ferns');

  const child = await run(['env'], { env: buildFaultEnv(process.env, { NIXIE_PORT: '5000' }) });

  const lines = child.stdout.split('\n').filter((line) => /^(?:NIXIE_|GARDEN=)/u.test(line));

  expect(lines).toIncludeSameMembers(['NIXIE_PORT=5000', 'GARDEN=ferns']);
});
