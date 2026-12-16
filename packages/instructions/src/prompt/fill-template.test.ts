import { expect, test } from 'bun:test';
import { fillTemplate } from './fill-template.ts';

test('it fills each path with its value, with or without spaces inside the braces', () => {
  expect(
    fillTemplate(
      '{{ a }} and {{b}}',
      new Map([
        ['a', 'one'],
        ['b', 'two'],
      ]),
    ),
  ).toBe('one and two');
});

test('it leaves the braces inside a value unfilled', () => {
  expect(
    fillTemplate(
      '{{ a }}',
      new Map([
        ['a', '{{ b }}'],
        ['b', 'two'],
      ]),
    ),
  ).toBe('{{ b }}');
});

test('it throws for a path that the prompt does not accept', () => {
  expect(() => fillTemplate('{{ c }}', new Map([['a', 'one']]))).toThrowWithMessage(
    Error,
    'Invariant failed: the prompt accepts no path "c"',
  );
});
