import { expect, test } from 'bun:test';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../../system/test-utils/render-with-router.tsx';
import { UpcomingThreads } from './upcoming-threads.tsx';

test('it links to all schedules when the most recently set ones have already opened', async () => {
  const stub = buildStubNixie({ 'conversation.list-schedules': { items: [], next: '12' } });
  const rendered = renderWithRouter(<UpcomingThreads />, { nixie: stub.nixie });

  const link = await rendered.findByRole('link', { name: 'All schedules' });

  expect(link).toHaveAttribute('href', '/threads/scheduled');
});

test('it shows the next two scheduled openings in time order with a link to each one', async () => {
  const items = [4, 2, 1].map((day) => ({
    scheduleID: `plan-${day}`,
    agentID: 'maple',
    author: { kind: 'user' as const },
    setBy: { kind: 'user' as const },
    originThreadID: null,
    message: `Day ${day}`,
    when: { at: Date.UTC(2032, 4, day) },
    timing: 'Once',
    nextAtMs: Date.UTC(2032, 4, day),
    state: 'scheduled' as const,
    reason: null,
  }));

  const stub = buildStubNixie({ 'conversation.list-schedules': { items, next: null } });
  const rendered = renderWithRouter(<UpcomingThreads />, { nixie: stub.nixie });

  await rendered.findByText('Day 1');

  const links = rendered
    .getAllByRole('link', { name: /Day/u })
    .map((link) => link.getAttribute('href'));

  expect(links).toStrictEqual([
    '/threads/scheduled?schedule=plan-1',
    '/threads/scheduled?schedule=plan-2',
  ]);
});
