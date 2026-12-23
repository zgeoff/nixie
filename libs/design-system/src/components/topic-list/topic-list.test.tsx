import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { TopicList } from './topic-list.tsx';

function setupTest() {
  const handlers = { onBack: mock(() => {}), onSelect: mock<(id: string) => void>() };

  const rendered = render(
    <TopicList
      {...handlers}
      selectedID="tools"
      topics={[
        { count: 9, id: 'beds', name: 'Beds' },
        { count: 4, id: 'tools', name: 'Tools' },
      ]}
    />,
  );

  return { handlers, rendered, user: userEvent.setup() };
}

test('it marks the selected topic as the current one', () => {
  const ctx = setupTest();

  expect(ctx.rendered.getByRole('button', { current: true }).textContent).toBe('Tools4');
});

test('it calls its handler with the topic pressed', async () => {
  const ctx = setupTest();

  await ctx.user.click(ctx.rendered.getByRole('button', { name: /Beds/u }));

  expect(ctx.handlers.onSelect.mock.calls).toStrictEqual([['beds']]);
});

test('it goes back to all topics', async () => {
  const ctx = setupTest();

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'All topics' }));

  expect(ctx.handlers.onBack).toHaveBeenCalledTimes(1);
});
