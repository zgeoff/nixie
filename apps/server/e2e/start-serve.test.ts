import { expect, test } from 'bun:test';
import { createTestClient, startE2ENixie } from '@heynixie/server/test-utils';
import { waitForCondition } from '@heynixie/testing';

test('it answers a message through the real guest and keeps its text out of the data files and the output', async () => {
  const nixie = await startE2ENixie();

  const server = nixie.harness.start();

  const api = await createTestClient(server);

  nixie.model.addReplies({ text: 'Quince-reply-4ZT9' });

  await api.client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    spans: [],
    text: 'Plum-message-7QK2',
    thread: 'conversation',
  });

  // the real guest starts cold, which outlasts the default wait on a small host
  await waitForCondition(
    async () => {
      const page = await api.client.conversation.read({ thread: 'conversation' });

      return page.records.some((record) => record.message?.text === 'Quince-reply-4ZT9');
    },
    { timeoutMs: 25_000, intervalMs: 100 },
  );

  server.signal('SIGTERM');

  const run = await server.waitForExit();
  const files = await nixie.readDataFiles();

  expect(run.exit).toStrictEqual({ code: 0, signal: null });
  expect(files.map((file) => file.name)).toIncludeAllMembers(['nixie.db', 'keys.db']);

  expect(
    files.filter((file) => /Plum-message-7QK2|Quince-reply-4ZT9/u.test(file.text)),
  ).toStrictEqual([]);

  expect(server.readOutput()).not.toMatch(/Plum-message-7QK2|Quince-reply-4ZT9/u);
  expect(server.readOutput()).toInclude('"event":"stopped"');
});

test('it completes a turn that calls a tool from the test sandbox the configuration selects', async () => {
  const nixie = await startE2ENixie();

  const server = nixie.harness.start();

  const api = await createTestClient(server);

  nixie.model.addReplies(
    { toolUse: { name: 'mcp__nixie__time_now', input: {} } },
    { text: 'It is just past noon in Reykjavik.' },
  );

  await api.client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    spans: [],
    text: 'What time is it in Reykjavik?',
    thread: 'conversation',
    timeZone: 'Atlantic/Reykjavik',
  });

  // the real guest starts cold, which outlasts the default wait on a small host; the call and the
  // answer take a step each
  await waitForCondition(
    async () => {
      const page = await api.client.conversation.read({ thread: 'conversation' });

      return (
        page.records.some((record) => record.kind === 'task.step_errored') ||
        page.records.filter((record) => record.kind === 'task.step_committed').length === 2
      );
    },
    { timeoutMs: 25_000, intervalMs: 100 },
  );

  const page = await api.client.conversation.read({ thread: 'conversation' });
  const sandboxIDs = await nixie.readSandboxIDs();

  expect(sandboxIDs.length).toBeGreaterThan(0);
  expect(page.records.at(-1)?.kind).toBe('task.step_committed');

  expect(page.records.find((record) => record.kind === 'tool_result')?.toolCall).toMatchObject({
    outcome: 'result',
    content: { result: { timeZone: 'Atlantic/Reykjavik' } },
  });

  expect(JSON.stringify(nixie.model.requests.at(-1)?.body?.messages)).toMatch(
    /"type":"tool_result".*Atlantic\/Reykjavik/u,
  );
});

test('it warns of a key no module reads and starts', async () => {
  const nixie = await startE2ENixie({ extraConfig: ['tasks:', '  runner: 5'] });

  const server = nixie.harness.start();

  const warning = await server.waitForLogEvent('config.unknown_key');

  await server.waitForLogEvent('ready');

  server.signal('SIGTERM');

  const run = await server.waitForExit();

  expect(run.exit).toStrictEqual({ code: 0, signal: null });
  expect(warning).toMatchObject({ level: 'warn', key: 'tasks.runner' });
});
