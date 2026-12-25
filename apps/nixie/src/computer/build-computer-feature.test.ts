import { expect, test } from 'bun:test';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { waitFor } from '@zgeoff/testing';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';

test('it starts a turn when nobody takes over the computer within the hour', async () => {
  const testHost = await startAssistantTestHost([{ text: 'I will try again tomorrow.' }]);

  const nixie = testHost.nixie;

  const assistant = nixie.host.capability(nixie.actors.assistant, ['computer.hand-over'], {
    cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }],
  });

  await assistant.act('computer.hand-over', { reason: 'The shop asks for a code' });

  testHost.advanceClock(3_600_000);

  await waitFor(() => {
    expect(testHost.scripted.requests).toHaveLength(1);
  });

  expect(JSON.stringify(testHost.scripted.requests[0]?.messages)).toContain(
    'Nobody took over the computer in the 60 min since you asked, so the ask is gone.',
  );
});
