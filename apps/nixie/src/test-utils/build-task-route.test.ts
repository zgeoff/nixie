import { expect, test } from 'bun:test';
import { buildMessagesStream, buildScriptedFetch } from '@heynixie/model-provider/test-utils';
import { buildTaskRoute } from './build-task-route.ts';

test("it sends a request whose prompt names the task to the task's script, and any other to the conversation's", async () => {
  const task = buildScriptedFetch([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Twelve.' }], stopReason: 'end_turn' }),
  ]);

  const conversation = buildScriptedFetch([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Hello.' }], stopReason: 'end_turn' }),
  ]);

  const route = buildTaskRoute('Packets', task, conversation);

  await route.send('https://models.example.test/v1/messages', {
    method: 'POST',
    body: JSON.stringify({ system: 'You are "Packets", a task working for the owner.' }),
  });

  await route.send('https://models.example.test/v1/messages', {
    method: 'POST',
    body: JSON.stringify({ system: 'You answer the owner.' }),
  });

  expect({
    task: task.requests.map((request) => request.body),
    conversation: conversation.requests.map((request) => request.body),
  }).toStrictEqual({
    task: [JSON.stringify({ system: 'You are "Packets", a task working for the owner.' })],
    conversation: [JSON.stringify({ system: 'You answer the owner.' })],
  });
});
