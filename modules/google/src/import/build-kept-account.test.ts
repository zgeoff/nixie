import { expect, test } from 'bun:test';
import { buildKeptAccount } from './build-kept-account.ts';

test('it keeps a sign-in for the account, with the sites and addresses that one from Google has', () => {
  const kept = buildKeptAccount({
    googleID: '1001',
    email: 'Robin@Library.example',
    refreshToken: 'refresh-turnip-1',
    clientID: 'plots-1.apps.googleusercontent.com',
  });

  expect(kept).toStrictEqual({
    feature: 'google',
    type: 'account',
    label: 'robin@library.example',
    value: 'refresh-turnip-1',
    sites: {
      origins: ['https://gmail.googleapis.com', 'https://www.googleapis.com'],
      methods: ['GET', 'POST', 'PATCH', 'DELETE'],
      placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
    },
    signIn: {
      tokenURL: 'https://oauth2.googleapis.com/token',
      authorizeURL: 'https://accounts.google.com/o/oauth2/v2/auth',
      revokeURL: 'https://oauth2.googleapis.com/revoke',
      origins: ['https://oauth2.googleapis.com'],
      clientID: 'plots-1.apps.googleusercontent.com',
      account: { issuer: 'https://accounts.google.com', subject: '1001' },
    },
  });
});
