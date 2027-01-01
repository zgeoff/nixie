import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { renderLivePages } from '../../../system/test-utils/render-live-pages.tsx';
import { renderWithRouter } from '../../../system/test-utils/render-with-router.tsx';
import { scheduledThreadsModule } from '../schedule/scheduled-threads-module.ts';
import { threadsModule } from './threads-module.tsx';
import { ThreadsPage } from './threads-page.tsx';

test('it finds a subject and opens the public thread address', async () => {
  const stub = buildStubNixie({
    'agents.list': { agents: [], defaultAgentID: null },
    'conversation.list': { items: [], next: null },
    'conversation.find': {
      items: [
        {
          threadID: 'river-plants',
          subject: 'River plants',
          heartbeatMinutes: null,
          messageID: 'first-message',
          membershipVersion: 1,
          participants: [],
        },
      ],
      next: null,
    },
  });

  const rendered = renderWithRouter(<ThreadsPage />, { nixie: stub.nixie });
  const user = userEvent.setup();

  const search = await rendered.findByRole('searchbox', { name: 'Thread subject' });

  await user.type(search, 'plants');
  await user.click(rendered.getByRole('button', { name: 'Find threads' }));

  const thread = await rendered.findByRole('link', { name: 'River plants' });

  await user.click(thread);

  await waitFor(() => {
    expect({
      path: rendered.router.state.location.pathname,
      inputs: stub.calls
        .filter((call) => call.operation === 'conversation.find')
        .map((call) => call.input),
    }).toStrictEqual({ path: '/threads/river-plants', inputs: [{ query: 'plants' }] });
  });
});

test('it saves the requested limit and shows if the limit has already changed again', async () => {
  const stub = buildStubNixie({
    'agents.list': { agents: [], defaultAgentID: null },
    'conversation.list': { items: [], next: null },
    'conversation.read-wake-limit': { times: 10, isDamaged: false },
    'conversation.set-wake-limit': null,
  });

  const rendered = renderLivePages({ module: threadsModule, path: '/threads', stub });
  const user = userEvent.setup();

  const settings = await rendered.findByRole('link', { name: 'Thread settings' });

  expect(stub.calls.some((call) => call.operation === 'conversation.read-wake-limit')).toBe(false);

  await user.click(settings);

  const limit = await rendered.findByRole('textbox', {
    name: 'Times in a row agents may wake each other',
  });

  expect(rendered.router.state.location.pathname).toBe('/thread-settings');

  await user.clear(limit);
  await user.type(limit, '12');

  stub.updateValue('conversation.read-wake-limit', { times: 13, isDamaged: false });

  await user.click(rendered.getByRole('button', { name: 'Save' }));
  await rendered.findByText('The limit changed again. Check the current value above.');

  expect(rendered.queryByText('Saved.')).toBeNull();

  expect({
    writes: stub.calls
      .filter((call) => call.operation === 'conversation.set-wake-limit')
      .map((call) => call.input),
  }).toStrictEqual({ writes: [{ times: 12 }] });

  expect(limit).toHaveValue('13');

  await user.click(rendered.getByRole('link', { name: 'Back to threads' }));
  await rendered.findByRole('heading', { name: 'Threads' });

  expect(rendered.router.state.location.pathname).toBe('/threads');
});

test('it opens scheduled threads from the thread list', async () => {
  const stub = buildStubNixie({
    'agents.list': { agents: [], defaultAgentID: null },
    'conversation.list': { items: [], next: null },
  });

  const rendered = renderWithRouter(<ThreadsPage />, {
    nixie: stub.nixie,
    modules: [scheduledThreadsModule],
  });

  const user = userEvent.setup();

  const scheduled = await rendered.findByRole('link', { name: 'Scheduled threads' });

  await user.click(scheduled);

  await waitFor(() => {
    expect(rendered.router.state.location.pathname).toBe('/threads/scheduled');
  });
});

test('it shows the conversation once the threads load, so its link never moves under your click', async () => {
  const stub = buildStubNixie({
    'agents.list': { agents: [], defaultAgentID: null },
    'conversation.list': { items: [], next: null },
  });

  const gate = stub.hold('conversation.list');
  const rendered = renderWithRouter(<ThreadsPage />, { nixie: stub.nixie });

  await rendered.findByText('Loading threads…');

  const early = rendered.queryByRole('link', { name: 'Conversation' });

  gate.resolve();

  const link = await rendered.findByRole('link', { name: 'Conversation' });

  expect({ early, loading: rendered.queryByText('Loading threads…') }).toStrictEqual({
    early: null,
    loading: null,
  });

  expect(link).toHaveAttribute('href', '/');
});
