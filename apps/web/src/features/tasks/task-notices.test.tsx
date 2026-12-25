import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { TaskNotices } from './task-notices.tsx';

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
