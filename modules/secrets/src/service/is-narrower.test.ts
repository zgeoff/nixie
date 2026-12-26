import { expect, test } from 'bun:test';
import type { Binding } from '../types.ts';
import { isNarrower } from './is-narrower.ts';

function setupTest() {
  const before: Binding = {
    origins: ['https://mail.test', 'https://files.test'],
    hostSuffixes: ['.api.mail.test'],
    paths: ['/v1/', '/v2/'],
    methods: ['GET', 'POST'],
    placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
  };

  return { before };
}

test.each<{ name: string; change: Partial<Binding> }>([
  { name: 'the same sites', change: {} },
  { name: 'a site less', change: { origins: ['https://mail.test'] } },
  { name: 'no suffix', change: { hostSuffixes: [] } },
  { name: 'a path less', change: { paths: ['/v1/'] } },
  { name: 'a method less', change: { methods: ['GET'] } },
])('it says that $name is narrower', (row) => {
  const ctx = setupTest();

  expect(isNarrower({ ...ctx.before, ...row.change }, ctx.before)).toBe(true);
});

test.each<{ name: string; change: Partial<Binding> }>([
  { name: 'another site', change: { origins: ['https://mail.test', 'https://shop.test'] } },
  { name: 'another suffix', change: { hostSuffixes: ['.files.mail.test'] } },
  { name: 'another path', change: { paths: ['/v3/'] } },
  { name: 'another method', change: { methods: ['DELETE'] } },
  { name: 'another placement', change: { placement: { kind: 'query', name: 'key' } } },
])('it says that $name is wider', (row) => {
  const ctx = setupTest();

  expect(isNarrower({ ...ctx.before, ...row.change }, ctx.before)).toBe(false);
});

test('it says that every path is wider than some', () => {
  const ctx = setupTest();
  const { paths: _paths, ...everyPath } = ctx.before;

  expect(isNarrower(everyPath, ctx.before)).toBe(false);
});
