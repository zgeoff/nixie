import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedOwnerPhoto } from '@heynixie/connectors/test-utils';
import { writeRecords } from '@heynixie/log/records';
import { startLogIndex } from '@heynixie/memory';
import { buildMockToolContext } from '@heynixie/tools/test-utils';
import invariant from 'tiny-invariant';
import { startTestLog } from '../test-utils/start-test-log';
import { buildLogReaders } from './build-log-readers';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const dataDir = await mkdtemp(join(tmpdir(), 'nixie-log-readers-'));

  stack.defer(() => rm(dataDir, { recursive: true, force: true }));

  const log = await startTestLog(dataDir);

  stack.defer(() => log.writer.stop());

  const index = await startLogIndex({ log });

  stack.defer(() => index.stop());

  const readers = buildLogReaders(log, () => Promise.resolve(new Map()), index, 200);
  const readImage = readers.find((tool) => tool.name === 'log.read_image');

  invariant(readImage);

  return { log, readImage };
}

test('it shows only the region of an owner photo, enlarged to the long edge', async () => {
  const ctx = await setupTest();
  const photo = await seedOwnerPhoto(ctx.log, { thread: 'conversation', width: 80, height: 40 });

  const outcome = await ctx.readImage.run(
    {
      callID: 'call-1',
      tool: 'log.read_image',
      input: {
        eventID: String(photo),
        number: 1,
        region: { left: 0.75, top: 0, width: 0.25, height: 1 },
      },
      toolUseID: null,
    },
    buildMockToolContext(),
  );

  invariant(outcome.status === 'ok');

  const shown = outcome.images?.[0];

  invariant(shown);

  expect(outcome.result).toStrictEqual({
    eventID: String(photo),
    number: 1,
    mediaType: 'image/png',
  });

  await expect(new Bun.Image(shown.bytes).metadata()).resolves.toMatchObject({
    width: 100,
    height: 200,
  });
});

test('it says that an image cannot be cropped when its bytes are no picture', async () => {
  const ctx = await setupTest();

  const [photo] = await writeRecords(ctx.log, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      contentSource: 'owner',
      payload: { images: [{ mediaType: 'image/png' }] },
      erasable: { text: 'The pond in winter', spans: [] },
      attachments: [new TextEncoder().encode('no picture')],
    },
  ]);

  invariant(photo);

  const outcome = await ctx.readImage.run(
    {
      callID: 'call-1',
      tool: 'log.read_image',
      input: {
        eventID: String(photo.sequence),
        number: 1,
        region: { left: 0, top: 0, width: 0.5, height: 0.5 },
      },
      toolUseID: null,
    },
    buildMockToolContext(),
  );

  expect(outcome).toMatchObject({
    status: 'error',
    message: expect.stringContaining('This image cannot be cropped'),
  });
});
