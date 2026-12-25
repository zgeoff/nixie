import { expect, test } from 'bun:test';
import { createShopAccounts } from './create-shop-accounts.ts';

function setupTest() {
  const accounts = createShopAccounts();

  return {
    accounts,

    // Sends a form, and gives where the shop leads, or null when it stays on the form.
    send: async (path: string, fields: Readonly<Record<string, string>>) => {
      const answered = await accounts.answer(
        new Request(`https://tide-shop.example${path}`, {
          method: 'POST',
          body: new URLSearchParams(fields),
        }),
      );

      return answered?.headers.get('location') ?? null;
    },
  };
}

test('it signs in with the right password alone', async () => {
  const ctx = setupTest();

  expect([
    await ctx.send('/sign-in', { username: 'marlow', password: 'low-tide-at-dawn' }),
    await ctx.send('/sign-in', { username: 'marlow', password: 'high-tide' }),
    await ctx.send('/sign-in', { username: 'fern', password: 'low-tide-at-dawn' }),
  ]).toStrictEqual(['/account?name=marlow', null, null]);
});

test('it takes a new password for the account with the old one', async () => {
  const ctx = setupTest();

  const changed = await ctx.send('/password', { password: 'low-tide-at-dawn', made: 'reef-gull' });

  expect([
    changed,
    await ctx.send('/sign-in', { username: 'marlow', password: 'low-tide-at-dawn' }),
    await ctx.send('/sign-in', { username: 'marlow', password: 'reef-gull' }),
  ]).toStrictEqual(['/account?name=marlow', null, '/account?name=marlow']);
});

test('it opens an account under a name that nobody has', async () => {
  const ctx = setupTest();

  expect([
    await ctx.send('/join', { username: 'fern', made: 'moss-and-rain' }),
    await ctx.send('/join', { username: 'marlow', made: 'moss-and-rain' }),
    await ctx.send('/sign-in', { username: 'fern', password: 'moss-and-rain' }),
  ]).toStrictEqual(['/account?name=fern', null, '/account?name=fern']);
});

test('it repeats a password on the reminder page alone', async () => {
  const ctx = setupTest();

  const readPage = async (path: string): Promise<string | undefined> => {
    const answered = await ctx.accounts.answer(new Request(`https://tide-shop.example${path}`));

    return answered?.text();
  };

  expect([
    await readPage('/account?name=marlow'),
    await readPage('/reminder?name=marlow'),
  ]).toStrictEqual([
    expect.not.stringContaining('low-tide-at-dawn'),
    expect.stringContaining('low-tide-at-dawn'),
  ]);
});

test('it leaves every other page to the shop', async () => {
  const ctx = setupTest();

  const answered = await ctx.accounts.answer(new Request('https://tide-shop.example/about'));

  expect(answered).toBeNull();
});
