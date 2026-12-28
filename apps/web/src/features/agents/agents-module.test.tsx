import { expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import { ActivityPage } from '../../system/activity/activity-page.tsx';
import { burstQuietMs } from '../../system/live/create-burst-gatherer.ts';
import { LiveProvider } from '../../system/live/live-provider.tsx';
import { buildLiveStreams } from '../../system/test-utils/build-live-streams.ts';
import { buildMockActionRecord } from '../../system/test-utils/build-mock-action-record.ts';
import { buildMockWireEvent } from '../../system/test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { agentsModule } from './agents-module.ts';

function setupTest(label: string | null) {
  const streams = buildLiveStreams();
  const timer = buildStubTimer();
  const actorID = 'actor-agent';

  // What kernel.actors answers while the agent has this label, or none.
  const buildActors = (name: string | null) =>
    name === null ? [] : [{ id: actorID, role: 'assistant' as const, label: name }];

  const stub = buildStubNixie({
    'kernel.actors': buildActors(label),
    'kernel.activity': {
      records: [buildMockActionRecord({ actorID })],
      nextAfterSeq: 1,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    },
  });

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <ActivityPage />
    </LiveProvider>,
    {
      nixie: {
        ...stub.nixie,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
        startTimer: timer.startTimer,
      },
      modules: [agentsModule],
    },
  );

  return {
    // Lets the page's gathered erases and batched reads run.
    passTime: () => {
      timer.advance(burstQuietMs);
    },

    // The line of the agent's action on the open page.
    readLine: async () => {
      const list = await rendered.findByRole('list', { name: 'Activity' });

      return within(list).findByRole('listitem');
    },

    // nixie changes what the actor is called, and says so on the live stream.
    changeAgent: (name: string | null, eventKind: string) => {
      stub.updateValue('kernel.actors', buildActors(name));

      streams.opened[0]?.push({
        kind: 'event',
        event: buildMockWireEvent({
          eventKind,
          subject: { type: 'agents.agent', id: 'agent-1' },
        }),
      });
    },
  };
}

test.each([
  { change: 'is registered', eventKind: 'agents.agent-written', from: null, to: 'Slate' },
  { change: 'is renamed', eventKind: 'agents.agent-edited', from: 'Kit', to: 'Slate' },
  { change: 'is retired', eventKind: 'agents.agent-retired', from: 'Kit', to: 'Kit (retired)' },
  { change: 'is forgotten', eventKind: 'events.erased', from: 'Kit', to: null },
])('it names who acted anew on an open page once an agent $change', async (row) => {
  const ctx = setupTest(row.from);

  const line = await ctx.readLine();

  await waitFor(() => {
    expect(line).toHaveTextContent(row.from ?? 'unknown');
  });

  ctx.changeAgent(row.to, row.eventKind);

  await waitFor(() => {
    ctx.passTime();

    expect(line).toHaveTextContent(row.to ?? 'unknown');
  });
});
