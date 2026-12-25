import { expect, test } from 'bun:test';
import { parseTargets } from './parse-targets.ts';

test('it takes each machine once, in the order you typed them', () => {
  expect(parseTargets(' studio/default, attic/default\nstudio/default,, ')).toStrictEqual([
    'studio/default',
    'attic/default',
  ]);
});
