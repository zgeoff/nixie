import { expect, test } from 'bun:test';
import type { Binding } from '../types.ts';
import { findBindingRefusal } from './find-binding-refusal.ts';

function setupTest() {
  const binding: Binding = {
    origins: ['https://seeds.test'],
    paths: ['/v1'],
    methods: ['GET', 'POST'],
    placement: { kind: 'header', header: 'x-seed-key' },
  };

  return { binding };
}

test.each([
  ['GET', 'https://seeds.test/v1/packets'],
  ['POST', 'https://seeds.test/v1'],
  ['GET', 'https://seeds.test/v1/'],
])('it allows a %s request to %s', (method, url) => {
  const ctx = setupTest();

  expect(
    findBindingRefusal(ctx.binding, { url: new URL(url), method, headers: new Headers() }),
  ).toBeNull();
});

test.each([
  [
    'another origin',
    'https://elsewhere.test/v1/packets',
    "to https://elsewhere.test/v1/packets, outside the binding's origins and paths",
  ],
  [
    'plain http',
    'http://seeds.test/v1/packets',
    "to http://seeds.test/v1/packets, outside the binding's origins and paths",
  ],
  [
    'another port',
    'https://seeds.test:8443/v1/packets',
    "to https://seeds.test:8443/v1/packets, outside the binding's origins and paths",
  ],
  [
    'another path',
    'https://seeds.test/v2/packets',
    "to https://seeds.test/v2/packets, outside the binding's origins and paths",
  ],
  [
    'a path that only starts alike',
    'https://seeds.test/v10/packets',
    "to https://seeds.test/v10/packets, outside the binding's origins and paths",
  ],
  [
    'a user name',
    'https://gardener@seeds.test/v1/packets',
    'whose URL holds a user name or password',
  ],
])('it refuses %s', (_name, url, reason) => {
  const ctx = setupTest();

  expect(
    findBindingRefusal(ctx.binding, { url: new URL(url), method: 'GET', headers: new Headers() }),
  ).toBe(`the bound fetch refused a request ${reason}`);
});

test('it refuses a method the binding leaves out', () => {
  const ctx = setupTest();

  expect(
    findBindingRefusal(ctx.binding, {
      url: new URL('https://seeds.test/v1/packets'),
      method: 'DELETE',
      headers: new Headers(),
    }),
  ).toBe(
    'the bound fetch refused a DELETE request to https://seeds.test/v1/packets, a method the binding leaves out',
  );
});

test('it allows any path when the binding names none', () => {
  const ctx = setupTest();

  const binding: Binding = {
    origins: ctx.binding.origins,
    methods: ctx.binding.methods,
    placement: ctx.binding.placement,
  };

  expect(
    findBindingRefusal(binding, {
      url: new URL('https://seeds.test/any/where'),
      method: 'GET',
      headers: new Headers(),
    }),
  ).toBeNull();
});

test.each(['Authorization', 'Proxy-Authorization', 'Cookie', 'X-Seed-Key'])(
  'it refuses a request that sets the %s header itself',
  (header) => {
    const ctx = setupTest();

    expect(
      findBindingRefusal(ctx.binding, {
        url: new URL('https://seeds.test/v1/packets'),
        method: 'GET',
        headers: new Headers({ [header]: 'mine' }),
      }),
    ).toBe(
      `the bound fetch refused a request that sets the ${header.toLowerCase()} header, which only nixie sets`,
    );
  },
);

test('it refuses a request that sets the query parameter the secret goes in', () => {
  const ctx = setupTest();
  const binding: Binding = { ...ctx.binding, placement: { kind: 'query', name: 'key' } };

  expect(
    findBindingRefusal(binding, {
      url: new URL('https://seeds.test/v1/packets?key=mine'),
      method: 'GET',
      headers: new Headers(),
    }),
  ).toBe(
    'the bound fetch refused a request that sets the key query parameter, which only nixie sets',
  );
});

test('it allows the stand-in header to carry the stand-in, authorization included', () => {
  const ctx = setupTest();

  const binding: Binding = {
    ...ctx.binding,
    placement: { kind: 'stand-in', header: 'Authorization', standIn: 'STAND-IN', scheme: 'bearer' },
  };

  expect(
    findBindingRefusal(binding, {
      url: new URL('https://seeds.test/v1/packets'),
      method: 'POST',
      headers: new Headers({ authorization: 'Bearer prefix-STAND-IN' }),
    }),
  ).toBeNull();
});

test('it refuses a stand-in placement whose header lacks the stand-in', () => {
  const ctx = setupTest();

  const binding: Binding = {
    ...ctx.binding,
    placement: { kind: 'stand-in', header: 'x-seed-key', standIn: 'STAND-IN' },
  };

  expect(
    findBindingRefusal(binding, {
      url: new URL('https://seeds.test/v1/packets'),
      method: 'POST',
      headers: new Headers({ 'x-other': 'STAND-IN' }),
    }),
  ).toBe('the bound fetch refused a request with no stand-in in its x-seed-key header');
});
