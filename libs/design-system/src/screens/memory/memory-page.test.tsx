import { expect, test } from 'bun:test';
import { render, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildMemories } from './build-memories.ts';
import { MemoryPage } from './memory-page.tsx';

function setupTest(device: 'desktop' | 'phone') {
  const memories = buildMemories({
    counts: { Garden: 12, Home: 5 },
    endingCount: 0,
    guessCount: 1,
    putAwayCount: 0,
    restingCount: 0,
    written: [
      { learnedAt: '2026-06-01', source: 'told', text: 'The fern likes shade.', topic: 'Garden' },
      { learnedAt: '2026-06-02', source: 'told', text: 'The fern was a gift.', topic: 'Home' },
    ],
  });

  const rendered = render(<MemoryPage device={device} initialMemories={memories} theme="light" />);

  return { rendered, user: userEvent.setup() };
}

test('it narrows a search to one topic', async () => {
  const ctx = setupTest('desktop');

  await ctx.user.type(ctx.rendered.getByRole('searchbox'), 'fern');

  await ctx.user.click(
    within(ctx.rendered.getByRole('navigation', { name: 'Topics' })).getByRole('button', {
      name: /Home/u,
    }),
  );

  expect(
    ctx.rendered.getAllByRole('checkbox').map((box) => box.getAttribute('aria-label')),
  ).toStrictEqual(['Pick: The fern was a gift.']);
});

test('it brings back what was put away', async () => {
  const ctx = setupTest('desktop');

  await ctx.user.type(ctx.rendered.getByRole('searchbox'), 'fern');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Pick all 2' }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Put away' }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Bring them back' }));

  expect(ctx.rendered.getAllByRole('checkbox')).toHaveLength(2);
});

test('it picks none after all', async () => {
  const ctx = setupTest('desktop');

  await ctx.user.type(ctx.rendered.getByRole('searchbox'), 'fern');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Pick all 2' }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Pick none' }));

  expect(ctx.rendered.queryAllByRole('checkbox', { checked: true })).toHaveLength(0);
});

test('it forgets several only after it asks', async () => {
  const ctx = setupTest('desktop');

  await ctx.user.type(ctx.rendered.getByRole('searchbox'), 'fern');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Pick all 2' }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Forget for good' }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Forget them' }));

  expect(ctx.rendered.queryByText('Nothing I remember fits that.')).not.toBeNull();
});

test('it shows the tick boxes on a phone after Pick', async () => {
  const ctx = setupTest('phone');

  await ctx.user.type(ctx.rendered.getByRole('searchbox'), 'fern');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Pick' }));

  expect(ctx.rendered.getAllByRole('checkbox')).toHaveLength(2);
});
