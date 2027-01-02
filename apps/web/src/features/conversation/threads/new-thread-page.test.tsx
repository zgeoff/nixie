import { expect, test } from 'bun:test';
import { act, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { agentsModule, modelsModule } from '../../../modules/index.ts';
import { burstQuietMs } from '../../../system/live/create-burst-gatherer.ts';
import { LiveProvider } from '../../../system/live/live-provider.tsx';
import type { WebModule } from '../../../system/modules/types.ts';
import { buildLiveStreams } from '../../../system/test-utils/build-live-streams.ts';
import { buildMockWireEvent } from '../../../system/test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../../../system/test-utils/build-stub-timer.ts';
import { renderWithRouter } from '../../../system/test-utils/render-with-router.tsx';
import { UnsentProvider } from '../../../system/unsent/unsent-provider.tsx';
import { NewThreadPage } from './new-thread-page.tsx';
import { ThreadDraftsProvider } from './thread-drafts-provider.tsx';
import { threadsModule } from './threads-module.tsx';

function setupTest(
  modules: readonly WebModule<string>[] = [threadsModule, agentsModule, modelsModule],
  page = <NewThreadPage />,
) {
  const stub = buildStubNixie({ 'models.list': { models: [] } });
  const streams = buildLiveStreams();
  const timer = buildStubTimer();

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <ThreadDraftsProvider>{page}</ThreadDraftsProvider>
      </UnsentProvider>
    </LiveProvider>,
    {
      modules,
      nixie: {
        ...stub.nixie,
        startTimer: timer.startTimer,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
      },
    },
  );

  const user = userEvent.setup();

  return { stub, streams, rendered, user, timer };
}

test.each(['models.settings-changed', 'events.erased'])(
  'it keeps a draft editable when another tab removes its model through %s',
  async (eventKind) => {
    const ctx = setupTest();

    ctx.stub.updateValue('agents.list', {
      agents: [{ agentID: 'agent-cedar', name: 'Cedar', state: 'active', isOriginal: true }],
      defaultAgentID: 'agent-cedar',
    });

    ctx.stub.updateValue('models.list', { models: [{ name: 'swift', about: 'Short replies.' }] });

    await ctx.rendered.findByRole('option', { name: 'swift' });
    await ctx.user.selectOptions(ctx.rendered.getByLabelText('Model'), 'swift');

    await ctx.user.type(
      ctx.rendered.getByRole('textbox', { name: 'Message' }),
      'How tall is a fir?',
    );

    // Opening the stream refreshes the list too. Wait for that read before removing the choice.
    ctx.stub.updateValue('models.list', {
      models: [
        { name: 'swift', about: 'Short replies.' },
        { name: 'steady', about: 'Long reports.' },
      ],
    });

    ctx.streams.opened[0]?.push({ kind: 'opened', feedID: 'moss', headSeq: 0 });

    await ctx.rendered.findByRole('option', { name: 'steady' });

    expect(ctx.rendered.getByRole('button', { name: 'Start thread' })).toBeEnabled();

    ctx.stub.updateValue('models.list', { models: [] });

    ctx.streams.opened[0]?.push({
      kind: 'event',
      event: buildMockWireEvent({
        eventKind,
        subject: { type: 'models.settings', id: 'moss-settings' },
      }),
    });

    await waitFor(() => {
      act(() => {
        ctx.timer.advance(burstQuietMs);
      });

      expect(ctx.rendered.getByRole('alert')).toHaveTextContent('Choose another model');
    });

    const input = ctx.rendered.getByRole('textbox', { name: 'Message' });

    await ctx.user.click(input);
    await ctx.user.keyboard('{Enter}');

    expect(
      ctx.stub.calls.filter((call) => call.operation === 'conversation.create-thread'),
    ).toStrictEqual([]);

    expect(input).toHaveValue('How tall is a fir?');
    expect(ctx.rendered.getByRole('button', { name: 'Start thread' })).toBeDisabled();

    await ctx.user.selectOptions(ctx.rendered.getByLabelText('Model'), '');

    expect(ctx.rendered.getByRole('button', { name: 'Start thread' })).toBeEnabled();
    expect(ctx.rendered.queryByRole('alert')).toBeNull();
  },
);

