import { expect, test } from 'bun:test';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import { runHostAction } from './run-host-action.ts';

async function setupTest() {
  const testHost = await startAssistantTestHost([]);

  return {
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
