import { expect, test } from 'bun:test';
import type { Binding } from '../types.ts';
import { createBindingWatch } from './create-binding-watch.ts';

function setupTest() {
  const outgoing = {
    url: new URL('https://shop.test/orders'),
    method: 'GET',
    headers: new Headers(),
  };

  const inQuery: Binding = {
    origins: ['https://shop.test'],
    methods: ['GET'],
    placement: { kind: 'query', name: 'key' },
  };

  const inHeader: Binding = {
    origins: ['https://shop.test'],
    methods: ['GET'],
    placement: { kind: 'header', header: 'x-shop-key' },
  };

  return { outgoing, inQuery, inHeader, watch: createBindingWatch(outgoing) };
}

test('it ends a request whose binding was taken away, though another one fits', () => {
  const ctx = setupTest();

  ctx.watch.pick({ sites: [ctx.inQuery, ctx.inHeader] }, { mayGoPlain: false }, ctx.outgoing);

  expect(ctx.watch.mayGoOn(ctx.inHeader)).toBe(false);
});

test('it lets a request go on when a binding that it did not use was taken away', () => {
  const ctx = setupTest();

  ctx.watch.pick({ sites: [ctx.inQuery, ctx.inHeader] }, { mayGoPlain: false }, ctx.outgoing);

  expect(ctx.watch.mayGoOn(ctx.inQuery)).toBe(true);
});

test('it picks by the sites that arrived after the request read its own', () => {
  const ctx = setupTest();

  ctx.watch.mayGoOn(ctx.inHeader);

  const picked = ctx.watch.pick(
    { sites: [ctx.inQuery, ctx.inHeader] },
    { mayGoPlain: false },
    ctx.outgoing,
  );

  expect(picked).toStrictEqual({ kind: 'fits', binding: ctx.inHeader });
});

test('it ends a request whose address nobody can read once the sites change', () => {
  const ctx = setupTest();

  expect(createBindingWatch(null).mayGoOn(ctx.inQuery)).toBe(false);
});