test('it restores the chosen recipient and model with the message when you return', async () => {
  const page = <NewThreadPage />;

  const DraftPages = () => {
    const [isWriting, setWriting] = useState(true);

    return (
      <>
        <button
          type="button"
          onClick={() => {
            setWriting(!isWriting);
          }}
        >
          {isWriting ? 'Leave' : 'Return'}
        </button>
        {isWriting ? page : null}
      </>
    );
  };

  const ctx = setupTest(undefined, <DraftPages />);

  ctx.stub.updateValue('agents.list', {
    agents: [
      { agentID: 'agent-ash', name: 'Ash', state: 'active', isOriginal: true },
      { agentID: 'agent-olive', name: 'Olive', state: 'active', isOriginal: false },
    ],
    defaultAgentID: 'agent-ash',
  });

  ctx.stub.updateValue('models.list', { models: [{ name: 'light', about: 'Short replies.' }] });

  await ctx.rendered.findByRole('option', { name: 'Olive' });
  await ctx.user.selectOptions(ctx.rendered.getByLabelText('Agent'), 'agent-olive');
  await ctx.rendered.findByRole('option', { name: 'light' });
  await ctx.user.selectOptions(ctx.rendered.getByLabelText('Model'), 'light');
  await ctx.user.type(ctx.rendered.getByRole('textbox', { name: 'Message' }), 'Trace the river.');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Leave' }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Return' }));

  expect(ctx.rendered.getByRole('textbox', { name: 'Message' })).toHaveValue('Trace the river.');
  expect(ctx.rendered.getByLabelText('Agent')).toHaveValue('agent-olive');
  expect(ctx.rendered.getByLabelText('Model')).toHaveValue('light');

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Leave' }));

  ctx.stub.updateValue('models.list', { models: [] });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Return' }));
  await ctx.rendered.findByRole('alert');

  const draft = ctx.rendered.getByRole('textbox', { name: 'Message' });

  await ctx.user.click(draft);
  await ctx.user.keyboard('{Enter}');

  expect(draft).toHaveValue('Trace the river.');
  expect(ctx.rendered.getByRole('button', { name: 'Start thread' })).toBeDisabled();
});

test.each(['Enter', 'Start thread'])(
  'it keeps the first message in place until the thread opens with %s',
  async (submit) => {
    const ctx = setupTest();
    const gate = ctx.stub.hold('conversation.create-thread');

    ctx.stub.updateValue('agents.list', {
      agents: [
        { agentID: 'agent-pine', name: 'Pine', state: 'active', isOriginal: true },
        { agentID: 'agent-beech', name: 'Beech', state: 'active', isOriginal: false },
      ],
      defaultAgentID: 'agent-pine',
    });

    ctx.stub.updateValue('models.list', {
      models: [{ name: 'drift', about: 'Everyday replies.' }],
    });

    ctx.stub.updateValue('conversation.create-thread', {
      threadID: 'river',
      messageID: 'first',
      wakes: true,
      wakeLimitReached: false,
    });

    await ctx.rendered.findByRole('option', { name: 'Beech' });
    await ctx.user.selectOptions(ctx.rendered.getByLabelText('Agent'), 'agent-beech');
    await ctx.rendered.findByRole('option', { name: 'drift' });
    await ctx.user.selectOptions(ctx.rendered.getByLabelText('Model'), 'drift');

    const field = ctx.rendered.getByRole('textbox', { name: 'Message' });
    const button = ctx.rendered.getByRole('button', { name: 'Start thread' });

    await ctx.user.type(field, 'Which footpath follows the river?');

    await (submit === 'Enter' ? ctx.user.keyboard('{Enter}') : ctx.user.click(button));

    try {
      await waitFor(() => {
        expect(ctx.stub.calls.some((call) => call.operation === 'conversation.create-thread')).toBe(
          true,
        );
      });

      expect(field).toBeInTheDocument();
      expect(field).toHaveValue('Which footpath follows the river?');
      expect(button).toBeDisabled();
      expect(ctx.rendered.getByLabelText('Agent')).toHaveValue('agent-beech');
      expect(ctx.rendered.getByLabelText('Model')).toHaveValue('drift');
      expect(ctx.rendered.getByRole('status')).toHaveTextContent('Sending…');
    } finally {
      gate.resolve();
    }

    await waitFor(() => {
      expect(ctx.rendered.router.state.location.pathname).toBe('/threads/river');
    });

    expect(
      ctx.stub.calls.filter((call) => call.operation === 'conversation.create-thread'),
    ).toHaveLength(1);
  },
);

