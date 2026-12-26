import { expect, test } from 'bun:test';
import { parseMandateInput } from './parse-mandate-input.ts';

test("it reads today's shape, and drops a field it does not know", () => {
  const input = parseMandateInput({
    kind: 'present',
    value: {
      title: 'Bed notes',
      rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
      until: Date.parse('2031-03-03T05:00:00Z'),

      // what an earlier proposal gave its end in
      expires: '2031-03-03T05:00:00+00:00',
    },
  });

  expect(input).toStrictEqual({
    title: 'Bed notes',
    rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
    until: Date.parse('2031-03-03T05:00:00Z'),
  });
});

test.each([
  ['an input that a forget erased', { kind: 'erased' } as const],
  ['a damaged input', { kind: 'damaged', detail: 'the seal does not open' } as const],
  [
    'a proposal with no title',
    {
      kind: 'present',
      value: { rules: [{ ruling: 'allow', effects: ['notebook.write'] }] },
    } as const,
  ],
  [
    'a proposal whose rule has a field it does not know, which may have narrowed the rule',
    {
      kind: 'present',
      value: {
        title: 'Bed notes',
        rules: [{ ruling: 'allow', effects: ['notebook.write'], onlyFrom: ['the greenhouse'] }],
      },
    } as const,
  ],
])('it reads %s as null', (_, input) => {
  expect(parseMandateInput(input)).toBeNull();
});
