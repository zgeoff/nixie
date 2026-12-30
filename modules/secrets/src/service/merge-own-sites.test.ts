import { expect, test } from 'bun:test';
import type { Binding } from '../types.ts';
import type { KeptSignIn } from './attach-use.ts';
import { mergeOwnSites } from './merge-own-sites.ts';

function setupTest() {
  const sites: Binding = {
    origins: ['https://mail.test'],
    methods: ['GET'],
    placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
  };

  const signIn: KeptSignIn = {
    tokenURL: 'https://accounts.test/token',
    origins: ['https://accounts.test'],
    clientID: 'nixie-garden',
  };

  return { sites, signIn };
}

test('it keeps the part that a put leaves out', () => {
  const ctx = setupTest();
  const sites = { ...ctx.sites, methods: ['POST' as const] };
  const merged = mergeOwnSites({ kind: 'own', sites: ctx.sites, signIn: ctx.signIn }, { sites });

  expect(merged).toStrictEqual({ sites, signIn: ctx.signIn });
});

test('it takes only what the put gives for a secret whose own sites are lost', () => {
  const ctx = setupTest();

  expect(mergeOwnSites({ kind: 'lost' }, { sites: ctx.sites })).toStrictEqual({ sites: ctx.sites });
});

test('it refuses a sign-in that renews over plain http', () => {
  const ctx = setupTest();
  const signIn = { ...ctx.signIn, tokenURL: 'http://accounts.test/token' };

  expect(() => mergeOwnSites({ kind: 'default' }, { signIn })).toThrow('only over https');
});
