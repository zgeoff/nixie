import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { logProjections, writeRecords } from '@heynixie/log/records';
import { startTestWriter } from '@heynixie/log/test-utils';
import { readTestRecords } from './read-test-records';

async function setupTest() {
  const dataDir = await mkdtemp(join(tmpdir(), 'nixie-records-'));

  onTestFinished(() => rm(dataDir, { recursive: true, force: true }));

  const raw = crypto.getRandomValues(new Uint8Array(32));

  const deploymentKey = await crypto.subtle.importKey('raw', raw, 'AES-KW', false, [
    'wrapKey',
    'unwrapKey',
  ]);

  return { dataDir, deploymentKey, keyBase64: Buffer.from(raw).toString('base64') };
}

test('it reads every record with its erasable fields decrypted', async () => {
  const ctx = await setupTest();
  const writer = await startTestWriter({ dataDir: ctx.dataDir });

  onTestFinished(() => writer.stop());

  await writeRecords({ writer, deploymentKey: ctx.deploymentKey, projections: logProjections }, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      erasable: { text: 'Hi.' },
    },
  ]);

  await writer.stop();

  const records = await readTestRecords(ctx.dataDir, ctx.keyBase64);

  expect(records).toMatchObject([
    {
      kind: 'owner_message',
      erasable: { status: 'readable', fields: { text: 'Hi.' } },
      attachments: { status: 'none' },
    },
  ]);
});

test('it reads the records past the first page of the log', async () => {
  const ctx = await setupTest();
  const writer = await startTestWriter({ dataDir: ctx.dataDir });

  onTestFinished(() => writer.stop());

  await writeRecords(
    { writer, deploymentKey: ctx.deploymentKey, projections: logProjections },
    Array.from({ length: 250 }, (_, index) => ({
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      erasable: { text: `Water bed ${index + 1}.` },
    })),
  );

  await writer.stop();

  const records = await readTestRecords(ctx.dataDir, ctx.keyBase64);

  expect({ count: records.length, last: records.at(-1)?.erasable }).toStrictEqual({
    count: 250,
    last: { status: 'readable', fields: { text: 'Water bed 250.' } },
  });
});

test('it reads the attachments of a record decrypted', async () => {
  const ctx = await setupTest();
  const writer = await startTestWriter({ dataDir: ctx.dataDir });

  onTestFinished(() => writer.stop());

  await writeRecords({ writer, deploymentKey: ctx.deploymentKey, projections: logProjections }, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      erasable: { text: 'The shed plan.' },
      attachments: [new TextEncoder().encode('plan-of-the-shed')],
    },
  ]);

  await writer.stop();

  const records = await readTestRecords(ctx.dataDir, ctx.keyBase64);

  expect(records.map((record) => record.attachments)).toStrictEqual([
    { status: 'readable', attachments: [new TextEncoder().encode('plan-of-the-shed')] },
  ]);
});
