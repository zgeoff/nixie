import { expect, test } from 'bun:test';
import { formatSetName } from './format-set-name.ts';
import { parseSetName } from './parse-set-name.ts';

test('#formatSetName gives a name that #parseSetName reads back', () => {
  const name = formatSetName(42);

  expect({ name, set: parseSetName(name) }).toStrictEqual({ name: '000000000042', set: 42 });
});

test.each(['42', '000000000042.partial', 'floor.json', 'restore-check', ''])(
  '#parseSetName reads no set from %p',
  (name) => {
    expect(parseSetName(name)).toBeNull();
  },
);
