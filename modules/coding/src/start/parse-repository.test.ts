import { expect, test } from 'bun:test';
import { parseRepository } from './parse-repository.ts';

test.each([
  'https://Code.Example/garden/gate.git',
  'ssh://git@code.example:2222/garden/gate.git',
  'git@code.example:garden/gate.git',
])('it finds the host in %s', (url) => {
  expect(parseRepository(url)).toStrictEqual({ kind: 'parsed', host: 'code.example' });
});

test.each([
  'http://code.example/gate.git',
  '/srv/gate.git',
  'file:///srv/gate.git',
  'https://',
  'gate',
])('it takes no repository at %s', (url) => {
  expect(parseRepository(url)).toStrictEqual({ kind: 'invalid' });
});
