import { expect, test } from 'bun:test';
import { createKeyedHold } from './create-keyed-hold';

function setupTest() {
  const state: { key: string | null; made: string[]; isFailing: boolean } = {
    key: 'k1',
    made: [],
    isFailing: false,
  };

  const hold = createKeyedHold(
    () => Promise.resolve(state.key),
    () => {
      if (state.isFailing) {
        return Promise.reject(new Error('make failed'));
      }

      const value = `value-${String(state.made.length + 1)}`;

      state.made.push(value);

      return Promise.resolve(value);
    },
  );

  return { state, hold };
}

test('#read makes the value once while the key stays the same', async () => {
  const ctx = setupTest();

  await ctx.hold.read();
  await ctx.hold.read();

  expect(ctx.state.made).toStrictEqual(['value-1']);
});

test('#read makes a new value once the key changed', async () => {
  const ctx = setupTest();

  await ctx.hold.read();

  ctx.state.key = 'k2';

  const second = await ctx.hold.read();

  expect(second).toBe('value-2');
});

test('#read makes the value again after a make that failed', async () => {
  const ctx = setupTest();

  ctx.state.isFailing = true;

  await expect(ctx.hold.read()).rejects.toThrow('make failed');

  ctx.state.isFailing = false;

  const made = await ctx.hold.read();

  expect(made).toBe('value-1');
});

test('#readHeld is null before a make, and the last value after it', async () => {
  const ctx = setupTest();

  const before = await ctx.hold.readHeld();

  await ctx.hold.read();

  const after = await ctx.hold.readHeld();

  expect([before, after]).toStrictEqual([null, 'value-1']);
});

test('#drop lets go of the value, so the next read makes it again under the same key', async () => {
  const ctx = setupTest();

  await ctx.hold.read();

  ctx.hold.drop();

  const held = await ctx.hold.readHeld();
  const made = await ctx.hold.read();

  expect([held, made, ctx.state.made]).toStrictEqual([null, 'value-2', ['value-1', 'value-2']]);
});

test('#read shares one make between reads that begin together', async () => {
  const ctx = setupTest();

  const [first, second] = await Promise.all([ctx.hold.read(), ctx.hold.read()]);

  expect([first, second, ctx.state.made]).toStrictEqual(['value-1', 'value-1', ['value-1']]);
});
