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

test('it gives the focus back to the row when a memory closes, whatever its ID', async () => {
  const ctx = setupTest({
    device: 'desktop',
    initialMemories: [buildMockMemory({ id: 'a"b', text: 'The fern likes shade.' })],
    initialWords: 'fern',
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'The fern likes shade.' }));
  await ctx.user.keyboard('{Escape}');

  expect(document.activeElement).toBe(
    ctx.rendered.getByRole('button', { name: 'The fern likes shade.' }),
  );
});

test('it moves the focus to the name of the list when a change takes the row away', async () => {
  const ctx = setupTest({
    device: 'desktop',
    initialMemories: [
      buildMockMemory({ isKept: true, text: 'The fern likes shade.' }),
      buildMockMemory({ isKept: true, text: 'The moss is slow.' }),
    ],
    initialPlace: { group: 'kept', kind: 'group' },
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'The fern likes shade.' }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Take it off my mind' }));

  expect(document.activeElement).toBe(
    ctx.rendered.getByRole('heading', { name: 'Always on my mind' }),
  );
});

test('it leaves the focus in the search box when typing closes a memory', async () => {
  const ctx = setupTest({
    device: 'desktop',
    initialMemories: [buildMockMemory({ text: 'The fern likes shade.' })],
    initialWords: 'fer',
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'The fern likes shade.' }));
  await ctx.user.type(ctx.rendered.getByRole('searchbox'), 'n');

  expect(document.activeElement).toBe(ctx.rendered.getByRole('searchbox'));
});

test('it closes the topics on a phone with Escape, and goes back to what opened them', async () => {
  const ctx = setupTest({
    device: 'phone',
    initialMemories: [buildMockMemory()],
    initialWords: 'fern',
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Narrow' }));
  await ctx.user.click(ctx.rendered.getByRole('region', { name: 'Topics to narrow by' }));
  await ctx.user.keyboard('{Escape}');

  expect([
    ctx.rendered.queryByRole('navigation', { name: 'Topics' }),
    document.activeElement,
  ]).toStrictEqual([null, ctx.rendered.getByRole('button', { name: 'Narrow' })]);
});

test('it shows 50 at a time and says how many are left', async () => {
  const ctx = setupTest({
    device: 'desktop',
    initialMemories: Array.from({ length: 120 }, () => buildMockMemory()),
    initialWords: 'fern',
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Show 50 more' }));

  expect([
    ctx.rendered.getAllByRole('checkbox').length,
    ctx.rendered.queryByText('20 left') !== null,
    ctx.rendered.queryByRole('button', { name: 'Show 20 more' }) !== null,
  ]).toStrictEqual([100, true, true]);
});

test('it moves the focus to the first of the rows it adds', async () => {
  const ctx = setupTest({
    device: 'desktop',
    initialMemories: Array.from({ length: 51 }, (_, place) =>
      buildMockMemory({ text: `Fern ${place + 1}` }),
    ),
    initialWords: 'fern',
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Show 1 more' }));

  expect(document.activeElement).toBe(ctx.rendered.getByRole('button', { name: 'Fern 51' }));
});

test('it picks all of a list, with those it has not shown yet', async () => {
  const ctx = setupTest({
    device: 'desktop',
    initialMemories: Array.from({ length: 120 }, () => buildMockMemory()),
    initialWords: 'fern',
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Pick all 120' }));

  expect(ctx.rendered.queryByRole('region', { name: '120 picked' })).not.toBeNull();
});

test('it heads each month of a topic, the newest first', () => {
  const ctx = setupTest({
    device: 'desktop',
    initialMemories: [
      buildMockMemory({ learnedAt: '2025-12-20' }),
      buildMockMemory({ learnedAt: '2026-10-02' }),
      buildMockMemory({ learnedAt: '2026-10-09' }),
    ],
    initialPlace: { kind: 'topic', topic: 'Garden' },
  });

  expect(
    ctx.rendered.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent),
  ).toStrictEqual(['October', 'December 2025']);
});

test('it goes back to the topic, as far down, when a search from it is cleared', async () => {
  const ctx = setupTest({
    device: 'desktop',
    initialMemories: Array.from({ length: 60 }, () => buildMockMemory()),
    initialPlace: { kind: 'topic', topic: 'Garden' },
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Show 10 more' }));

  ctx.rendered.getByRole('region', { name: 'Garden' }).scrollTop = 400;

  await ctx.user.type(ctx.rendered.getByRole('searchbox'), 'fern');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Clear the search' }));

  expect([
    ctx.rendered.getAllByRole('checkbox').length,
    ctx.rendered.getByRole('region', { name: 'Garden' }).scrollTop,
  ]).toStrictEqual([60, 400]);
});

test('it moves the focus to the name of the list when the last row goes', async () => {
  const ctx = setupTest({
    device: 'desktop',
    initialMemories: [buildMockMemory({ isKept: true, text: 'The fern likes shade.' })],
    initialPlace: { group: 'kept', kind: 'group' },
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'The fern likes shade.' }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Take it off my mind' }));

  expect(document.activeElement).toBe(
    ctx.rendered.getByRole('heading', { name: 'Always on my mind' }),
  );
});

test('it stays as far down the list when a change takes the row away', async () => {
  const ctx = setupTest({
    device: 'desktop',
    initialMemories: [
      buildMockMemory({ text: 'The fern likes shade.' }),
      buildMockMemory({ text: 'The fern was a gift.' }),
    ],
    initialWords: 'fern',
  });

  const area = ctx.rendered.getByRole('region', { name: 'About fern' });

  area.scrollTop = 400;

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'The fern likes shade.' }));

  area.scrollTop = 585;

  await ctx.user.clear(ctx.rendered.getByRole('textbox', { name: 'What I remember' }));

  await ctx.user.type(
    ctx.rendered.getByRole('textbox', { name: 'What I remember' }),
    'The moss is slow.{Enter}',
  );

  expect(area.scrollTop).toBe(400);
});

test('it moves the focus to the name of the list that Show them opens', async () => {
  const ctx = setupTest({
    device: 'desktop',
    initialMemories: [
      buildMockMemory({
        mention: { search: 'gift', words: 'gifts' },
        text: 'The fern was a gift.',
      }),
      buildMockMemory({ text: 'The moss was a gift.' }),
    ],
    initialWords: 'fern',
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'The fern was a gift.' }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Show them' }));

  expect(document.activeElement).toBe(ctx.rendered.getByRole('heading', { name: 'About gift' }));
});

test('it still shows every topic after a visit to one', async () => {
  const ctx = setupTest({
    device: 'desktop',
    initialMemories: Array.from({ length: 15 }, (_, place) =>
      buildMockMemory({ topic: `Bed ${place + 10}` }),
    ),
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: /All topics/u }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: /Bed 24/u }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'All topics' }));

  expect(ctx.rendered.queryByRole('button', { name: /Bed 24/u })).not.toBeNull();
});

test('it goes back to the narrowed list when a search from it is cleared', async () => {
  const ctx = setupTest({
    device: 'desktop',
    initialMemories: [
      buildMockMemory({ isKept: true, text: 'The fern likes shade.' }),
      buildMockMemory({ isKept: true, text: 'The kettle is loud.', topic: 'Home' }),
    ],
    initialPlace: { group: 'kept', kind: 'group' },
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: /Garden/u }));
  await ctx.user.type(ctx.rendered.getByRole('searchbox'), 'kettle');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Clear the search' }));

  expect(
    ctx.rendered.getAllByRole('checkbox').map((box) => box.getAttribute('aria-label')),
  ).toStrictEqual(['Pick: The fern likes shade.']);
});