test('it starts a fresh draft with the defaults after discarding a refused message', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', {
    agents: [
      { agentID: 'agent-ash', name: 'Ash', state: 'active', isOriginal: true },
      { agentID: 'agent-olive', name: 'Olive', state: 'active', isOriginal: false },
    ],
    defaultAgentID: 'agent-ash',
  });

  ctx.stub.updateValue('models.list', { models: [{ name: 'light', about: 'Short replies.' }] });

  ctx.stub.updateResult('conversation.create-thread', {
    kind: 'failed',
    actionID: 'action-2',
    reason: 'Out of space',
  });

  await ctx.rendered.findByRole('option', { name: 'Olive' });
  await ctx.user.selectOptions(ctx.rendered.getByLabelText('Agent'), 'agent-olive');
  await ctx.rendered.findByRole('option', { name: 'light' });
  await ctx.user.selectOptions(ctx.rendered.getByLabelText('Model'), 'light');

  await ctx.user.type(
    ctx.rendered.getByRole('textbox', { name: 'Message' }),
    'List the crossings.{Enter}',
  );

  const discard = await ctx.rendered.findByRole('button', { name: 'Discard' });

  await ctx.user.click(discard);

  expect(ctx.rendered.getByLabelText('Agent')).toHaveDisplayValue('Ash (default)');
  expect(ctx.rendered.getByLabelText('Model')).toHaveValue('');
});

test('it can send just a file through the default when neither picker is installed', async () => {
  const ctx = setupTest([threadsModule]);

  ctx.stub.updateValue('conversation.create-thread', {
    threadID: 'files',
    messageID: 'first',
    wakes: true,
    wakeLimitReached: false,
  });

  const attach = await ctx.rendered.findByLabelText('Attach or dictate');

  await ctx.user.click(attach);

  await ctx.user.upload(
    ctx.rendered.getByLabelText('File'),
    new File(['Pond'], 'map.txt', { type: 'text/plain' }),
  );

  await ctx.rendered.findByText('map.txt');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Start thread' }));

  await waitFor(() => {
    expect(ctx.rendered.router.state.location.pathname).toBe('/threads/files');
  });

  expect(ctx.stub.calls.map((call) => call.input)).toStrictEqual([
    { message: '', files: ['file-1'], zone: expect.any(String), writtenAtMs: 1_800_000_000_000 },
  ]);
});

test('it clears a model override when you switch to an agent whose models cannot be read', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', {
    agents: [
      { agentID: 'agent-oak', name: 'Oak', state: 'active', isOriginal: true },
      { agentID: 'agent-maple', name: 'Maple', state: 'active', isOriginal: false },
    ],
    defaultAgentID: 'agent-oak',
  });

  ctx.stub.updateValue('models.list', { models: [{ name: 'wide', about: 'Reads long files.' }] });

  await ctx.rendered.findByRole('option', { name: 'wide' });
  await ctx.user.selectOptions(ctx.rendered.getByLabelText('Model'), 'wide');

  ctx.stub.updateResult('models.list', { kind: 'unreachable', operation: 'models.list' });

  await ctx.user.selectOptions(ctx.rendered.getByLabelText('Agent'), 'agent-maple');
  await ctx.rendered.findByRole('button', { name: 'Reload model choices' });

  expect(ctx.rendered.getByLabelText('Model')).toHaveValue('');
  expect(ctx.rendered.queryByRole('option', { name: 'wide' })).toBeNull();
});

