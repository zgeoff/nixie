import { expect, test } from 'bun:test';
import { NoAnswerError } from '../../system/act/no-answer-error.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { readConfirmedCode } from './read-confirmed-code.ts';

function setupTest() {
  const stub = buildStubNixie({});

  return {
    stub,
    made: { code: new Uint8Array(32), recoveryCopy: 'copy-this-page-sent' },

    // What nixie holds once it stored this recovery copy.
    updateHeldCopy: (recoveryCopy: string) => {
      stub.updateValue('vault.read-lock', {
        isSetUp: true,
        locked: 0,
        lock: {
          salt: 'c2FsdA',
          publicKey: 'public-key',
          publicKeyDigest: 'digest-1',
          copies: [],
          recoveryCopy,
          recoveryVersion: 2,
          locked: 0,
        },
      });
    },
  };
}

test('it gives the recovery code as text once nixie holds the copy it sent', async () => {
  const ctx = setupTest();

  ctx.updateHeldCopy('copy-this-page-sent');

  const code = await readConfirmedCode(ctx.stub.nixie, Promise.resolve(), ctx.made);

  expect(code.text).toBe('AAAA AAAA AAAA AAAA AAAA AAAA AAAA AAAA AAAA AAAA AAAA AAAA AAAA');
});

test('it shows no recovery code when the vault holds another recovery copy than the one it sent', async () => {
  const ctx = setupTest();

  ctx.updateHeldCopy('copy-another-tab-sent');

  const confirmed = readConfirmedCode(ctx.stub.nixie, Promise.resolve(), ctx.made);

  await expect(confirmed).rejects.toMatchObject({
    name: 'LockStepError',
    message: 'nixie did not confirm the recovery code, so this page can’t show it. Make a new one.',
  });
});

test('it shows no recovery code when nixie holds no lock', async () => {
  const ctx = setupTest();
  const confirmed = readConfirmedCode(ctx.stub.nixie, Promise.resolve(), ctx.made);

  await expect(confirmed).rejects.toMatchObject({ name: 'LockStepError' });
});

test('it gives the recovery code after a lost answer, once nixie turns out to hold its copy', async () => {
  const ctx = setupTest();

  ctx.updateHeldCopy('copy-this-page-sent');

  const lost = Promise.reject(new NoAnswerError('vault.set-up-lock'));

  const code = await readConfirmedCode(ctx.stub.nixie, lost, ctx.made);

  expect(code.text).toStartWith('AAAA AAAA');
});

test('it shows no recovery code after a lost answer, and says to make a new one', async () => {
  const ctx = setupTest();

  ctx.updateHeldCopy('copy-from-before');

  const lost = Promise.reject(new NoAnswerError('vault.set-up-lock'));
  const confirmed = readConfirmedCode(ctx.stub.nixie, lost, ctx.made);

  await expect(confirmed).rejects.toMatchObject({
    name: 'LockStepError',
    message: 'nixie did not confirm the recovery code, so this page can’t show it. Make a new one.',
  });
});

test('it throws what nixie refused the change with', async () => {
  const ctx = setupTest();

  const refusal = new Error('nixie holds a lock already');

  const confirmed = readConfirmedCode(ctx.stub.nixie, Promise.reject(refusal), ctx.made);

  await expect(confirmed).rejects.toBe(refusal);
});
