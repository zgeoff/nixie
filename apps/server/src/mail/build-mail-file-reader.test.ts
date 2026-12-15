import { expect, onTestFinished, test } from 'bun:test';
import { bodyFieldReaders } from '@heynixie/api';
import { seedCodeRunFiles } from '@heynixie/connectors/test-utils';
import { startTestMemory } from '@heynixie/memory/test-utils';
import { fillBodyFieldReaders } from '../feature/fill-body-field-readers';

async function setupTest() {
  const memory = await startTestMemory();

  fillBodyFieldReaders({ mail: {}, wake_rules: { reply_expiry: 604_800_000 } }, []);

  onTestFinished(() => {
    bodyFieldReaders.set([]);
  });

  return {
    memory,
    readFields: async (
      request: Parameters<ReturnType<typeof bodyFieldReaders.list>[number]>[1],
    ) => {
      for (const readFields of bodyFieldReaders.list()) {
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

  fillBodyFieldReaders({ wake_rules: { reply_expiry: 604_800_000 } }, []);

  const fields = await ctx.readFields({
    tool: 'mail.send',
    thread: 'conversation',
    input: { to: ['hello@library.example.org'], subject: 'A question', text: 'Hello.' },
    callSequence: 1,
  });

  expect(fields).toStrictEqual({ status: 'none' });
});
