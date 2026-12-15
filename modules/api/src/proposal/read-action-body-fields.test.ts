import { expect, test } from 'bun:test';
import { startTestMemory } from '@heynixie/memory/test-utils';
import type { BodyFieldReader } from '../types';
import { readActionBodyFields } from './read-action-body-fields';

async function setupTest() {
  const memory = await startTestMemory();

  return { log: memory.log };
}

test('it asks each reader on the list in turn and answers the first card that one gives', async () => {
  const ctx = await setupTest();

  const readers: readonly BodyFieldReader[] = [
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
  ];

  const fields = await readActionBodyFields(
    ctx.log,
    { tool: 'second.tool', thread: 'conversation', input: {}, callSequence: 1 },
    'UTC',
    readers,
  );

  expect(fields).toStrictEqual({ status: 'fields', fields: { from: 'second' } });
});

test('it asks every reader on the list about a tool and adds no field when none owns it', async () => {
  const ctx = await setupTest();

  const asked: string[] = [];

  const readers: readonly BodyFieldReader[] = [
    (_log, request) => {
      asked.push(`first:${request.tool}`);

      return Promise.resolve({ status: 'none' });
    },
    (_log, request) => {
      asked.push(`second:${request.tool}`);

      return Promise.resolve({ status: 'none' });
    },
  ];

  const fields = await readActionBodyFields(
    ctx.log,
    { tool: 'other.tool', thread: 'conversation', input: {}, callSequence: 1 },
    'UTC',
    readers,
  );

  expect([fields, asked]).toStrictEqual([
    { status: 'none' },
    ['first:other.tool', 'second:other.tool'],
  ]);
});
