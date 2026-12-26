import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { TaskNotices } from './task-notices.tsx';

test.each([
  ['undone', 'Undone'],
  ['changed-since', 'Changed since'],
] as const)('it offers no undo of a change that is %s, and says so', async (undo, text) => {
  const stub = buildStubNixie({});

  const rendered = renderWithRouter(
    <TaskNotices
      notices={[
        {
          changeID: 'change-1',
          taskID: 'task-1',
          name: 'Water the ferns',
          isUnreadable: false,
          isOngoing: true,
          atMs: 1_800_000_000_000,
          kind: 'scheduled',
          startsWhen: 'each Monday',
          nextAtMs: null,
          undo,
        },
      ]}
    />,
    { nixie: stub.nixie },
  );

  const line = await rendered.findByRole('listitem');

  expect({ text: line.textContent, undo: rendered.queryByRole('button') }).toStrictEqual({
    text: `Scheduled: Water the ferns, each Monday · ${text}`,
    undo: null,
  });
});

test('it says that an undo did not go through, and offers it again', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({}, { 'tasks.undo': { kind: 'stopped', hasBegun: false } });

  const rendered = renderWithRouter(
    <TaskNotices
      notices={[
        {
          changeID: 'change-1',
          taskID: 'task-1',
          name: 'Water the ferns',
          isUnreadable: false,
          isOngoing: true,
          atMs: 1_800_000_000_000,
          kind: 'scheduled',
          startsWhen: 'each Monday',
          nextAtMs: null,
          undo: 'available',
        },
      ]}
    />,
    { nixie: stub.nixie },
  );

  const button = await rendered.findByRole('button', { name: 'Undo' });

  await user.click(button);

  await expect(rendered.findByRole('alert')).resolves.toHaveTextContent(
    /^The undo did not go through\. nixie is stopping or has not started\./u,
  );

  expect(rendered.getByRole('button', { name: 'Undo' })).toBeEnabled();
});

test('it warns before the undo of a stop, and offers the rules that the undo took back', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'tasks.undo': {
      taskID: 'task-1',
      rules: {
        changes: ['Let it use shed_dig'],
        mayStillAsk: [],
        refused: [],
        refusedPlaces: [],
        elsewhere: '',
      },
    },
  });

  const rendered = renderWithRouter(
    <TaskNotices
      notices={[
        {
          changeID: 'change-1',
          taskID: 'task-1',
          name: 'Water the ferns',
          isUnreadable: false,
          isOngoing: true,
          atMs: 1_800_000_000_000,
          kind: 'removed',
          startsWhen: null,
          nextAtMs: null,
          undo: 'available',
        },
      ]}
    />,
    { nixie: stub.nixie },
  );

  const line = await rendered.findByRole('listitem', { name: 'Stopped: Water the ferns' });

  const before = line.textContent;

  await user.click(rendered.getByRole('button', { name: 'Undo' }));
  await rendered.findByRole('link', { name: 'Answer in Approvals' });

  expect({ before, undone: stub.calls }).toStrictEqual({
    before: 'Stopped: Water the ferns · An undo starts it again without what it remembered. Undo',
    undone: [expect.objectContaining({ operation: 'tasks.undo', input: { changeID: 'change-1' } })],
  });
});
