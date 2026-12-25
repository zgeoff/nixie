import { expect, test } from 'bun:test';
import { collectGoogleMismatches } from './collect-google-mismatches.ts';
import type { StagedEvent } from './collect-google-mismatches.ts';
import type { PlannedAccount } from './types.ts';

function setupTest() {
  const target = {
    actors: { ownerID: 'owner-1', assistantID: 'assistant-1', systemID: 'system-1' },
    fingerprint: (feature: string, text: string) => `${feature}/${text}`,
  };

  const account: PlannedAccount = {
    accountID: 'c-1',
    shortID: 'plum7orchd',
    googleID: '1001',
    email: 'robin@library.example',
    refreshToken: 'refresh-kale-1',
    clientID: 'sprouts-1.apps.googleusercontent.com',
    scopes: ['https://www.googleapis.com/auth/drive'],
    signedInAtMs: 1000,
    endsAtMs: null,
    offAtMs: null,
    endedAtMs: 9000,
    lastWorkedAtMs: 4000,
  };

  const about = {
    actorID: 'owner-1',
    subject: { type: 'google.account', id: 'c-1' },
    shortID: 'plum7orchd',
  };

  const signedIn: StagedEvent = {
    ...about,
    kind: 'google.signed-in',
    atMs: 1000,
    clear: {
      signIn: 'sign-in-1',
      signInRef: 'google/account/ref-1',
      identityDigest: 'google/1001',
      actionID: null,
      scopes: ['https://www.googleapis.com/auth/drive'],
      endsAtMs: null,
    },
    payload: { address: 'robin@library.example' },
  };

  const ended: StagedEvent = {
    ...about,
    kind: 'google.account-changed',
    atMs: 9000,
    clear: { now: 'ended', why: null, lastWorkedAtMs: 4000 },
    payload: {},
  };

  const secret: StagedEvent = {
    kind: 'secrets.secret-stored',
    atMs: 9000,
    actorID: 'owner-1',
    subject: { type: 'secrets.secret', id: 'secret-1' },
    shortID: null,
    clear: { secret: { ref: 'google/account/ref-1', version: 1, change: 'created' } },
    payload: { value: 'refresh-kale-1', label: 'robin@library.example' },
  };

  return { target, account, signedIn, ended, secret };
}

test('it finds no mismatch in what the import writes', () => {
  const ctx = setupTest();

  expect(
    collectGoogleMismatches(
      [ctx.account],
      { accounts: [ctx.signedIn, ctx.ended], secrets: [ctx.secret] },
      ctx.target,
    ),
  ).toStrictEqual([]);
});

test('it names what differs in an account, and neither its address nor its sign-in', () => {
  const ctx = setupTest();

  expect(
    collectGoogleMismatches(
      [ctx.account],
      {
        accounts: [{ ...ctx.signedIn, payload: { address: 'wren@library.example' } }, ctx.ended],
        secrets: [{ ...ctx.secret, payload: { value: 'x', label: 'robin@library.example' } }],
      },
      ctx.target,
    ),
  ).toStrictEqual([
    {
      what: 'Google account plum7orchd',
      detail: 'its staged events differ from v1 in payload',
    },
    { what: 'Google account plum7orchd', detail: 'its stored sign-in differs from v1' },
  ]);
});

test('it finds an account that came over on, though v1 had it off', () => {
  const ctx = setupTest();

  expect(
    collectGoogleMismatches(
      [{ ...ctx.account, offAtMs: 3000 }],
      { accounts: [ctx.signedIn, ctx.ended], secrets: [ctx.secret] },
      ctx.target,
    ),
  ).toStrictEqual([
    {
      what: 'Google account plum7orchd',
      detail: 'its staged events differ from v1 in how many there are',
    },
  ]);
});

test('it finds an account that is missing', () => {
  const ctx = setupTest();

  expect(
    collectGoogleMismatches([ctx.account], { accounts: [], secrets: [] }, ctx.target),
  ).toStrictEqual([
    { what: 'Google account plum7orchd', detail: 'the staged log holds no sign-in of it' },
  ]);
});

test('it finds an account that v1 has not', () => {
  const ctx = setupTest();

  expect(
    collectGoogleMismatches(
      [],
      { accounts: [ctx.signedIn, ctx.ended], secrets: [ctx.secret] },
      ctx.target,
    ),
  ).toStrictEqual([
    { what: 'Google accounts', detail: 'the staged log holds 1 accounts that v1 has not' },
  ]);
});
