import { expect, test } from 'bun:test';
import { useQueryClient } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { dropActionWords } from '../../system/activity/drop-action-words.ts';
import { burstQuietMs } from '../../system/live/create-burst-gatherer.ts';
import { LiveProvider } from '../../system/live/live-provider.tsx';
import { buildLiveStreams } from '../../system/test-utils/build-live-streams.ts';
import { buildMockWireEvent } from '../../system/test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import type { TimelineMessage } from '../../system/timeline/types.ts';
import { useThreadNotes } from '../../system/timeline/use-thread-notes.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { tasksModule } from './tasks-module.tsx';
import { buildMockActivityPage } from './test-utils/build-mock-activity-page.ts';
import { buildMockSentAction } from './test-utils/build-mock-sent-action.ts';
import { buildMockTask } from './test-utils/build-mock-task.ts';

interface TimelineProps {
  readonly threadID: string;
}

// A thread of two messages, whose earlier one loads on a press, with one message to a task sent after
// each.
function setupTest() {
  const streams = buildLiveStreams();
  const timer = buildStubTimer();
  const early = buildMockSentAction({ id: 'early', atMs: 1500 }, 'Moss watch');
  const late = buildMockSentAction({ id: 'late', atMs: 5500 }, 'Seed prices');

  const stub = buildStubNixie({
    'tasks.notices': { notices: [] },
    'tasks.list': {
      otherWork: [],
      tasks: [
        buildMockTask({ taskID: 'task-early', name: 'Moss watch' }),
        buildMockTask({ taskID: 'task-late', name: 'Seed prices' }),
      ],
    },
  });

  stub.updateValueByInput('kernel.activity', (input) =>
    buildMockActivityPage(
      [early, late].filter((record) => record.atMs >= Number(pickField(input, 'fromMs'))),
    ),
  );

  const messages: readonly TimelineMessage[] = [
    { messageID: 'question', atMs: 1000, place: 'opens-turn' },
    { messageID: 'follow-up', atMs: 5000, place: 'opens-turn' },
  ];

  const Timeline = (props: TimelineProps): ReactNode => {
    const queryClient = useQueryClient();
    const [isWhole, setWhole] = useState(false);
    const shown = isWhole ? messages : messages.slice(1);
    const notes = useThreadNotes(props.threadID, shown);

    return (
      <>
        <button type="button" onClick={() => void dropActionWords(queryClient, late.id)}>
          Forget action
        </button>
        <button
          onClick={() => {
            setWhole(true);
          }}
          type="button"
        >
          Show earlier messages
        </button>
        <ol>{shown.map((message) => notes.renderAfter(message.messageID))}</ol>
      </>
    );
  };

  return {
    stub,
    timer,
    user: userEvent.setup(),
    late,
    tell: (eventKind: string, type = 'tasks.task', id = 'subject-1') => {
      streams.opened[0]?.push({
        kind: 'event',
        event: buildMockWireEvent({ subject: { type, id }, eventKind }),
      });
    },
    render: (threadID: string) =>
      renderWithRouter(
        <LiveProvider onRefused={() => {}}>
          <Timeline threadID={threadID} />
        </LiveProvider>,
        {
          modules: [tasksModule],
          nixie: {
            ...stub.nixie,
            startTimer: timer.startTimer,
            client: { ...stub.nixie.client, follow: streams.clientFollow },
          },
        },
      ),
  };
}

test('it shows a line for each message to a task, as far back as the messages shown', async () => {
  const ctx = setupTest();
  const rendered = ctx.render('conversation');

  await rendered.findByRole('link', { name: /Seed prices/u });

  const before = rendered.getAllByRole('link').map((link) => link.textContent);

  await ctx.user.click(rendered.getByRole('button', { name: 'Show earlier messages' }));
  await rendered.findByRole('link', { name: /Moss watch/u });

  const after = rendered.getAllByRole('link').map((link) => link.textContent);

  expect({ before, after }).toStrictEqual({
    before: ['Sent a message to the task “Seed prices”'],
    after: ['Sent a message to the task “Moss watch”', 'Sent a message to the task “Seed prices”'],
  });
});

test("it shows none on a task's page, and reads no actions for it", async () => {
  const ctx = setupTest();
  const rendered = ctx.render('tasks/task-9');

  await rendered.findByRole('button', { name: 'Show earlier messages' });

  expect({
    links: rendered.queryAllByRole('link'),
    reads: ctx.stub.calls.filter((call) => call.operation === 'kernel.activity'),
  }).toStrictEqual({ links: [], reads: [] });
});

test.each(['threads.delivered', 'tasks.message-kept'])(
  'it shows a message once the stream tells of %s',
  async (eventKind) => {
    const ctx = setupTest();

    ctx.stub.updateValue('kernel.activity', buildMockActivityPage([]));

    const rendered = ctx.render('conversation');

    await waitFor(() => {
      expect(ctx.stub.calls.map((call) => call.operation)).toContain('kernel.activity');
    });

    ctx.stub.updateValue('kernel.activity', buildMockActivityPage([ctx.late]));
    ctx.tell(eventKind);

    const link = await rendered.findByRole('link', { name: /Seed prices/u });

    expect(link).toBeVisible();
  },
);

test('it drops the sent line when the page clears forgotten action words before a fresh read', async () => {
  const ctx = setupTest();
  const rendered = ctx.render('conversation');

  await rendered.findByRole('link', { name: /Seed prices/u });

  ctx.stub.hold('kernel.activity');

  await ctx.user.click(rendered.getByRole('button', { name: 'Forget action' }));

  await waitFor(() => {
    expect(rendered.queryByRole('link')).toBeNull();
  });
});

test('it drops forgotten action words while the page still reads earlier messages', async () => {
  const ctx = setupTest();
  const rendered = ctx.render('conversation');

  await rendered.findByRole('link', { name: /Seed prices/u });

  ctx.stub.hold('kernel.activity');

  await ctx.user.click(rendered.getByRole('button', { name: 'Show earlier messages' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Forget action' }));

  await waitFor(() => {
    expect(rendered.queryByRole('link')).toBeNull();
  });
});

test.each(['tasks.task', 'threads.message', 'kernel.action'])(
  'it leaves the sent line in place after an unrelated %s is forgotten',
  async (type) => {
    const ctx = setupTest();
    const rendered = ctx.render('conversation');

    await rendered.findByRole('link', { name: /Seed prices/u });

    ctx.stub.hold('kernel.activity');
    ctx.tell('events.erased', type);

    await ctx.user.click(rendered.getByRole('button', { name: 'Show earlier messages' }));

    ctx.timer.advance(burstQuietMs);

    expect(rendered.getByRole('link', { name: /Seed prices/u })).toBeVisible();
  },
);

test('it takes a forgotten name away while it still reads for earlier messages', async () => {
  const ctx = setupTest();
  const rendered = ctx.render('conversation');

  await rendered.findByRole('link', { name: /Seed prices/u });

  ctx.stub.hold('kernel.activity');

  await ctx.user.click(rendered.getByRole('button', { name: 'Show earlier messages' }));

  expect(rendered.getByRole('link', { name: /Seed prices/u })).toBeVisible();

  ctx.tell('events.erased', 'kernel.action', ctx.late.id);

  await waitFor(() => {
    expect(rendered.queryByRole('link')).toBeNull();
  });
});