test('it keeps the draft and shows the default model when a slow agent list arrives', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('agents.list');

  ctx.stub.updateValue('agents.list', {
    agents: [
      { agentID: 'agent-pine', name: 'Pine', state: 'active', isOriginal: true, model: 'swift' },
    ],
    defaultAgentID: 'agent-pine',
  });

  await ctx.rendered.findByText('Loading agents…');

  const message = ctx.rendered.getByRole('textbox', { name: 'Message' });

  await ctx.user.type(message, 'North{Shift>}{Enter}{/Shift}South');

  gate.resolve();

  await ctx.rendered.findByRole('option', { name: 'swift (default)', selected: true });

  expect(message).toHaveValue('North\nSouth');
  expect(message).toHaveFocus();
});

test('it opens the new thread after sending its chosen model and pasted first message', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', {
    agents: [
      { agentID: 'agent-larch', name: 'Larch', state: 'active', isOriginal: true },
      { agentID: 'agent-spruce', name: 'Spruce', state: 'active', isOriginal: false },
    ],
    defaultAgentID: 'agent-spruce',
  });

  ctx.stub.updateValue('models.list', { models: [{ name: 'clear', about: 'Answers quickly.' }] });

  ctx.stub.updateValue('conversation.create-thread', {
    threadID: 'orchard',
    messageID: 'opening',
    wakes: true,
    wakeLimitReached: false,
  });

  await ctx.rendered.findByRole('option', { name: 'Larch' });
  await ctx.user.selectOptions(ctx.rendered.getByLabelText('Agent'), 'agent-larch');
  await ctx.rendered.findByRole('option', { name: 'clear' });
  await ctx.user.selectOptions(ctx.rendered.getByLabelText('Model'), 'clear');
  await ctx.user.click(ctx.rendered.getByRole('textbox', { name: 'Message' }));
  await ctx.user.paste('Row 2 has clay.');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Start thread' }));

  await waitFor(() => {
    expect({
      path: ctx.rendered.router.state.location.pathname,
      inputs: ctx.stub.calls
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
  const ctx = setupTest();

  ctx.stub.updateResult('agents.list', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the disk is full',
  });

  const alert = await ctx.rendered.findByRole('alert');

  const failure = alert.textContent;

  ctx.stub.updateValue('agents.list', {
    agents: [{ agentID: 'agent-larch', name: 'Larch', state: 'active', isOriginal: true }],
    defaultAgentID: 'agent-larch',
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Load them again' }));
  await ctx.rendered.findByRole('option', { name: 'Larch' });

  expect({ failure, alerts: ctx.rendered.queryAllByRole('alert') }).toStrictEqual({
    failure: 'The agents did not load. Load them again',
    alerts: [],
  });
});

test('it keeps the first message when no agent can reply', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', {
    agents: [{ agentID: 'agent-birch', name: 'Birch', state: 'retired', isOriginal: false }],
    defaultAgentID: null,
  });

  const message = await ctx.rendered.findByRole('textbox', { name: 'Message' });

  await ctx.user.type(message, 'Which trail opens first?{Enter}');

  expect(message).toHaveValue('Which trail opens first?');
  expect(ctx.rendered.getByRole('button', { name: 'Start thread' })).toBeDisabled();
  expect(ctx.rendered.getByRole('alert')).toHaveTextContent('No active agents');
});

