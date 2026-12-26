import { expect, test } from 'bun:test';
import { takeSignInReturn } from './take-sign-in-return.ts';

function setupTest(pathname: string, hash: string) {
  const shown: string[] = [];

  return {
    shown,
    address: {
      pathname,
      hash,
      replace: (path: string) => {
        shown.push(path);
      },
    },
  };
}

test('it takes the return, and leaves no code in the address', () => {
  const ctx = setupTest('/sign-in/finish', '#state=s1&code=c1');
  const returned = takeSignInReturn(ctx.address);

  expect({ returned, shown: ctx.shown }).toStrictEqual({
    returned: { state: 's1', code: 'c1', error: null, issuer: null },
    shown: ['/sign-in/finish'],
  });
});

test('it leaves the address of any other page alone', () => {
  const ctx = setupTest('/activity', '#state=s1');
  const returned = takeSignInReturn(ctx.address);

  expect({ returned, shown: ctx.shown }).toStrictEqual({ returned: null, shown: [] });
});
