import { expect, mock, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import type { WebModule } from '../modules/types.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { render } from '../test-utils/render.tsx';
import { QuestionLaterMenu } from './question-later-menu.tsx';

function setupTest(modules: readonly WebModule<string>[] = [], nowMs = 0) {
  const timer = buildStubTimer();

  timer.advance(nowMs);

  const onLater = mock<(untilMs: number) => void>();

  const Menu = () => {
    const [custom, setCustom] = useState<string | null>(null);

    return (
      <QuestionLaterMenu
        custom={custom}
        onCustom={setCustom}
        deadlineMs={null}
        isDisabled={false}
        label="Later"
        onLater={onLater}
      />
    );
  };

  const rendered = render(<Menu />, {
    modules,
    nixie: { ...buildStubNixie({}).nixie, now: timer.now, startTimer: timer.startTimer },
  });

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

test('it offers the usual times until a module reads the ones nixie is set to', async () => {
  const gate = Promise.withResolvers<{
    afterMinutes: number;
    eveningAt: string;
    morningAt: string;
  }>();

  const ctx = setupTest([{ name: 'garden', readLaterTimes: () => gate.promise }]);

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Later' }));

  const usual = ctx.rendered.queryByRole('button', { name: 'In 1 hour' });

  gate.resolve({ afterMinutes: 90, eveningAt: '19:30', morningAt: '07:15' });

  const set = await ctx.rendered.findByRole('button', { name: 'In 90 minutes' });

  await ctx.user.click(set);

  expect({ usual, asked: ctx.onLater.mock.calls }).toStrictEqual({
    usual: expect.any(HTMLElement),
    asked: [[5_400_000]],
  });
});

test('it takes a time of your own on the clock of the zone, and none that has passed', async () => {
  const ctx = setupTest([{ name: 'garden', readZone: () => Promise.resolve('Asia/Tokyo') }]);

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Later' }));

  // userEvent types no date and time, so the input gets the event that a picker sends
  const custom = await ctx.rendered.findByLabelText('Custom time (Asia/Tokyo)');

  fireEvent.change(custom, { target: { value: '1970-01-01T08:59' } });

  const alert = ctx.rendered.getByRole('alert').textContent;
  const ask = ctx.rendered.getByRole('button', { name: 'Ask me then' });
  const isOffInPast = ask.hasAttribute('disabled');

  fireEvent.change(custom, { target: { value: '1970-01-01T11:30' } });

  await ctx.user.click(ask);

  // the clock starts at 9:00 there
  expect({
    alert,
    isOffInPast,
    left: ctx.rendered.queryByRole('alert'),
    asked: ctx.onLater.mock.calls,
  }).toStrictEqual({
    alert: 'Pick a time from 1 minute to 30 days ahead, before any deadline.',
    isOffInPast: true,
    left: null,
    asked: [[9_000_000]],
  });
});

test('it keeps time choices off the page until the configured zone is known', async () => {
  const zone = Promise.withResolvers<string>();
  const ctx = setupTest([{ name: 'garden', readZone: () => zone.promise }]);

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Later' }));

  const early = ctx.rendered.queryByLabelText(/^Custom time/u);

  zone.resolve('Asia/Tokyo');

  await ctx.rendered.findByLabelText('Custom time (Asia/Tokyo)');

  expect(early).toBeNull();
});

test('it refuses a custom time the clocks skip', async () => {
  const ctx = setupTest(
    [{ name: 'garden', readZone: () => Promise.resolve('America/New_York') }],
    Date.UTC(2030, 2, 9),
  );

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Later' }));

  const custom = await ctx.rendered.findByLabelText('Custom time (America/New_York)');

  fireEvent.change(custom, { target: { value: '2030-03-10T02:30' } });

  expect({
    reason: ctx.rendered.getByRole('alert').textContent,
    disabled: ctx.rendered.getByRole('button', { name: 'Ask me then' }).hasAttribute('disabled'),
  }).toStrictEqual({
    reason: 'The clocks in America/New_York skip that time. Pick another.',
    disabled: true,
  });
});

test('it restores focus to Later when you close the time picker with Escape', async () => {
  const ctx = setupTest();

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Later' }));
  await ctx.user.tab();
  await ctx.user.keyboard('{Escape}');

  expect(ctx.rendered.getByRole('button', { name: 'Later' })).toHaveFocus();
});

test('it offers this evening on the clock of the zone that a module reads', async () => {
  const ctx = setupTest([{ name: 'garden', readZone: () => Promise.resolve('Asia/Tokyo') }]);

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Later' }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'This evening' }));

  // the clock starts at 9:00 there
  expect(ctx.onLater.mock.calls).toStrictEqual([[32_400_000]]);
});
