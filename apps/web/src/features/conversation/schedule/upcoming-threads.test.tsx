import { expect, test } from 'bun:test';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../../system/test-utils/render-with-router.tsx';
import { UpcomingThreads } from './upcoming-threads.tsx';

test('it keeps the schedules link while loading and when nothing is scheduled', async () => {
  const stub = buildStubNixie({ 'conversation.list-schedules': { items: [], next: null } });
  const waiting = stub.hold('conversation.list-schedules');
  const rendered = renderWithRouter(<UpcomingThreads />, { nixie: stub.nixie });

  await rendered.findByRole('heading', { name: 'Upcoming' });

  const link = rendered.getByRole('link', { name: 'All schedules' });

  expect(rendered.getByText('Loading schedules…')).toBeInTheDocument();
  expect(link).toHaveAttribute('href', '/threads/scheduled');

  waiting.resolve();

  await rendered.findByText('Nothing scheduled.');

  expect(link).toBeInTheDocument();
});

test('it distinguishes an unreadable schedule from an empty one', async () => {
  const stub = buildStubNixie({});
  const rendered = renderWithRouter(<UpcomingThreads />, { nixie: stub.nixie });

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('The upcoming threads did not load.');
  expect(rendered.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  expect(rendered.getByRole('heading', { name: 'Upcoming' })).toBeInTheDocument();

  expect(rendered.getByRole('link', { name: 'All schedules' })).toHaveAttribute(
    'href',
    '/threads/scheduled',
  );

  expect(rendered.queryByText('Nothing scheduled.')).toBeNull();
});

test('it links to all schedules when the most recently set ones have already opened', async () => {
  const stub = buildStubNixie({ 'conversation.list-schedules': { items: [], next: '12' } });
  const rendered = renderWithRouter(<UpcomingThreads />, { nixie: stub.nixie });

  await rendered.findByRole('heading', { name: 'Upcoming' });

  const link = rendered.getByRole('link', { name: 'All schedules' });

  expect(link).toHaveAttribute('href', '/threads/scheduled');
  expect(rendered.getByText('Nothing pending in the latest schedules.')).toBeInTheDocument();
  expect(rendered.queryByText('Nothing scheduled.')).toBeNull();
});

test('it points out a held thread instead of claiming there is no schedule', async () => {
  const stub = buildStubNixie({
    'conversation.list-schedules': {
      items: [
        {
          scheduleID: 'checklist',
          agentID: 'reed',
          author: { kind: 'user' },
          setBy: { kind: 'user' },
          originThreadID: null,
          message: 'Check inventory',
          when: { at: Date.UTC(2032, 4, 3) },
          timing: 'Once',
          nextAtMs: null,
          state: 'held',
          reason: 'The agent is paused.',
        },
      ],
      next: null,
    },
  });

  const rendered = renderWithRouter(<UpcomingThreads />, { nixie: stub.nixie });

  await rendered.findByText('You have schedules on hold.');

  expect(rendered.queryByText('Nothing scheduled.')).toBeNull();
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
