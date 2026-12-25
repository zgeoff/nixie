import { expect, test } from 'bun:test';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { RestoredTasks } from './restored-tasks.tsx';
import { buildMockTask } from './test-utils/build-mock-task.ts';

test('it lists what a restore cut while nixie waits for you to resume it', async () => {
  const stub = buildStubNixie({
    'kernel.status': {
      holds: [
        {
          subject: { type: 'kernel.everything', id: 'all' },
          reason: 'kernel.restored',
          sinceMs: 1_800_000_000_000,
        },
      ],
      failing: [],
      leftOut: [],
      refusedPlaces: [],
    },
    'tasks.list': { otherWork: [], tasks: [buildMockTask()] },
    'threads.read-restored': {
      copiedAtMs: 1_799_000_000_000,
      threads: [
        {
          threadID: 'tasks/task-1',
          kind: 'tasks.task',
          hasOpenRun: true,
          hasOpenStep: true,
          openActions: 1,
        },
      ],
    },
  });

  const rendered = renderWithRouter(<RestoredTasks />, { nixie: stub.nixie });

  await rendered.findByRole('link', { name: 'Water the ferns' });

  expect(rendered.getByRole('listitem')).toHaveTextContent(
    'Water the ferns · a step was open · 1 action waits for an outcome',
  );
});