test('it keeps a retired recipient visible until you choose a replacement', async () => {
  const ctx = setupTest();

  const original = {
    agentID: 'agent-fir',
    name: 'Fir',
    state: 'active',
    isOriginal: true,
  } as const;

  const other = { agentID: 'agent-yew', name: 'Yew', state: 'active', isOriginal: false } as const;

  ctx.stub.updateValue('agents.list', {
    agents: [original, other],
    defaultAgentID: original.agentID,
  });

  await ctx.rendered.findByRole('option', { name: 'Yew' });

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'forest-feed' });
  const agent = ctx.rendered.getByRole('combobox', { name: 'Agent' });

  await ctx.user.selectOptions(agent, other.agentID);

  const message = ctx.rendered.getByRole('textbox', { name: 'Message' });

  await ctx.user.type(message, 'Which map should I take?');

  ctx.stub.updateValue('agents.list', {
    agents: [original, { ...other, state: 'retired' }],
    defaultAgentID: original.agentID,
  });

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({
      eventKind: 'agents.agent-retired',
      subject: { type: 'agents.agent', id: other.agentID },
    }),
  });

  await ctx.rendered.findByRole('alert');
  await ctx.user.keyboard('{Enter}');

  expect(agent).toHaveDisplayValue('Unavailable agent');
  expect(message).toHaveValue('Which map should I take?');
  expect(ctx.rendered.getByRole('button', { name: 'Start thread' })).toBeDisabled();
});

test('it keeps the chosen agent and model on a refused message and sends it again', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', {
    agents: [{ agentID: 'agent-elm', name: 'Elm', state: 'active', isOriginal: true }],
    defaultAgentID: 'agent-elm',
  });

  ctx.stub.updateValue('models.list', { models: [{ name: 'quick', about: 'Short replies.' }] });

  ctx.stub.updateResult('conversation.create-thread', {
    kind: 'failed',
    actionID: 'action-4',
    reason: 'Storage full',
  });

  await ctx.rendered.findByRole('option', { name: 'Elm' });
  await ctx.user.selectOptions(ctx.rendered.getByLabelText('Agent'), 'agent-elm');
  await ctx.rendered.findByRole('option', { name: 'quick' });
  await ctx.user.selectOptions(ctx.rendered.getByLabelText('Model'), 'quick');

  await ctx.user.type(
    ctx.rendered.getByRole('textbox', { name: 'Message' }),
    'Plan the walk.{Enter}',
  );

  const retry = await ctx.rendered.findByRole('button', { name: 'Send' });

  const recipient = ctx.rendered.getByText('To Elm using quick').textContent;

  ctx.stub.updateValue('conversation.create-thread', {
    threadID: 'trail',
    messageID: 'opening',
    wakes: true,
    wakeLimitReached: false,
  });

  await ctx.user.click(retry);

  await waitFor(() => {
    expect(ctx.rendered.router.state.location.pathname).toBe('/threads/trail');
  });

  const input = {
    agentID: 'agent-elm',
    model: 'quick',
    message: 'Plan the walk.',
    zone: expect.any(String),
    writtenAtMs: 1_800_000_000_000,
  };

  expect({
    recipient,
    attempts: ctx.stub.calls
      .filter((call) => call.operation === 'conversation.create-thread')
      .map((call) => call.input),
  }).toStrictEqual({ recipient: 'To Elm using quick', attempts: [input, input] });
});

test('it accepts the server default once when you press Enter twice with no named models', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', {
    agents: [
      { agentID: 'agent-cedar', name: 'Cedar', state: 'active', isOriginal: true },
      { agentID: 'agent-alder', name: 'Alder', state: 'active', isOriginal: false },
    ],
    defaultAgentID: 'agent-alder',
  });

  const gate = ctx.stub.hold('conversation.create-thread');

  ctx.stub.updateValue('conversation.create-thread', {
    threadID: 'walk',
    messageID: 'opening',
    wakes: true,
    wakeLimitReached: false,
  });

  await ctx.rendered.findByRole('option', { name: 'Alder (default)', selected: true });

  await ctx.user.type(
    ctx.rendered.getByRole('textbox', { name: 'Message' }),
    'Where should we stop?{Enter}{Enter}',
  );

  await ctx.rendered.findByText('Sending…');

  gate.resolve();

  await waitFor(() => {
    expect(ctx.rendered.router.state.location.pathname).toBe('/threads/walk');
  });

  expect(
    ctx.stub.calls
      .filter((call) => call.operation === 'conversation.create-thread')
      .map((call) => call.input),
  ).toStrictEqual([
    { message: 'Where should we stop?', zone: expect.any(String), writtenAtMs: 1_800_000_000_000 },
  ]);
});
