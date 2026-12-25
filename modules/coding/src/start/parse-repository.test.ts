import { expect, test } from 'bun:test';
import { parseRepository } from './parse-repository.ts';

test.each([
  'https://Code.Example/garden/gate.git',
  'ssh://git@code.example:2222/garden/gate.git',
  'git@code.example:garden/gate.git',
  'https://code.example./garden/gate.git',
])('it finds the host in %s', (url) => {
  expect(parseRepository(url)).toStrictEqual({ kind: 'parsed', host: 'code.example' });
});

test.each([
  'http://code.example/gate.git',
  '/srv/gate.git',
  'file:///srv/gate.git',
  'https://',
  'gate',
  'ssh://git@code.example/x@[other.example]/gate.git',
  'ssh://git@code.example/x%40%5Bother.example%5D/gate.git',
  'git@code.example:x@[other.example]:gate.git',
  'ssh://git%40other.example%2F@code.example/gate.git',
  String.raw`https://code.example\@other.example/gate.git`,
  'ssh://code.example#@other.example/gate.git',
  'ssh://-oOption@code.example:x/gate.git',
])('it takes no repository at %s', (url) => {
  expect(parseRepository(url)).toStrictEqual({ kind: 'invalid' });
});

test('it keeps the www of a host, because a rule names the host as it is written', () => {
  expect(parseRepository('https://www.code.example/gate.git')).toStrictEqual({
    kind: 'parsed',
    host: 'www.code.example',
  });
});
