import { expect, mock, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildRecordingHostTransport } from '../test-utils/build-recording-host-transport';
import { createApprovedItems } from '../test-utils/create-approved-items';
import { createTestClient } from '../test-utils/create-test-client';
import { readItemTraces } from '../test-utils/read-item-traces';
import { runHostCommand } from '../test-utils/run-host-command';
import { runHostCommands } from '../test-utils/run-host-commands';
import { sendClientMessage } from '../test-utils/send-client-message';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';
import { createMemoryCommands } from './create-memory-commands';
import { readCLIArgs } from './read-cli-args';

async function setupTest() {
  const nixie = await startInProcessNixie();

  return nixie;
}

test('it edits, retires, restores and pins an item through the memory commands', async () => {
  const ctx = await setupTest();
  const api = await createTestClient(ctx);
  const [{ itemID }] = await createApprovedItems(ctx, api.client, ['Likes jazz']);

  const runs = await runHostCommands(ctx.configPath, [
    ['memory-edit', `${itemID}@1`, '--text', 'Likes jazz and blues'],
    ['memory-retire', `${itemID}@2`],
    ['memory-restore', `${itemID}@3`],
    ['memory-pin', itemID],
    ['memory-unpin', itemID],
    ['memory-show', itemID],
  ]);

  expect(runs.map((run): unknown => JSON.parse(run.stdout))).toMatchObject([
    { itemID, version: 2 },
    { itemID, version: 3 },
    { itemID, version: 4 },
    { itemID, isPinned: true },
    { itemID, isPinned: false },
    {
      itemID,
      versions: [
        { version: 1, change: 'created', origin: 'conversation', text: 'Likes jazz' },
        { version: 2, change: 'edited', origin: 'owner', text: 'Likes jazz and blues' },
        { version: 3, change: 'retired', state: 'retired', origin: 'owner' },
        { version: 4, change: 'restored', state: 'active', origin: 'owner' },
      ],
    },
  ]);
});

test('it forgets an item through the memory view, which leaves no key, match or transcript copy of it', async () => {
  const ctx = await setupTest();
  const api = await createTestClient(ctx);

  // BM25 ranks nothing in an index of 1 or 2 items, so recall needs 3 to place one
  const [key] = await createApprovedItems(ctx, api.client, [
    'The spare key sits under the blue flowerpot',
    'Allergic to hazelnuts',
    'Prefers window seats on trains',
  ]);

  ctx.guest.addReplies(
    { toolUse: { name: 'memory.recall', input: { query: 'spare key' } } },
    { text: 'Under the flowerpot.' },
  );

  await sendClientMessage(api.client, { text: 'Where is the spare key?' }, 'Under the flowerpot.');

  const before = await readItemTraces(ctx, api.client, key);
  const preview = await api.client.memory.previewForget({ itemID: key.itemID, version: 1 });

  await api.client.memory.forget({
    clientActionID: crypto.randomUUID(),
    itemID: key.itemID,
    version: preview.version,
  });

  const after = await readItemTraces(ctx, api.client, key);

  expect(ctx.toolResults.at(-1)?.result).toContain(key.text);

  ctx.signalStop();

  const run = await ctx.waitForExit();

  const inputs = run.records.filter((record) => record.kind === 'model.input_added');

  expect(inputs.length).toBeGreaterThan(0);
  expect(JSON.stringify(inputs.map((record) => record.erasable))).not.toContain(key.text);

  expect(before).toStrictEqual({
    hasKey: true,
    isMatched: true,
    guestFiles: [],
  });

  expect(after).toStrictEqual({ hasKey: false, isMatched: false, guestFiles: [] });
});

test('it runs the turn after a forget through the memory view on a rebuilt session without the item', async () => {
  const ctx = await setupTest();
  const api = await createTestClient(ctx);

  const [key] = await createApprovedItems(ctx, api.client, [
    'The spare key sits under the blue flowerpot',
    'Allergic to hazelnuts',
    'Prefers window seats on trains',
  ]);

  ctx.guest.addReplies({ text: 'Under the flowerpot.' }, { text: 'You are welcome.' });

  await sendClientMessage(api.client, { text: 'Where is the spare key?' }, 'Under the flowerpot.');

  await api.client.memory.forget({ clientActionID: crypto.randomUUID(), ...key, version: 1 });

  await sendClientMessage(api.client, { text: 'Thanks.' }, 'You are welcome.');

  ctx.signalStop();

  const run = await ctx.waitForExit();

  expect(JSON.stringify(ctx.guest.turns.at(-1))).toSatisfy(
    (request: string) => request.includes('Thanks.') && !request.includes('blue flowerpot'),
  );

  expect(
    run.records.filter((record) => /^erasure\.|^model\.session_/u.test(record.kind)),
  ).toMatchObject([
    {
      kind: 'erasure.started',
      payload: { kind: 'memory_item', targetID: key.itemID, version: 1 },
    },
    { kind: 'model.session_invalidated' },
    { kind: 'model.session_cleanup_completed' },
    { kind: 'erasure.finished', payload: { kind: 'memory_item', targetID: key.itemID } },
    { kind: 'model.session_opened', payload: { kind: 'rebuild', reason: 'forget' } },
  ]);
});

