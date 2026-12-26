import { expect, test } from 'bun:test';
import { lookup } from 'node:dns/promises';
import { makeGuardedLookup } from './make-guarded-lookup.ts';

function setupTest() {
  const asked: string[] = [];

  return {
    asked,
    lookup: makeGuardedLookup((host: string, family: number) => {
      asked.push(host);

      return Promise.resolve(`127.0.0.1 in ${String(family)}`);
    }),
  };
}

test('it looks up a loopback name', async () => {
  const ctx = setupTest();

  const address = await ctx.lookup('localhost', 4);

  expect(address).toBe('127.0.0.1 in 4');
});

test.each(['kettle.invalid', 'localhost.kettle.invalid'])(
  'it finds no address for %s, and never asks for one',
  async (host) => {
    const ctx = setupTest();

    const [looked] = await Promise.allSettled([ctx.lookup(host, 4)]);

    expect({ looked, asked: ctx.asked }).toMatchObject({
      looked: { status: 'rejected', reason: { code: 'ENOTFOUND' } },
      asked: [],
    });
  },
);

test('it guards the lookups of every test', async () => {
  const [looked] = await Promise.allSettled([lookup('example.com')]);

  expect(looked).toMatchObject({
    status: 'rejected',
    reason: { message: 'a test never looks up an outside host: example.com' },
  });
});
