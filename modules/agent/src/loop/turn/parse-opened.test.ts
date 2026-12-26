import { expect, test } from 'bun:test';
import { parseOpened } from './parse-opened.ts';

test('it reads words that do not fit their kind as damaged, and names the field', () => {
  const words = parseOpened('agent.compacted', { kind: 'present', payload: { summary: 7 } });

  expect(words).toStrictEqual({
    kind: 'damaged',
    detail: 'agent.compacted has no usable summary',
  });
});

test('it leaves a record whose words were erased as it is', () => {
  expect(parseOpened('agent.compacted', { kind: 'erased' })).toStrictEqual({ kind: 'erased' });
});
