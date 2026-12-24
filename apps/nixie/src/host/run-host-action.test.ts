import { expect, test } from 'bun:test';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import { runHostAction } from './run-host-action.ts';

async function setupTest() {
  const testHost = await startAssistantTestHost([]);

  return {
    stop: () => testHost.nixie.stop({ graceMs: 0 }),
    act: (operation: string, input: Readonly<Record<string, unknown>> = {}) =>
      runHostAction(testHost.nixie.hostCommands, { operation, input }),
  };
}

test.each([
  'devices.sign-out-all',
  'log.export',
  'conversation.post',
  'spending.set-allowance',
  '',
])('it runs nothing for %p, which no host command names', async (operation) => {
  const ctx = await setupTest();
  const ran = await ctx.act(operation);

  expect(ran).toBeNull();
});

test('it says that nothing ran, and to run it again, once nixie has stopped', async () => {
  const ctx = await setupTest();

  await ctx.stop();

  const stopped = await ctx.act('spending.read');

  expect(stopped).toStrictEqual({
    kind: 'refused',
    detail: 'nixie stopped before it ran this command. Run it again once nixie has started.',
  });
});

test('it says that part may have run, and what to check, when nixie stopped after the action began', async () => {
  const stopped = await runHostAction(
    { actByName: () => Promise.resolve({ kind: 'stopped', hasBegun: true }) },
    { operation: 'spending.read', input: {} },
  );

  expect(stopped).toStrictEqual({
    kind: 'unfinished',
    detail:
      "nixie stopped partway through this command, so part of it may have run, and nixie won't finish it on its own. Once nixie has started, check what the command was meant to change before you run it again.",
  });
});