test('it forgets an item through memory-forget, which leaves no key, match or transcript copy of it', async () => {
  const ctx = await setupTest();
  const api = await createTestClient(ctx);

  const [lock] = await createApprovedItems(ctx, api.client, [
    'The bike lock code is 6082',
    'Allergic to hazelnuts',
    'Prefers window seats on trains',
  ]);

  ctx.guest.addReplies(
    { toolUse: { name: 'memory.recall', input: { query: 'bike lock' } } },
    { text: 'It is 6082.' },
  );

  await sendClientMessage(api.client, { text: 'What is the bike lock code?' }, 'It is 6082.');

  const before = await readItemTraces(ctx, api.client, lock);
  const forgotten = await runHostCommand(ctx.configPath, ['memory-forget', `${lock.itemID}@1`]);
  const after = await readItemTraces(ctx, api.client, lock);

  expect(ctx.toolResults.at(-1)?.result).toContain(lock.text);

  ctx.signalStop();

  const run = await ctx.waitForExit();

  const inputs = run.records.filter((record) => record.kind === 'model.input_added');

  expect(inputs.length).toBeGreaterThan(0);
  expect(JSON.stringify(inputs.map((record) => record.erasable))).not.toContain(lock.text);

  expect(JSON.parse(forgotten.stdout)).toStrictEqual({
    itemID: lock.itemID,
    backup: { state: 'off' },
  });

  expect(before).toStrictEqual({
    hasKey: true,
    isMatched: true,
    guestFiles: [],
  });

  expect(after).toStrictEqual({ hasKey: false, isMatched: false, guestFiles: [] });
});

test('it runs the turn after memory-forget on a rebuilt session without the item', async () => {
  const ctx = await setupTest();
  const api = await createTestClient(ctx);

  const [lock] = await createApprovedItems(ctx, api.client, [
    'The bike lock code is 6082',
    'Allergic to hazelnuts',
    'Prefers window seats on trains',
  ]);

  ctx.guest.addReplies({ text: 'It is 6082.' }, { text: 'You are welcome.' });

  await sendClientMessage(api.client, { text: 'What is the bike lock code?' }, 'It is 6082.');
  await runHostCommand(ctx.configPath, ['memory-forget', `${lock.itemID}@1`]);
  await sendClientMessage(api.client, { text: 'Thanks.' }, 'You are welcome.');

  ctx.signalStop();

  const run = await ctx.waitForExit();

  expect(JSON.stringify(ctx.guest.turns.at(-1))).toSatisfy(
    (request: string) => request.includes('Thanks.') && !request.includes('bike lock code is 6082'),
  );

  expect(
    run.records.filter((record) => /^erasure\.|^model\.session_/u.test(record.kind)),
  ).toMatchObject([
    {
      kind: 'erasure.started',
      payload: { kind: 'memory_item', targetID: lock.itemID, version: 1 },
    },
    { kind: 'model.session_invalidated' },
    { kind: 'model.session_cleanup_completed' },
    { kind: 'erasure.finished', payload: { kind: 'memory_item', targetID: lock.itemID } },
    { kind: 'model.session_opened', payload: { kind: 'rebuild', reason: 'forget' } },
  ]);
});

test.each([
  [['memory-retire', 'item-1@0x2'], 'nixie memory-retire takes <itemID>@<version>'],
  [['memory-restore', 'item-1@ 2'], 'nixie memory-restore takes <itemID>@<version>'],
  [
    ['memory-edit', 'item-1@', '--text', 'Likes jazz'],
    'nixie memory-edit takes <itemID>@<version> and --text <new text>',
  ],
  [['memory-forget', 'item-1'], 'nixie memory-forget takes <itemID>@<version>'],
])(
  'it refuses %p, whose version target is not a plain decimal, and reaches no server',
  async (args, refusal) => {
    const host = buildRecordingHostTransport('/run/nixie/control.sock');

    const commands = new Map(createMemoryCommands(host.transport));

    const parsed = await readCLIArgs(
      [...args, '--config', '/nonexistent/config.yaml'],
      [...commands.keys()],
    );

    invariant(parsed.kind === 'command');

    const run = commands.get(parsed.command);

    invariant(run);

    const io = { log: mock(), print: mock(), waitForSignal: mock() };

    const exitCode = await run(parsed.flags, io, parsed.args);

    expect(exitCode).toBe(2);
    expect(io.print).toHaveBeenCalledExactlyOnceWith(refusal);
    expect(host.record).toStrictEqual({ configPaths: [], requests: [] });
  },
);
