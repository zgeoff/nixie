import { expect, test } from 'bun:test';
import { parseRepository } from './parse-repository.ts';

test.each([
  'https://Code.Example/garden/gate.git',
  'ssh://git@code.example:2222/garden/gate.git',
  'git@code.example:garden/gate.git',
  'https://code.example./garden/gate.git',
  'https://robin@code.example/garden/gate.git',
  'https://code.example/~robin/gate+hinge_2.git',
  'ssh://code.example/garden/gate.git',
  'robin.ash-1@code.example:~/gate.git',
  'https://code.example',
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
  '-oOption@code.example:gate.git',
  'ssh://-oOption/gate.git',
  'git@-oOption:gate.git',
  'https://robin:pear@code.example/gate.git',
  'https://code.example/gate%2ehinge.git',
  'https://code.example/gate.git?ref=main',
  'ssh://git@code.example/x@other.example/gate.git',
  'ssh://git@[::1]/gate.git',
  'ssh://git@code.example:/gate.git',
  'ssh://git@code.example:22:23/gate.git',
  'https://cödé.example/gate.git',
  'https://code.example/gate.git\n',
  'git@code.example:garden gate.git',
  'ssh://git@bloc\u{212A}ed.example/gate.git',
  'http\u{17F}://code.example/gate.git',
  'ssh://git@code.example:70000/gate.git',
  'ssh://git@0x/gate.git',
  'git@1.0x:gate.git',
  'https://0x.1/gate.git',
])('it takes no repository at %s', (url) => {
  expect(parseRepository(url)).toStrictEqual({ kind: 'invalid' });
});

test('it gives a host of numbers as the IP address that it means', () => {
  expect(parseRepository('git@2130706433:gate.git')).toStrictEqual({
    kind: 'parsed',
    host: '127.0.0.1',
  });
});

test('it keeps the www of a host, because a rule names the host as it is written', () => {
  expect(parseRepository('https://www.code.example/gate.git')).toStrictEqual({
    kind: 'parsed',
    host: 'www.code.example',
  });
});
