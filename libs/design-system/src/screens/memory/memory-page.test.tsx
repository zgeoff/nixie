import { expect, test } from 'bun:test';
import { render, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { buildMockMemory } from '../../test-utils/build-mock-memory.ts';
import { MemoryPage } from './memory-page.tsx';

function setupTest(props: Omit<ComponentProps<typeof MemoryPage>, 'theme'>) {
  const rendered = render(<MemoryPage {...props} theme="light" />);

  return { rendered, user: userEvent.setup() };
}

test('it narrows a search to one topic', async () => {
  const ctx = setupTest({
    device: 'desktop',
    initialMemories: [
      buildMockMemory({ text: 'The fern likes shade.' }),
      buildMockMemory({ text: 'The fern was a gift.', topic: 'Home' }),
    ],
  });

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
  const ctx = setupTest({
    device: 'desktop',
    initialMemories: [buildMockMemory(), buildMockMemory()],
    initialWords: 'fern',
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Pick all 2' }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Put away' }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Bring them back' }));

  expect(ctx.rendered.getAllByRole('checkbox')).toHaveLength(2);
});

test('it picks none after all', async () => {
  const ctx = setupTest({
    device: 'desktop',
    initialMemories: [buildMockMemory(), buildMockMemory()],
    initialWords: 'fern',
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Pick all 2' }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Pick none' }));

  expect(ctx.rendered.queryAllByRole('checkbox', { checked: true })).toHaveLength(0);
});

test('it forgets several only after it asks', async () => {
  const ctx = setupTest({
    device: 'desktop',
    initialMemories: [buildMockMemory(), buildMockMemory()],
    initialWords: 'fern',
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Pick all 2' }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Forget for good' }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Forget them' }));

  expect(ctx.rendered.queryByText('Nothing I remember fits that.')).not.toBeNull();
});

test('it shows the tick boxes on a phone after Pick', async () => {
  const ctx = setupTest({
    device: 'phone',
    initialMemories: [buildMockMemory(), buildMockMemory()],
    initialWords: 'fern',
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Pick' }));

  expect(ctx.rendered.getAllByRole('checkbox')).toHaveLength(2);
});

test('it opens an old memory from a home with only a few', async () => {
  const ctx = setupTest({
    device: 'desktop',
    initialMemories: [buildMockMemory({ learnedAt: '2025-02-01', text: 'The fern likes shade.' })],
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: /The fern likes shade/u }));

  expect(ctx.rendered.queryByRole('article', { name: 'The fern likes shade.' })).not.toBeNull();
});

test('it keeps a way to what is put away when there is little else', () => {
  const ctx = setupTest({
    device: 'desktop',
    initialMemories: [buildMockMemory({ isPutAway: true })],
  });

  expect(ctx.rendered.queryByRole('button', { name: /Put away/u })).not.toBeNull();
});
