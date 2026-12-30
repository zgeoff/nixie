import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { agentsModule, modelsModule } from '../../../modules/index.ts';
import { LiveProvider } from '../../../system/live/live-provider.tsx';
import { buildLiveStreams } from '../../../system/test-utils/build-live-streams.ts';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../../system/test-utils/render-with-router.tsx';
import { UnsentProvider } from '../../../system/unsent/unsent-provider.tsx';
import { NewThreadPage } from './new-thread-page.tsx';
import { ThreadDraftsProvider } from './thread-drafts-provider.tsx';
import { threadsModule } from './threads-module.tsx';

test('it opens the new thread after sending its chosen model and pasted first message', async () => {
  const stub = buildStubNixie({
    'agents.list': {
      agents: [
        { agentID: 'agent-larch', name: 'Larch', state: 'active', isOriginal: true },
        { agentID: 'agent-spruce', name: 'Spruce', state: 'active', isOriginal: false },
      ],
      defaultAgentID: 'agent-spruce',
    },
    'models.list': { models: [{ name: 'clear', about: 'Answers quickly.' }] },
    'conversation.create-thread': {
      threadID: 'orchard',
      messageID: 'opening',
      wakes: true,
      wakeLimitReached: false,
    },
  });

  const streams = buildLiveStreams();

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <ThreadDraftsProvider>
          <NewThreadPage />
        </ThreadDraftsProvider>
      </UnsentProvider>
    </LiveProvider>,
    {
      modules: [threadsModule, agentsModule, modelsModule],
      nixie: { ...stub.nixie, client: { ...stub.nixie.client, follow: streams.clientFollow } },
    },
  );

  const user = userEvent.setup();

  await rendered.findByRole('option', { name: 'Larch' });
  await user.selectOptions(rendered.getByLabelText('Agent'), 'agent-larch');
  await rendered.findByRole('option', { name: 'clear' });
  await user.selectOptions(rendered.getByLabelText('Model'), 'clear');
  await user.click(rendered.getByRole('textbox', { name: 'Message' }));
  await user.paste('Row 2 has clay.');
  await user.click(rendered.getByRole('button', { name: 'Start thread' }));

  await waitFor(() => {
    expect({
      path: rendered.router.state.location.pathname,
      inputs: stub.calls
        .filter((call) => call.operation === 'conversation.create-thread')
        .map((call) => call.input),
    }).toStrictEqual({
      path: '/threads/orchard',
      inputs: [
        {
          agentID: 'agent-larch',
          model: 'clear',
          message: 'Row 2 has clay.',
          pasted: [{ start: 0, end: 15, source: 'pasted' }],
          zone: expect.any(String),
          writtenAtMs: 1_800_000_000_000,
        },
      ],
    });
  });
});

test('it says that the agents did not load, and offers them once you load them again', async () => {
  const stub = buildStubNixie(
    { 'models.list': { models: [] } },
    { 'agents.list': { kind: 'failed', actionID: 'action-1', reason: 'the disk is full' } },
  );

  const streams = buildLiveStreams();

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <ThreadDraftsProvider>
          <NewThreadPage />
        </ThreadDraftsProvider>
      </UnsentProvider>
    </LiveProvider>,
    {
      modules: [threadsModule, agentsModule, modelsModule],
      nixie: { ...stub.nixie, client: { ...stub.nixie.client, follow: streams.clientFollow } },
    },
  );

  const user = userEvent.setup();

  const alert = await rendered.findByRole('alert');

  const failure = alert.textContent;

  stub.updateValue('agents.list', {
    agents: [{ agentID: 'agent-larch', name: 'Larch', state: 'active', isOriginal: true }],
    defaultAgentID: 'agent-larch',
  });

  await user.click(rendered.getByRole('button', { name: 'Load them again' }));
  await rendered.findByRole('option', { name: 'Larch' });

  expect({ failure, alerts: rendered.queryAllByRole('alert') }).toStrictEqual({
    failure: 'The agents did not load. Load them again',
    alerts: [],
  });
});
