import { expect, test } from 'bun:test';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { makeSignInFinish } from './make-sign-in-finish.ts';
import { takeSignInReturn } from './take-sign-in-return.ts';

function setupTest() {
  const stub = buildStubNixie({});
  const returned = { state: 's1', code: 'c1', error: null, issuer: null };

  return { stub, returned, finish: makeSignInFinish(stub.nixie.client, returned) };
}

test('it asks nixie once, and gives the same answer again', async () => {
  const ctx = setupTest();

  ctx.stub.updateFinishedSignIn({ kind: 'finished', to: '/garden' });

  const answers = await Promise.all([ctx.finish(), ctx.finish()]);
  const later = await ctx.finish();

  expect({ answers, later, returns: ctx.stub.returns }).toStrictEqual({
    answers: [
      { kind: 'finished', to: '/garden' },
      { kind: 'finished', to: '/garden' },
    ],
    later: { kind: 'finished', to: '/garden' },
    returns: [ctx.returned],
  });
});

test('it asks again after nixie said to try again', async () => {
  const ctx = setupTest();

  ctx.stub.updateFinishedSignIn({ kind: 'refused', reason: 'try-again' });

  await ctx.finish();

  ctx.stub.updateFinishedSignIn({ kind: 'finished', to: '/garden' });

  const second = await ctx.finish();

  expect(second).toStrictEqual({ kind: 'finished', to: '/garden' });
});

test('it asks again after nixie gave no answer', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('session.finishSignIn');
  const lost = ctx.finish();

  gate.reject(new TypeError('Failed to fetch'));

  await expect(lost).rejects.toThrow('Failed to fetch');

  ctx.stub.release('session.finishSignIn');
  ctx.stub.updateFinishedSignIn({ kind: 'finished', to: '/garden' });

  const second = await ctx.finish();

  expect(second).toStrictEqual({ kind: 'finished', to: '/garden' });
});

test.each(['#error=access_denied', '#state=&error=access_denied', '#code=rose'])(
  'it reports an incomplete return locally and clears the address for %s',
  async (hash) => {
    const ctx = setupTest();
    const paths: string[] = [];

    const given = takeSignInReturn({
      pathname: '/sign-in/finish',
      hash,
      replace: (path) => {
        paths.push(path);
      },
    });

    const answer = await makeSignInFinish(ctx.stub.nixie.client, given)();

    expect({ answer, paths, requests: ctx.stub.returns }).toStrictEqual({
      answer: { kind: 'refused', reason: 'not-found' },
      paths: ['/sign-in/finish'],
      requests: [],
    });
  },
);

test('it asks nixie nothing when the page came back with no sign-in', async () => {
  const ctx = setupTest();

  const finished = await makeSignInFinish(ctx.stub.nixie.client, null)();

  expect({ finished, returns: ctx.stub.returns }).toStrictEqual({
    finished: null,
    returns: [],
  });
});
