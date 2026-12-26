import { expect, test } from 'bun:test';
import { createTurns } from './create-turns.ts';

function setupTest() {
  const ran: string[] = [];
  const gate = Promise.withResolvers<void>();

  return { turns: createTurns(), ran, gate };
}

test('it runs work under one key in turn, and other work at once', async () => {
  const ctx = setupTest();

  const first = ctx.turns.run('press-1', async () => {
    await ctx.gate.promise;

    ctx.ran.push('first');
  });

  const second = ctx.turns.run('press-1', () => {
    ctx.ran.push('second');

    return Promise.resolve();
  });

  await ctx.turns.run('press-2', () => {
    ctx.ran.push('other');

    return Promise.resolve();
  });

  ctx.gate.resolve();

  await Promise.all([first, second]);

  expect(ctx.ran).toStrictEqual(['other', 'first', 'second']);
});

test('it runs the next work after one that failed', async () => {
  const ctx = setupTest();
  const failed = ctx.turns.run('press-1', () => Promise.reject(new Error('the bed is frozen')));
  const next = ctx.turns.run('press-1', () => Promise.resolve('sown'));

  await expect(failed).rejects.toThrow('the bed is frozen');
  await expect(next).resolves.toBe('sown');
});
