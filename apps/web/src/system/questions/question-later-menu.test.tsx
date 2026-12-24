import { expect, mock, test } from 'bun:test';
import { act } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { render } from '../test-utils/render.tsx';
import { QuestionLaterMenu } from './question-later-menu.tsx';

function setupTest() {
  const timer = buildStubTimer();
  const onLater = mock<(untilMs: number) => void>();

  const rendered = render(
    <QuestionLaterMenu deadlineMs={null} isDisabled={false} label="Later" onLater={onLater} />,
    {
      nixie: { ...buildStubNixie({}).nixie, now: timer.now, startTimer: timer.startTimer },
    },
  );

  return { onLater, rendered, timer, user: userEvent.setup() };
}

test('it offers an hour from now each time the menu opens', async () => {
  const ctx = setupTest();

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Later' }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Cancel' }));

  act(() => {
    ctx.timer.advance(7_200_000);
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Later' }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'In 1 hour' }));

  expect(ctx.onLater.mock.calls).toStrictEqual([[10_800_000]]);
});

test('it keeps an hour from now current while the menu stays open', async () => {
  const ctx = setupTest();

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Later' }));

  act(() => {
    ctx.timer.advance(7_200_000);
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'In 1 hour' }));

  expect(ctx.onLater.mock.calls).toStrictEqual([[10_800_000]]);
});
