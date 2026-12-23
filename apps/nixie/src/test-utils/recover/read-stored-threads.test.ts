import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { waitFor } from '@zgeoff/testing';
import { startAssistantTestHost } from '../../loop/test-utils/start-assistant-test-host.ts';
import { readStoredThreads } from './read-stored-threads.ts';

test('it reads the threads of one feature, with the records of each, once nixie stopped', async () => {
  const testHost = await startAssistantTestHost([{ text: 'Noted.' }]);

  await testHost.nixie.you.act('conversation.post', { text: 'Plant the garlic in March.' });

  await waitFor(async () => {
    const read = await testHost.nixie.you.act('conversation.read', {});

    expect(read).toMatchObject({ value: [{}, { text: 'Noted.' }] });
  });

  await testHost.nixie.stop({ graceMs: 0 });

  const threads = await readStoredThreads(join(testHost.folder, 'nixie.db'), 'conversation');

  expect(threads).toStrictEqual([
    {
      threadID: 'conversation',
      state: 'open',
      isStepping: expect.any(Boolean),
      records: expect.arrayContaining(['agent.input', 'agent.request-started', 'agent.turn-ended']),
    },
  ]);
});
