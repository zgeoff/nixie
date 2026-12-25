import { expect, test } from 'bun:test';
import { collectHeldToo } from './collect-held-too.ts';

test.each([
  {
    case: 'a hold that matched notebook.find',
    matched: ['notebook.find'],
    effectsOnly: null,
    expected: {
      operations: ['notebook.list'],
      attention: [
        "v1's notebook.find listed notes without a query, so the rule holds notebook.list too",
      ],
    },
  },
  {
    case: 'a hold that matched notebook.list already',
    matched: ['notebook.find', 'notebook.list'],
    effectsOnly: null,
    expected: { operations: [], attention: [] },
  },
  {
    case: 'an effects-only hold on memory writes',
    matched: ['memory.remember'],
    effectsOnly: ['memory_write'],
    expected: {
      operations: ['memory.restore'],
      attention: [
        'v2 can restore a retired memory and unlink a memory from a moment, though no v1 tool could, so the rule holds memory.restore too',
      ],
    },
  },
  {
    case: 'a hold that names memory tools beside memory writes',
    matched: ['memory.remember'],
    effectsOnly: null,
    expected: { operations: [], attention: [] },
  },
])('it collects what $case holds besides its matches', (row) => {
  const installed = new Map([
    ['notebook.list', []],
    ['memory.restore', []],
  ]);

  expect(collectHeldToo(row.matched, row.effectsOnly, installed)).toStrictEqual(row.expected);
});

test('it collects nothing for an operation the distribution leaves out', () => {
  expect(collectHeldToo(['notebook.find'], null, new Map())).toStrictEqual({
    operations: [],
    attention: [],
  });
});

test('it holds a move to another topic too for a hold on an edit', () => {
  const installed = new Map([['memory.move-topic', []]]);

  expect(collectHeldToo(['memory.edit'], null, installed)).toStrictEqual({
    operations: ['memory.move-topic'],
    attention: [
      'v1 judged a move to another topic by a rule on memory.edit too, so the rule holds memory.move-topic too',
    ],
  });
});
