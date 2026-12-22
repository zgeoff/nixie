import { expect, test } from 'bun:test';
import { listCodeFiles, readCodeFileBytes, readCodeFileEntry } from '@heynixie/connectors/code';
import { seedCodeRunFiles, seedImage } from '@heynixie/connectors/test-utils';
import { clientHeaderName } from '@heynixie/contract';
import type { LogTables } from '@heynixie/log/records';
import { removeRecordKey } from '@heynixie/log/records';
import { seedDefinitionTask, seedEndedDefinitionRun } from '@heynixie/tasks/test-utils';
import invariant from 'tiny-invariant';
import { buildTestClient } from '../test-utils/build-test-client';
import { createDeviceSession } from '../test-utils/create-device-session';
import { startTestAPI } from '../test-utils/start-test-api';

async function setupTest() {
  const api = await startTestAPI(undefined, {
    extend: (base) => ({
      files: {
        readEntry: (fileID) => readCodeFileEntry(base.log, fileID),
        readBytes: (row) => readCodeFileBytes(base.log, row),
        list: (options) => listCodeFiles(base.log, options),
      },
    }),
  });

  const laptop = await createDeviceSession(api.context, 'laptop');

  return {
    ...api,
    token: laptop.token,
    client: buildTestClient(api.url, laptop.token),

    // an API whose server holds no stored files
    startBareClient: async () => {
      const bare = await startTestAPI();
      const tablet = await createDeviceSession(bare.context, 'tablet');

      return { log: bare.context.log, client: buildTestClient(bare.url, tablet.token) };
    },
  };
}

test('#files.read returns the bytes of a file with its name and image type', async () => {
  const ctx = await setupTest();

  const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

  const seeded = await seedCodeRunFiles(ctx.context.log, {
    thread: 'conversation',
    writes: { 'out/charts/revenue.png': pngHeader },
  });

  const file = await ctx.client.files.read({ file: seeded.files[0]?.file ?? '' });
  const buffer = await file.arrayBuffer();

  const bytes = new Uint8Array(buffer);

  expect({ name: file.name, type: file.type, bytes }).toStrictEqual({
    name: 'revenue.png',
    type: 'image/png',
    bytes: pngHeader,
  });
});

test('#files.read serves a stored image by its short ID', async () => {
  const ctx = await setupTest();

  const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]);

  await seedImage(ctx.context.log, { image: 'im4k9q2x7a', source: 'draw', bytes });

  const file = await ctx.client.files.read({ file: 'im4k9q2x7a' });
  const buffer = await file.arrayBuffer();

  expect({ name: file.name, type: file.type, bytes: new Uint8Array(buffer) }).toStrictEqual({
    name: 'im4k9q2x7a.png',
    type: 'image/png',
    bytes,
  });
});

test('#files.read answers FILE_FORGOTTEN for an image whose record a forget removed', async () => {
  const ctx = await setupTest();

  const seeded = await seedImage(ctx.context.log, {
    image: 'im4k9q2x7a',
    source: 'draw',
    bytes: new Uint8Array(4),
  });

  const row = await ctx.context.log.writer.db
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select('key_id')
    .where('sequence', '=', seeded.sequence)
    .executeTakeFirst();

  invariant(typeof row?.key_id === 'string');

  await removeRecordKey(ctx.context.log, row.key_id);

  const refused = ctx.client.files.read({ file: 'im4k9q2x7a' });

  await refused.catch(() => {});

  await expect(refused).rejects.toMatchObject({ code: 'FILE_FORGOTTEN' });
});

test('#files.read serves a file of another thread to the owner', async () => {
  const ctx = await setupTest();

  const seeded = await seedCodeRunFiles(ctx.context.log, {
    thread: 'task-7',
    writes: { 'out/orders.csv': 'a,b\n' },
  });

  const file = await ctx.client.files.read({ file: seeded.files[0]?.file ?? '' });
  const text = await file.text();

  expect(text).toBe('a,b\n');
});

