import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { TaskStopControl } from './task-stop-control.tsx';
import { buildMockAction } from './test-utils/build-mock-action.ts';
import { buildMockTask } from './test-utils/build-mock-task.ts';

test('it says what a stop cancels and what runs to its end, before you confirm', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'kernel.activity': {
      records: [
        buildMockAction({ id: 'a-1', result: 'asked', sentence: 'Dig a bed' }),
        buildMockAction({ id: 'a-2', result: 'sending', sentence: 'Order seeds', state: 'queued' }),
        buildMockAction({
          id: 'a-3',
          result: 'sending',
          sentence: 'Book the van',
          state: 'attempting',
        }),
      ],
      nextAfterSeq: 0,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    },
    'tasks.stop': { kind: 'stopped' },
  });

  const rendered = renderWithRouter(
    <TaskStopControl shownBy="tasks.list" task={buildMockTask()} />,
    { nixie: stub.nixie },
  );

  const stop = await rendered.findByRole('button', { name: 'Stop' });

  await user.click(stop);

  const cancels = await rendered.findByRole('list', { name: 'This cancels:' });

  const ends = rendered.getByRole('list', { name: 'These run to their end:' });
  const before = stub.calls.filter((call) => call.operation === 'tasks.stop').length;

  await user.click(rendered.getByRole('button', { name: 'Stop the task' }));

  expect({
    cancels: cancels.textContent,
    ends: ends.textContent,
    before,
    after: stub.calls.filter((call) => call.operation === 'tasks.stop').length,
  }).toStrictEqual({ cancels: 'Dig a bedOrder seeds', ends: 'Book the van', before: 0, after: 1 });
});
