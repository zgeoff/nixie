import { expect, spyOn, test } from 'bun:test';
import {
  buildPolicyCall,
  buildRuleEntry,
  buildTestDecisionPoint,
  readStarterDecisionPoint,
} from '@heynixie/policy/test-utils';
import { buildToolRegistry } from '@heynixie/tools/registry';
import { runToolCall } from '@heynixie/tools/run';
import { buildStubActionQueue, testToolTextValues } from '@heynixie/tools/test-utils';
import invariant from 'tiny-invariant';
import { startGmailTools } from '../test-utils/start-gmail-tools';
import { readDriveBodyFields } from './read-drive-body-fields';
import { runDriveTrash } from './run-drive-trash';

async function setupTest() {
  const ctx = await startGmailTools();

  const tool = ctx.findAction('drive.trash').tool;
  const registry = buildToolRegistry([tool], testToolTextValues);
  const stub = buildStubActionQueue();
  const queue = { ...stub.queue, waitForOutcome: () => Promise.resolve(null) };
  const run = { ...ctx.buildContext().run, tools: [tool.name] };
  const log = ctx.deps.log;
  const drive = ctx.site.drive;

  const request = (id: string, outcome: 'allow' | 'deny' = 'allow') => {
    const rules = [buildRuleEntry('trash-rule', { outcome, effects: ['delete'] })];
    const point = buildTestDecisionPoint({ declaration: tool.declaration, rules });

    return runToolCall(
      { tool: tool.name, input: { file: `${ctx.site.context.connection}.${id}` }, toolUseID: null },
      run,
      {
        registry,
        queue,
        log: { ...log, projections: [] },
        decide: point.decide,
        definitions: () => ({ snapshotHash: 'sha256:test' }),
        queuedWaitMs: 0,
      },
    );
  };

  const prepare = async (id: string) => {
    await request(id);

    const [entry] = stub.actions;

    invariant(entry, 'an allowed call queued an action');

    const input = entry.action.call.input;
    const callSequence = entry.action.callSequence;

    return {
      readCard: () =>
        readDriveBodyFields(log, { tool: tool.name, thread: run.thread, input, callSequence }),
      run: () => runDriveTrash(ctx.deps, input, callSequence),
    };
  };

  return {
    drive,
    tool,
    request,
    prepare,
    actions: stub.actions,
    context: ctx.site.context,
    account: ctx.site.context.account,
    connection: ctx.site.context.connection,
  };
}

test('it asks under the starter delete rule before moving a file to trash', async () => {
  const ctx = await setupTest();

  const decide = readStarterDecisionPoint(() => ctx.tool.declaration);

  const result = await decide(
    buildPolicyCall({ tool: 'drive.trash', toolList: ['drive.trash'], context: 'conversation' }),
  );

  expect(result.decision).toMatchObject({ outcome: 'ask', rule: { id: 'ask-permanent-deletes' } });
});

test('it keeps the original details under an allow rule and moves only that file to trash', async () => {
  const ctx = await setupTest();

  const file = ctx.drive.seed({ name: 'Seed packets', text: 'Beans' });
  const other = ctx.drive.seed({ name: 'Seed packets', text: 'Peas' });

  const prepared = await ctx.prepare(file.id);
  const card = await prepared.readCard();

  const id = `${ctx.connection}.${file.id}`;

  expect(card).toMatchObject({
    status: 'fields',
    approveLabel: 'Move to trash',
    fields: {
      name: 'Seed packets',
      account: ctx.account,
      file: id,
      version: '1',
      type: 'text/plain',
    },
    sentence: expect.stringContaining('Seed packets'),
  });

  expect(ctx.drive.files.get(file.id)?.isTrashed).toBeFalse();

  const result = await prepared.run();

  expect(result).toStrictEqual({ kind: 'success', result: { file: id, trashed: true } });
  expect(ctx.drive.files.get(file.id)?.isTrashed).toBeTrue();
  expect(ctx.drive.files.get(other.id)?.isTrashed).toBeFalse();

  expect(ctx.drive.requests.map((line) => line.split('?')[0])).toStrictEqual([
    `GET /drive/v3/files/${file.id}`,
    'GET /drive/v3/files/root',
    'GET /drive/v3/files/root',
    `GET /drive/v3/files/${file.id}`,
    `PATCH /drive/v3/files/${file.id}`,
  ]);
});

test('it queues nothing under a deny rule and leaves the file in place', async () => {
  const ctx = await setupTest();

  const file = ctx.drive.seed({ name: 'Inventory' });

  const reply = await ctx.request(file.id, 'deny');

  expect(reply.isError).toBeTrue();
  expect(ctx.actions).toHaveLength(0);
  expect(ctx.drive.files.get(file.id)?.isTrashed).toBeFalse();
});

test.each([
  { title: 'a folder', input: { mimeType: 'application/vnd.google-apps.folder' } },
  { title: 'a shared drive', input: { driveID: 'drive-2' } },
  { title: 'a shared file', input: { isShared: true } },
  { title: 'another account’s file', input: { isOwned: false } },
  { title: 'a file in trash', input: { isTrashed: true } },
  { title: 'a file without permission to trash', input: { canTrash: false } },
])('it refuses $title before asking or queuing', async (row) => {
  const ctx = await setupTest();

  const file = ctx.drive.seed({ name: 'Seed trays', ...row.input });

  const reply = await ctx.request(file.id);

  expect(reply.isError).toBeTrue();
  expect(ctx.actions).toHaveLength(0);

  expect(ctx.drive.requests.map((line) => line.split('?')[0])).toStrictEqual([
    `GET /drive/v3/files/${file.id}`,
  ]);
});

