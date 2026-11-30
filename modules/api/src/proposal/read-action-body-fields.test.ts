import { expect, onTestFinished, test } from 'bun:test';
import { startTestMemory } from '@heynixie/memory/test-utils';
import { bodyFieldReaders } from '../utils/body-field-readers';
import { readActionBodyFields } from './read-action-body-fields';

test('it asks each reader on the list in turn and answers the first card that one gives', async () => {
  const memory = await startTestMemory();

  bodyFieldReaders.set([
    (_log, request) => {
      if (request.tool === 'first.tool') {
        return Promise.resolve({ status: 'fields', fields: { from: 'first' } });
      }

      return Promise.resolve({ status: 'none' });
    },
    (_log, request) => {
      if (request.tool === 'second.tool') {
        return Promise.resolve({ status: 'fields', fields: { from: 'second' } });
      }

      return Promise.resolve({ status: 'none' });
    },
  ]);

  onTestFinished(() => {
    bodyFieldReaders.set([]);
  });

  const fields = await readActionBodyFields(
    memory.log,
    { tool: 'second.tool', thread: 'conversation', input: {}, callSequence: 1 },
    'UTC',
  );

  expect(fields).toStrictEqual({ status: 'fields', fields: { from: 'second' } });
});

test('it asks every reader on the list about a tool and adds no field when none owns it', async () => {
  const memory = await startTestMemory();

  const asked: string[] = [];

  bodyFieldReaders.set([
    (_log, request) => {
      asked.push(`first:${request.tool}`);

      return Promise.resolve({ status: 'none' });
    },
    (_log, request) => {
      asked.push(`second:${request.tool}`);

      return Promise.resolve({ status: 'none' });
    },
  ]);

  onTestFinished(() => {
    bodyFieldReaders.set([]);
  });

  const fields = await readActionBodyFields(
    memory.log,
    { tool: 'other.tool', thread: 'conversation', input: {}, callSequence: 1 },
    'UTC',
  );

  expect([fields, asked]).toStrictEqual([
    { status: 'none' },
    ['first:other.tool', 'second:other.tool'],
  ]);
});
