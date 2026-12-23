import { expect, test } from 'bun:test';
import { startHostImpd } from './start-host-impd.ts';

test('it records the argv, env and signals of a command that a guest runs', async () => {
  const imp = await startHostImpd();

  await imp.impd.seedImage('guest');
  await imp.impd.client.imps.create({ name: 'shed', image: 'guest' });

  const exec = await imp.port.openExec('shed', ['cat'], {
    env: { CROP: 'peas' },
    killGraceMs: 1000,
  });

  await exec.started;

  exec.sendSignal('SIGTERM');

  await exec.exit;

  expect(imp.execs).toStrictEqual([{ argv: ['cat'], env: { CROP: 'peas' }, signals: ['SIGTERM'] }]);
});

test("it answers a command with the test's own handler, and records nothing", async () => {
  const imp = await startHostImpd({ guest: { exec: () => ({ code: 7 }) } });

  await imp.impd.seedImage('guest');
  await imp.impd.client.imps.create({ name: 'shed', image: 'guest' });

  const exec = await imp.port.openExec('shed', ['cat'], { env: {}, killGraceMs: 1000 });
  const exit = await exec.exit;

  expect({ code: exit.code, execs: imp.execs }).toStrictEqual({ code: 7, execs: [] });
});

test('it takes the token it returns', async () => {
  const imp = await startHostImpd();
  const imps = await imp.port.listImps();

  expect({ imps, token: imp.token }).toStrictEqual({ imps: [], token: 'test-token' });
});