test.each([
  { title: 'version', change: { version: '2' } },
  { title: 'name', change: { name: 'Seedlings' } },
  { title: 'owner', change: { isOwned: false } },
  { title: 'sharing', change: { isShared: true } },
  { title: 'trash capability', change: { canTrash: false } },
  { title: 'parent', change: { parentID: 'elsewhere' } },
  { title: 'MIME type', change: { mimeType: 'application/pdf' } },
  { title: 'folder type', change: { mimeType: 'application/vnd.google-apps.folder' } },
  { title: 'drive', change: { driveID: 'drive-2' } },
])('it sends no change after the $title changes while the call waits', async (row) => {
  const ctx = await setupTest();

  const file = ctx.drive.seed({ name: 'Bulbs' });

  const prepared = await ctx.prepare(file.id);

  const held = ctx.drive.files.get(file.id);

  invariant(held);

  ctx.drive.files.set(file.id, { ...held, ...row.change });

  const result = await prepared.run();

  expect(result.kind).toBe('refused');
  expect(ctx.drive.requests.some((line) => line.startsWith('PATCH'))).toBeFalse();
  expect(ctx.drive.files.get(file.id)?.isTrashed).toBeFalse();
});

test.each([
  'shared',
  'ownedByMe',
  'version',
  'capabilities',
  'spaces',
  'parents',
  'trashed',
  'mimeType',
])('it treats missing %s as unknown before an approval and at execution', async (field) => {
  const ctx = await setupTest();

  const file = ctx.drive.seed({ name: 'Cuttings' });

  const body = JSON.stringify(
    Object.fromEntries(
      Object.entries({
        id: file.id,
        name: 'Cuttings',
        mimeType: 'text/plain',
        version: '1',
        parents: ['my-drive-root'],
        spaces: ['drive'],
        shared: false,
        ownedByMe: true,
        trashed: false,
        capabilities: { canTrash: true },
      }).filter(([key]) => key !== field),
    ),
  );

  const reply = {
    line: `GET /drive/v3/files/${file.id}?`,
    status: 200,
    body,
    headers: { 'content-type': 'application/json' },
  };

  ctx.drive.failures.push(reply);

  const refused = await ctx.request(file.id);

  expect(refused.isError).toBeTrue();
  expect(ctx.actions).toHaveLength(0);

  const prepared = await ctx.prepare(file.id);

  ctx.drive.failures.push(reply);

  const result = await prepared.run();

  expect(result.kind).toBe('refused');
  expect(ctx.drive.files.get(file.id)?.isTrashed).toBeFalse();
});

test('it reports an uncertain outcome if Drive does not confirm the right file', async () => {
  const ctx = await setupTest();

  const file = ctx.drive.seed({ name: 'Plant labels' });

  const prepared = await ctx.prepare(file.id);

  ctx.drive.failures.push({
    line: 'PATCH /drive/v3/files/',
    status: 200,
    body: '{"id":"other","trashed":true}',
    headers: { 'content-type': 'application/json' },
  });

  const result = await prepared.run();

  expect(result.kind).toBe('ambiguous');
});

test.each([
  { title: 'a top-level folder', parent: 'root', allowed: true },
  { title: 'a disconnected folder', parent: 'external', allowed: false },
  { title: 'a folder cycle', parent: 'inbox', allowed: false },
])('it checks the parent chain of a file in $title', async (row) => {
  const ctx = await setupTest();

  ctx.drive.seed({
    id: 'inbox',
    name: 'In progress',
    mimeType: 'application/vnd.google-apps.folder',
    parentID: row.parent,
  });

  const file = ctx.drive.seed({ name: 'Receipts', parentID: 'inbox' });

  await ctx.request(file.id);

  expect(ctx.actions.length === 1).toBe(row.allowed);
  expect(ctx.drive.files.get(file.id)?.isTrashed).toBeFalse();
});

test('it refuses a file when the parent chain no longer reaches My Drive', async () => {
  const ctx = await setupTest();

  const folder = ctx.drive.seed({
    name: 'In progress',
    mimeType: 'application/vnd.google-apps.folder',
  });

  const file = ctx.drive.seed({ name: 'Receipts', parentID: folder.id });

  const prepared = await ctx.prepare(file.id);

  const stored = ctx.drive.files.get(folder.id);

  invariant(stored);

  ctx.drive.files.set(folder.id, { ...stored, parentID: 'external' });

  const result = await prepared.run();

  expect(result.kind).toBe('refused');
  expect(ctx.drive.requests.some((line) => line.startsWith('PATCH'))).toBeFalse();
});

test('it retries a rate-limited read before a move and checks the version again', async () => {
  const ctx = await setupTest();

  const file = ctx.drive.seed({ name: 'Inventory' });

  const prepared = await ctx.prepare(file.id);

  ctx.drive.failures.push({
    line: `GET /drive/v3/files/${file.id}?`,
    status: 429,
    headers: { 'retry-after': '15' },
  });

  const pending = await prepared.run();

  expect(pending).toMatchObject({ kind: 'refused_retryable', retryAfterMs: 15_000 });

  const stored = ctx.drive.files.get(file.id);

  invariant(stored);

  stored.version = '51';

  const stale = await prepared.run();

  expect(stale.kind).toBe('refused');
  expect(stored.isTrashed).toBeFalse();
});

test('it retries a lost metadata read without treating the move as sent', async () => {
  const ctx = await setupTest();

  const file = ctx.drive.seed({ name: 'Inventory' });

  const prepared = await ctx.prepare(file.id);

  spyOn(ctx.context, 'fetch').mockRejectedValueOnce(new Error('offline'));

  const result = await prepared.run();

  expect(result.kind).toBe('refused_retryable');
  expect(ctx.drive.requests.some((line) => line.startsWith('PATCH'))).toBeFalse();
});
