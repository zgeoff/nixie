import { expect, test } from 'bun:test';
import { buildSignInReturnURL } from './build-sign-in-return-url.ts';

test('it names the return page on the origin', () => {
  expect(buildSignInReturnURL('https://nixie.example')).toBe(
    'https://nixie.example/sign-in/return',
  );
});
