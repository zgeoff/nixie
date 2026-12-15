import { expect, test } from 'bun:test';
import type { BodyFieldReader } from '@heynixie/api';
import { seedCodeRunFiles } from '@heynixie/connectors/test-utils';
import { startTestMemory } from '@heynixie/memory/test-utils';
import { loadDeploymentConfig } from '../deployment/load-deployment-config';
import { collectContributions } from '../feature/collect-contributions';
import { listFeaturesOn } from '../feature/list-features-on';
import { bodyFieldReader } from '../server/body-field-reader';
import { writeBootFiles } from '../test-utils/write-boot-files';
import { buildMailContributions } from './build-mail-contributions';

async function setupTest() {
  const memory = await startTestMemory();

  const configured = bodyFieldReader.collect(
    buildMailContributions({ wake_rules: { window: 900_000, reply_expiry: 604_800_000 } }),
  );

  return {
    memory,
    readFields: async (
      request: Parameters<BodyFieldReader>[1],
      readers: readonly BodyFieldReader[] = configured,
    ) => {
      for (const readFields of readers) {
        const result = await readFields(memory.log, request, 'UTC');

        if (result.status === 'fields') {
          return result;
        }
      }

      return { status: 'none' };
    },
  };
}

test('it shows the reply rule that a send with no reply wake sets, from the deployment default', async () => {
  const ctx = await setupTest();

  const fields = await ctx.readFields({
    tool: 'mail.send',
    thread: 'conversation',
    input: { to: ['hello@library.example.org'], subject: 'A question', text: 'Hello.' },
    callSequence: 1,
  });

  expect(fields).toStrictEqual({ status: 'fields', fields: { replyWake: '7d, the default' } });
});

test('it adds no field to a tool that is not a mail send', async () => {
  const ctx = await setupTest();

  const fields = await ctx.readFields({
    tool: 'other.tool',
    thread: 'conversation',
    input: {},
    callSequence: 1,
  });

  expect(fields).toStrictEqual({ status: 'none' });
});

test('it lists each file of a mail send by name and size on the card', async () => {
  const ctx = await setupTest();

  const seeded = await seedCodeRunFiles(ctx.memory.log, {
    thread: 'conversation',
    writes: { 'out/plan.txt': 'The plan.' },
  });

  const fields = await ctx.readFields({
    tool: 'mail.send',
    thread: 'conversation',
    input: {
      to: ['hello@library.example.org'],
      subject: 'Plan',
      text: 'See the plan.',
      files: seeded.files.map((file) => file.file),
      replyWake: '2d',
    },
    callSequence: 1,
  });

  expect(fields).toStrictEqual({
    status: 'fields',
    fields: { replyWake: '2d', files: 'plan.txt (9 B)' },
  });
});

test('it adds no field to a mail send while the mail section is absent', async () => {
  const ctx = await setupTest();

  const files = await writeBootFiles(ctx.memory.log.writer.dataDir, 'http://127.0.0.1:9', {
    config: [],
    secrets: [],
  });

  const config = await loadDeploymentConfig(files.configPath);

  const disabled = bodyFieldReader.collect(
    collectContributions(listFeaturesOn(config), config, () => []),
  );

  const fields = await ctx.readFields(
    {
      tool: 'mail.send',
      thread: 'conversation',
      input: { to: ['hello@library.example.org'], subject: 'A question', text: 'Hello.' },
      callSequence: 1,
    },
    disabled,
  );

  expect(fields).toStrictEqual({ status: 'none' });
});
