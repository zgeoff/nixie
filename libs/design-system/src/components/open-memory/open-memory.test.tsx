import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { OpenMemory } from './open-memory.tsx';

function setupTest() {
  const handleForget = mock(() => {});

  const rendered = render(
    <OpenMemory
      memory={{
        id: 'fern',
        isPinned: false,
        owner: 'user',
        source: 'You told me on 2 March',
        text: 'The fern by the window likes water twice a week.',
        title: 'Waters the fern',
        words: 'the fern wants water twice a week',
      }}
      onForget={handleForget}
      onPin={() => {}}
      onPutAway={() => {}}
    />,
  );

  return { handleForget, rendered, user: userEvent.setup() };
}

test('it asks before it forgets', async () => {
  const ctx = setupTest();

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Forget' }));

  expect([
    ctx.handleForget.mock.calls.length,
    ctx.rendered.queryByText('Forget this for good?') !== null,
    document.activeElement,
  ]).toStrictEqual([0, true, ctx.rendered.getByRole('button', { name: 'Keep it' })]);
});

test('it forgets after Forget it', async () => {
  const ctx = setupTest();

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Forget' }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Forget it' }));

  expect(ctx.handleForget).toHaveBeenCalledTimes(1);
});

test('it returns to the actions on Escape, and focuses Forget', async () => {
  const ctx = setupTest();

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Forget' }));
  await ctx.user.keyboard('{Escape}');

  expect([ctx.handleForget.mock.calls.length, document.activeElement]).toStrictEqual([
    0,
    ctx.rendered.getByRole('button', { name: 'Forget' }),
  ]);
});

test('it returns to the actions on Keep it', async () => {
  const ctx = setupTest();

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Forget' }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Keep it' }));

  expect([
    ctx.handleForget.mock.calls.length,
    ctx.rendered.queryByRole('button', { name: 'Put away' }) !== null,
  ]).toStrictEqual([0, true]);
});
