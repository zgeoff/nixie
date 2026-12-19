import { expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { buildFakeCodeSandboxes, runFakeLines } from '@heynixie/code/test-utils';
import { createTestIDs } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startAssistantTestHost } from './start-assistant-test-host.ts';

test('it starts an installed host whose store sits in the test folder', async () => {
  const testHost = await startAssistantTestHost();

  expect([
    existsSync(join(testHost.folder, 'nixie.db')),
    testHost.nixie.actors.owner.label,
  ]).toStrictEqual([true, 'you']);
});

test('it wakes the idle conversation after the wait it is given', async () => {
  const testHost = await startAssistantTestHost([{ text: 'Noted.' }, { text: 'Nothing is due.' }], {
    wakeAfterMs: 50,
  });

  await testHost.nixie.you.act('conversation.post', { text: 'Plant the garlic in March.' });

  await waitFor(() => {
    expect(testHost.scripted.requests).toHaveLength(2);
  });

  expect(testHost.scripted.requests[1]?.messages.at(-1)).toStrictEqual({
    role: 'user',
    text: expect.stringMatching(/^It's \d{2}:\d{2}\.$/u),
  });
});

test('it moves the host clock on by the time the test advances it', async () => {
  const testHost = await startAssistantTestHost();
  const before = await testHost.nixie.you.act('time.now', {});

  testHost.advanceClock(86_400_000);

  const after = await testHost.nixie.you.act('time.now', {});

  invariant(before.kind === 'done' && after.kind === 'done', 'a time read did not finish');

  expect(after.value.nowMs - before.value.nowMs).toBeWithin(86_400_000, 86_460_000);
});

test('it starts the host clock at the time it is given, in the zone it is given', async () => {
  const testHost = await startAssistantTestHost([], {
    startAtMs: Date.parse('2027-05-08T07:00:00Z'),
    zone: 'Australia/Sydney',
  });

  const now = await testHost.nixie.you.act('time.now', {});

  invariant(now.kind === 'done', 'the time read did not finish');

  expect([now.value.nowMs, now.value.timeZone]).toStrictEqual([
    expect.toBeWithin(Date.parse('2027-05-08T07:00:00Z'), Date.parse('2027-05-08T07:01:00Z')),
    'Australia/Sydney',
  ]);
});

test('it shows the model the same short IDs on each run with the same ID source', async () => {
  const startAtMs = Date.parse('2027-05-08T07:00:00Z');

  const first = await startAssistantTestHost([{ text: 'Noted.' }], {
    startAtMs,
    ids: createTestIDs(),
  });

  const second = await startAssistantTestHost([{ text: 'Noted.' }], {
    startAtMs,
    ids: createTestIDs(),
  });

  await first.nixie.you.act('conversation.post', { text: 'Sow the peas.' });
  await second.nixie.you.act('conversation.post', { text: 'Sow the peas.' });

  await waitFor(() => {
    expect([first.scripted.requests, second.scripted.requests]).toSatisfyAll(
      (requests: readonly unknown[]) => requests.length === 1,
    );
  });

  expect(second.scripted.requests[0]?.messages).toStrictEqual(first.scripted.requests[0]?.messages);
});

test('it offers the conversation and a task the code tools when it is given a code runner', async () => {
  const fake = buildFakeCodeSandboxes(runFakeLines);

  const testHost = await startAssistantTestHost(
    [
      { text: 'Compared.', when: (request) => request.system.includes('Compare kettles') },
      { text: 'Noted.', when: (request) => !request.system.includes('Compare kettles') },
    ],
    { codeRunner: { sandboxes: fake.sandboxes, image: 'code-test' } },
  );

  await testHost.nixie.you.act('tasks.start', {
    name: 'Compare kettles',
    brief: 'Compare three kettles and report the quietest.',
  });

  await testHost.nixie.you.act('conversation.post', { text: 'Plant the garlic in March.' });

  await waitFor(() => {
    expect(testHost.scripted.requests).toHaveLength(2);
  });

  const readCodeTools = (isTask: boolean) =>
    testHost.scripted.requests
      .filter((request) => request.system.includes('Compare kettles') === isTask)
      .flatMap((request) => request.tools.map((tool) => tool.name))
      .filter((name) => name.startsWith('code_'))
      .toSorted();

  expect({ conversation: readCodeTools(false), task: readCodeTools(true) }).toStrictEqual({
    conversation: ['code_run', 'code_send_file'],
    task: ['code_run', 'code_send_file'],
  });
});

test('it offers no code tools with no code runner, even to a scheduled job it granted code_run', async () => {
  const testHost = await startAssistantTestHost(
    [
      { text: 'Compared.', when: (request) => request.system.includes('Compare kettles') },
      { text: 'Noted.', when: (request) => !request.system.includes('Compare kettles') },
    ],
    {},
  );

  const scheduled = await testHost.nixie.you.act('tasks.schedule', {
    name: 'Compare kettles',
    brief: 'Compare three kettles and report the quietest.',
    tools: ['code_run', 'time_now'],
    at: new Date(Date.now() + 3_600_000).toISOString(),
  });

  await testHost.nixie.you.act('conversation.post', { text: 'Plant the garlic in March.' });

  testHost.advanceClock(3_600_000);

  await waitFor(() => {
    expect(testHost.scripted.requests).toHaveLength(2);
  });

  const readCodeTools = (isTask: boolean) =>
    testHost.scripted.requests
      .filter((request) => request.system.includes('Compare kettles') === isTask)
      .flatMap((request) => request.tools.map((tool) => tool.name))
      .filter((name) => name.startsWith('code_'))
      .toSorted();

  expect({
    scheduled: scheduled.kind,
    conversation: readCodeTools(false),
    task: readCodeTools(true),
  }).toStrictEqual({ scheduled: 'done', conversation: [], task: [] });
});

test('it refuses a task you start now that names a code tool with no code runner', async () => {
  const testHost = await startAssistantTestHost([{ text: 'Noted.' }], {});

  const started = await testHost.nixie.you.act('tasks.start', {
    name: 'Compare kettles',
    brief: 'Compare three kettles and report the quietest.',
    tools: ['code_run', 'time_now'],
  });

  expect(started).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'unknown-tools', unknown: ['code_run'] },
  });
});
