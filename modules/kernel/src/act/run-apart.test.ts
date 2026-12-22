import { expect, test } from 'bun:test';
import { runApart } from './run-apart.ts';

function setupTest() {
  const done: string[] = [];

  return {
    done,
    finish: (name: string) => () => {
      done.push(name);

      return Promise.resolve();
    },
    fail: (message: string) => () => Promise.reject(new Error(message)),
  };
}

test('it runs the work after a failure, then throws that failure', async () => {
  const ctx = setupTest();
  const running = runApart([ctx.finish('weed'), ctx.fail('the hose split'), ctx.finish('sow')]);

  await expect(running).rejects.toStrictEqual(new Error('the hose split'));

  expect(ctx.done).toStrictEqual(['weed', 'sow']);
});

test('it names every failure when more than one piece of work fails', async () => {
  const ctx = setupTest();
  const running = runApart([ctx.fail('the hose split'), ctx.fail('the spade broke')]);

  await expect(running).rejects.toThrow('the hose split; the spade broke');
});
