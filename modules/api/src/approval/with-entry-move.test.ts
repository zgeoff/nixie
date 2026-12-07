import { expect, test } from 'bun:test';
import type { VaultLockReader } from '../types';
import { withEntryMove } from './with-entry-move';

// A lock reader that records each reservation call, in order, and hands out one key ID
function setupTest() {
  const calls: string[] = [];
  const logged: unknown[][] = [];

  const reader: VaultLockReader = {
    readEntryChallenge: () => Promise.resolve({ prfSalt: 'c2FsdA', lock: null }),
    writeVaultSalt: () => Promise.resolve(),
    readLockChallenge: () =>
      Promise.resolve({
        prfSalt: 'c2FsdA',
        publicKey: null,
        copies: [],
        recoveryCopy: null,
        lockKey: null,
        recoveryKeyID: null,
      }),
    writeKeyReservation: () => {
      calls.push('reserve');

      return Promise.resolve('key-1');
    },
    writeMove: () => Promise.resolve(),
    settleKeyReservation: (keyID) => {
      calls.push(`settle ${keyID}`);

      return Promise.resolve();
    },
  };

  return {
    calls,
    logged,
    reader,
    context: {
      readVaultLock: () => reader,
      logger: (...line: unknown[]) => {
        logged.push(line);
      },
    },
  };
}

test('it reserves a key before an answer that brings a PRF output, and settles it once the answer is over', async () => {
  const ctx = setupTest();

  const result = await withEntryMove(ctx.context, { output: 'cHJm' }, () => {
    ctx.calls.push('answer');

    return Promise.resolve('answered');
  });

  expect({ result, calls: ctx.calls }).toStrictEqual({
    result: 'answered',
    calls: ['reserve', 'answer', 'settle key-1'],
  });
});

test('it reserves nothing for an answer that brings no PRF output', async () => {
  const ctx = setupTest();

  const result = await withEntryMove(ctx.context, undefined, () => Promise.resolve('answered'));

  expect({ result, calls: ctx.calls }).toStrictEqual({ result: 'answered', calls: [] });
});

test('it settles the reservation of an answer that throws, and rethrows', async () => {
  const ctx = setupTest();

  const failure = await withEntryMove(ctx.context, { output: 'cHJm' }, () => {
    throw new Error('the disk is full');
  }).catch((error: unknown) => error);

  expect({ failure, calls: ctx.calls }).toStrictEqual({
    failure: new Error('the disk is full'),
    calls: ['reserve', 'settle key-1'],
  });
});

test('it logs a settle that fails and returns the answer, which has committed by then', async () => {
  const ctx = setupTest();

  const result = await withEntryMove(
    {
      ...ctx.context,
      readVaultLock: () => ({
        ...ctx.reader,
        settleKeyReservation: () => Promise.reject(new Error('the disk is full')),
      }),
    },
    { output: 'cHJm' },
    () => Promise.resolve('answered'),
  );

  expect({ result, logged: ctx.logged }).toStrictEqual({
    result: 'answered',
    logged: [['approval.entry_move_unsettled', expect.objectContaining({}), 'error']],
  });
});
