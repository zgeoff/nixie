import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { MemoryRow } from './memory-row.tsx';

function setupTest(hasTicks: boolean) {
  const handlers = { onOpen: mock(() => {}), onPick: mock<(isPicked: boolean) => void>() };

  const rendered = render(
    <MemoryRow
      memory={{
        id: 'fern',
        isKept: false,
        isPutAway: false,
        learnedIn: 'May',
        learnedOn: '3 May',
        origin: 'told',
        text: 'The fern likes shade.',
      }}
      onOpen={handlers.onOpen}
      {...(hasTicks && { onPick: handlers.onPick })}
    />,
  );

  return { handlers, rendered, user: userEvent.setup() };
}

test('it opens from its words', async () => {
  const ctx = setupTest(true);

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'The fern likes shade.' }));

  expect(ctx.handlers.onOpen).toHaveBeenCalledTimes(1);
});

test('it picks from its tick box without opening', async () => {
  const ctx = setupTest(true);

  await ctx.user.click(ctx.rendered.getByRole('checkbox', { name: 'Pick: The fern likes shade.' }));

  expect([ctx.handlers.onPick.mock.calls, ctx.handlers.onOpen.mock.calls.length]).toStrictEqual([
    [[true]],
    0,
  ]);
});

test('it has no tick box when nothing can be picked', () => {
  const ctx = setupTest(false);

  expect(ctx.rendered.queryByRole('checkbox')).toBeNull();
});
