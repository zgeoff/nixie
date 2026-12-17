import { expect, test } from 'bun:test';
import { collectOperationArguments } from './collect-operation-arguments.ts';

test('it lists each argument path an operation takes, through nested objects and unions, and not into lists', () => {
  const schema = {
    type: 'object',
    properties: {
      text: { type: 'string' },
      image: { type: 'object', properties: { file: { type: 'string' } } },
      until: { anyOf: [{ type: 'integer' }, { type: 'null' }] },
      from: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' } } } },
    },
    anyOf: [{ properties: { topic: { type: 'string' } } }],
  };

  const taken = collectOperationArguments([
    { operations: { 'memory.remember': { input: { toJSONSchema: () => schema } } } },
  ]);

  expect([...(taken.get('memory.remember') ?? [])].toSorted()).toStrictEqual([
    'from',
    'image',
    'image.file',
    'text',
    'topic',
    'until',
  ]);
});
