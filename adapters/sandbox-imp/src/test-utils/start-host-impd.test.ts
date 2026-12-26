import { expect, test } from 'bun:test';
import { createReadyImp } from '@impz/testing';
import { startHostImpd } from './start-host-impd.ts';

async function setupTest() {
  const imp = await startHostImpd();

  // another test impd, for a test that needs one set up otherwise
  return { imp, startImpd: startHostImpd };
}

test('it records the env and signals of a command that a guest runs', async () => {
  const ctx = await setupTest();

  const imp = ctx.imp;

  await imp.impd.seedImage('guest');

  await createReadyImp(imp.impd.client, { name: 'shed', image: 'guest' });

  const exec = await imp.port.openExec('shed', ['cat'], {
    env: { CROP: 'peas' },
    killGraceMs: 1000,
  });

  await exec.started;

  exec.sendSignal('SIGTERM');

  await exec.exit;

  expect(imp.execs).toStrictEqual([{ env: { CROP: 'peas' }, signals: ['SIGTERM'] }]);
});

test("it answers a command with the test's own handler, and records nothing", async () => {
  const ctx = await setupTest();
  const imp = await ctx.startImpd({ guest: { exec: () => ({ code: 7 }) } });

  await imp.impd.seedImage('guest');

  await createReadyImp(imp.impd.client, { name: 'shed', image: 'guest' });

  const exec = await imp.port.openExec('shed', ['cat'], { env: {}, killGraceMs: 1000 });
  const exit = await exec.exit;

  expect({ code: exit.code, execs: imp.execs }).toStrictEqual({ code: 7, execs: [] });
});

test('it takes the token it returns', async () => {
  const ctx = await setupTest();
  const imps = await ctx.imp.port.listImps();

  expect({ imps, token: ctx.imp.token }).toStrictEqual({ imps: [], token: 'test-token' });
});
