import { expect, test } from 'bun:test';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';

async function setupTest() {
  const testHost = await startAssistantTestHost();

  const nixie = testHost.nixie;

  const conversation = nixie.host.capability(nixie.actors.assistant, ['rules.propose-mandate'], {
    cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }],
  });

  return {
    proposeMandate: (until: number) =>
      conversation.act('rules.propose-mandate', {
        title: 'Garden notes',
        rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
        until,
      }),
  };
}

test('it refuses a mandate the conversation proposes past 24 hours', async () => {
  const ctx = await setupTest();
  const proposed = await ctx.proposeMandate(Date.parse('2100-01-01T00:00:00Z'));

  expect(proposed).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: {
      code: 'expires_beyond_max',
      message: expect.stringContaining('maxHours: 24.'),
    },
  });
});
