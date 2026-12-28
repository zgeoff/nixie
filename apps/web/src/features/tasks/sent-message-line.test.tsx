import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { SentMessageLine } from './sent-message-line.tsx';
import { buildMockRun } from './test-utils/build-mock-run.ts';
import { buildMockTask } from './test-utils/build-mock-task.ts';
import { buildMockWholeTask } from './test-utils/build-mock-whole-task.ts';
import type { SentMessage, Task } from './types.ts';

function setupTest() {
  const stub = buildStubNixie({
    'tasks.runs': {
      runs: [
        buildMockRun({
          threadID: 'tasks/task-1/start-1',
          openedAtMs: 1000,
          endedAtMs: 3000,
        }),
      ],
      passed: [],
      cursor: null,
    },
  });

  stub.updateValueByInput('threads.read', (input) => ({
    entries:
      pickField(input, 'threadID') === 'tasks/task-1/start-1'
        ? [
            {
              messageID: 'direct',
              atMs: 2000,
              who: 'others',
              sentBy: { thread: 'conversation' },
              text: 'Water now.',
              isCut: false,
            },
          ]
        : [],
    next: null,
  }));

  return {
    stub,
    updateTasks: (tasks: readonly Task[]) => {
      stub.updateValue('tasks.list', { otherWork: [], tasks: [...tasks] });
    },
    render: (message: Partial<SentMessage> = {}) =>
      renderWithRouter(
        <SentMessageLine
          message={{
            actionID: 'action-1',
            atMs: 1500,
            taskID: 'task-1',
            taskName: 'Fern watch',
            sentAtMs: 2000,
            messageID: 'direct',
            threadID: null,
            ...message,
          }}
        />,
        { nixie: stub.nixie },
      ),
  };
}

test('it names the task as it is called now, and opens its page at the message', async () => {
  const ctx = setupTest();

  ctx.updateTasks([buildMockTask({ name: 'Water the ferns' })]);
  ctx.stub.updateValue('tasks.read', buildMockWholeTask({ threadID: 'tasks/task-1' }));

  const rendered = ctx.render();

  const link = await rendered.findByRole('link', {
    name: 'Sent a message to the task “Water the ferns”',
  });

  await waitFor(() => {
    expect(link).toHaveAttribute('href', '/tasks/task-1#at-2000');
  });
});

test('it opens the earlier start of a one-off that the message went to', async () => {
  const ctx = setupTest();

  ctx.updateTasks([buildMockTask({ isOngoing: false })]);

  const rendered = ctx.render();

  const link = await rendered.findByRole('link', { name: /^Sent a message/u });

  await waitFor(() => {
    expect(link).toHaveAttribute('href', '/tasks/task-1?thread=tasks%2Ftask-1%2Fstart-1#at-2000');
  });
});

test('it opens the earlier thread of an ongoing task whose stop was undone', async () => {
  const ctx = setupTest();

  ctx.updateTasks([buildMockTask()]);
  ctx.stub.updateValue('tasks.read', buildMockWholeTask({ threadID: 'tasks/task-1/again-1' }));

  const rendered = ctx.render();

  const link = await rendered.findByRole('link', { name: /^Sent a message/u });

  await waitFor(() => {
    expect(link).toHaveAttribute('href', '/tasks/task-1?thread=tasks%2Ftask-1%2Fstart-1#at-2000');
  });
});

test('it opens the original thread for a quiet message before a stop and a later run', async () => {
  const ctx = setupTest();

  ctx.updateTasks([buildMockTask()]);
  ctx.stub.updateValue('tasks.read', buildMockWholeTask({ threadID: 'tasks/task-1/again' }));

  ctx.stub.updateValue('tasks.runs', {
    runs: [buildMockRun({ threadID: 'tasks/task-1/again', openedAtMs: 3000 })],
    passed: [],
    cursor: null,
  });

  ctx.stub.updateValue('threads.read', {
    entries: [
      {
        messageID: 'direct',
        atMs: 2000,
        who: 'others',
        sentBy: { thread: 'conversation' },
        text: 'Water now.',
        isCut: false,
      },
    ],
    next: null,
  });

  const rendered = ctx.render();

  await waitFor(() => {
    expect(rendered.getByRole('link')).toHaveAttribute(
      'href',
      '/tasks/task-1?thread=tasks%2Ftask-1#at-2000',
    );
  });
});

test('it opens a quiet thread between two reopens even when it had no run', async () => {
  const ctx = setupTest();

  ctx.updateTasks([buildMockTask()]);

  const rendered = ctx.render({ threadID: 'tasks/task-1/quiet' });

  const link = await rendered.findByRole('link', { name: /^Sent a message/u });

  expect(link).toHaveAttribute('href', '/tasks/task-1?thread=tasks%2Ftask-1%2Fquiet#at-2000');
});

test('it looks for no earlier thread of an ongoing task that kept its first', async () => {
  const ctx = setupTest();

  ctx.updateTasks([buildMockTask()]);
  ctx.stub.updateValue('tasks.read', buildMockWholeTask({ threadID: 'tasks/task-1' }));

  const rendered = ctx.render();

  await rendered.findByRole('link', { name: /^Sent a message/u });

  await waitFor(() => {
    expect(ctx.stub.calls.map((call) => call.operation)).toStrictEqual([
      'tasks.list',
      'tasks.read',
    ]);
  });
});

test.each([
  { text: 'Water now.', href: '/tasks/task-1?thread=tasks%2Ftask-1%2Fstart-1#at-3000' },
  {
    text: '<tool-result source="untrusted" fence="f">\nWater now.\n</tool-result fence="f">',
    href: '/tasks/task-1?thread=tasks%2Ftask-1%2Fstart-1#at-3000',
  },
  { text: null, href: '/tasks/task-1' },
])('it keeps a queued send and links directly only to a readable delivery ($text)', async (row) => {
  const ctx = setupTest();

  ctx.updateTasks([buildMockTask({ isOngoing: false })]);

  ctx.stub.updateValue('tasks.runs', {
    runs: [buildMockRun({ openedAtMs: 3000, endedAtMs: 4000 })],
    passed: [],
    cursor: null,
  });

  ctx.stub.updateValue('threads.read', {
    entries: [
      {
        messageID: 'delivery',
        atMs: 3000,
        who: 'others',
        sentBy: { thread: 'conversation' },
        text: row.text,
        isCut: false,
      },
    ],
    next: null,
  });

  const rendered = ctx.render({ messageID: null });

  await waitFor(() => {
    expect(ctx.stub.calls.map((call) => call.operation)).toContain('threads.read');
    expect(rendered.queryByRole('link')?.getAttribute('href') ?? null).toBe(row.href);
  });
});

test("it opens the page alone for a message that waits for the task's next start", async () => {
  const ctx = setupTest();

  ctx.updateTasks([buildMockTask({ isOngoing: false })]);

  const rendered = ctx.render({ messageID: null });

  const link = await rendered.findByRole('link', { name: /^Sent a message/u });

  expect(link).toHaveAttribute('href', '/tasks/task-1');
});

test.each([
  ['is gone from the list', []],
  ['has lost its name', [buildMockTask({ name: null })]],
])('it keeps the sending action’s label without a link once the task %s', async (_title, tasks) => {
  const ctx = setupTest();

  ctx.updateTasks(tasks);

  const rendered = ctx.render();

  await waitFor(() => {
    expect(ctx.stub.calls).toHaveLength(1);
    expect(rendered.getByText('Sent a message to the task “Fern watch”')).toBeVisible();
    expect(rendered.queryByRole('link')).toBeNull();
  });
});