test('#files.read serves a type that is not an image as application/octet-stream', async () => {
  const ctx = await setupTest();

  const seeded = await seedCodeRunFiles(ctx.context.log, {
    thread: 'conversation',
    writes: { 'out/page.html': '<script>alert(1)</script>' },
  });

  const response = await fetch(`${ctx.url}/rpc/files/read`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${ctx.token}`,
      [clientHeaderName]: 'test',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ json: { file: seeded.files[0]?.file } }),
  });

  expect({
    status: response.status,
    type: response.headers.get('content-type'),
    disposition: response.headers.get('content-disposition'),
  }).toStrictEqual({
    status: 200,
    type: 'application/octet-stream',
    disposition: expect.stringContaining('filename="page.html"'),
  });
});

test('#files.read answers FILE_NOT_FOUND for an unknown ID', async () => {
  const ctx = await setupTest();

  const refused = ctx.client.files.read({ file: 'zzzzzzzzzz' });

  await refused.catch(() => {});

  await expect(refused).rejects.toMatchObject({
    code: 'FILE_NOT_FOUND',
  });
});

test('#files.read answers FILE_NOT_FOUND for a file ID where the server holds no stored files', async () => {
  const ctx = await setupTest();
  const bare = await ctx.startBareClient();

  const seeded = await seedCodeRunFiles(bare.log, {
    thread: 'conversation',
    writes: { 'out/orders.csv': 'a,b\n' },
  });

  const refused = bare.client.files.read({ file: seeded.files[0]?.file ?? '' });

  await refused.catch(() => {});

  await expect(refused).rejects.toMatchObject({
    code: 'FILE_NOT_FOUND',
  });
});

test('#files.list returns no file where the server holds no stored files', async () => {
  const ctx = await setupTest();
  const bare = await ctx.startBareClient();

  await seedCodeRunFiles(bare.log, {
    thread: 'conversation',
    writes: { 'out/orders.csv': 'a,b\n' },
  });

  const listed = await bare.client.files.list({});

  expect(listed).toStrictEqual({ files: [], nextCursor: null });
});

test('#files.read answers FILE_FORGOTTEN after a forget of the run record', async () => {
  const ctx = await setupTest();

  const seeded = await seedCodeRunFiles(ctx.context.log, {
    thread: 'conversation',
    writes: { 'out/orders.csv': 'a,b\n' },
  });

  const row = await ctx.context.log.writer.db
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select('key_id')
    .where('sequence', '=', seeded.resultSequence)
    .executeTakeFirst();

  invariant(typeof row?.key_id === 'string');

  await removeRecordKey(ctx.context.log, row.key_id);

  const refused = ctx.client.files.read({ file: seeded.files[0]?.file ?? '' });

  await refused.catch(() => {});

  await expect(refused).rejects.toMatchObject({
    code: 'FILE_FORGOTTEN',
  });
});

test('#files.read refuses a call with no session', async () => {
  const ctx = await setupTest();

  const client = buildTestClient(ctx.url);
  const refused = client.files.read({ file: 'zzzzzzzzzz' });

  await refused.catch(() => {});

  await expect(refused).rejects.toMatchObject({
    code: 'UNAUTHORIZED',
  });
});

test('#files.list returns the files of the conversation and of a task, newest first, with the task name', async () => {
  const ctx = await setupTest();

  await seedCodeRunFiles(ctx.context.log, {
    thread: 'conversation',
    writes: { 'out/orders.csv': 'a,b\n' },
  });

  await seedCodeRunFiles(ctx.context.log, {
    thread: 'task-7',
    writes: { 'out/totals.csv': 'c\n' },
  });

  const listed = await ctx.client.files.list({});

  expect({
    files: listed.files.map((file) => [file.name, file.taskID, file.taskName, file.isSent]),
    nextCursor: listed.nextCursor,
  }).toStrictEqual({
    files: [
      ['totals.csv', 'task-7', 'task-7', false],
      ['orders.csv', null, null, false],
    ],
    nextCursor: null,
  });
});

test('#files.list lists only images with the image filter', async () => {
  const ctx = await setupTest();

  const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

  await seedCodeRunFiles(ctx.context.log, {
    thread: 'conversation',
    writes: { 'out/chart.png': pngHeader, 'out/orders.csv': 'a,b\n' },
  });

  const listed = await ctx.client.files.list({ kind: 'image' });

  expect(listed.files.map((file) => file.name)).toStrictEqual(['chart.png']);
});

test('#files.list names the task of a definition that left force', async () => {
  const ctx = await setupTest();

  const taskID = await seedDefinitionTask(ctx, {
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
    version: { name: 'Water the tomatoes' },
  });

  await seedEndedDefinitionRun(ctx.context, {
    taskID,
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
  });

  await seedDefinitionTask(ctx, { definitionID: 'water-the-tomatoes', definitionHash: null });

  await seedCodeRunFiles(ctx.context.log, {
    thread: taskID,
    writes: { 'out/beds.csv': 'a\n' },
  });

  const listed = await ctx.client.files.list({});

  expect(listed.files.map((file) => [file.name, file.taskID, file.taskName])).toStrictEqual([
    ['beds.csv', taskID, 'Water the tomatoes'],
  ]);
});
