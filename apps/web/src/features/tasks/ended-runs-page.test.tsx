import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { EndedRunsPage } from './ended-runs-page.tsx';
import { buildMockTask } from './test-utils/build-mock-task.ts';

test('it lists the runs that ended, with the times that were skipped, and filters by task and outcome', async () => {
  const user = userEvent.setup();

  const run = {
    taskID: 'task-1',
    name: 'Water the ferns',
    threadID: 'tasks/task-1/run-1',
    failure: null,
    turns: 2,
    dollars: 0.5,
    report: 'All watered.',
    isReportCut: false,
    openedAtMs: 1_800_000_000_000,
    startedBy: null,
  };

  const stub = buildStubNixie({
    'tasks.list': { otherWork: [], tasks: [buildMockTask()] },
    'tasks.runs': {
      runs: [
        { ...run, runID: 'run-2', outcome: 'open', endedAtMs: null },
        { ...run, runID: 'run-1', outcome: 'done', endedAtMs: 1_800_000_060_000 },
      ],
      passed: [
        {
          taskID: 'task-1',
          name: 'Water the ferns',
          dueAtMs: 1_799_000_000_000,
          cameAtMs: null,
          missed: 0,
          reason: 'held',
        },
      ],
      cursor: null,
    },
  });

  const rendered = renderWithRouter(<EndedRunsPage />, { nixie: stub.nixie });

  const runs = await rendered.findByRole('list', { name: 'Past runs' });

  await rendered.findByText('All watered.');

  const listed = runs.childElementCount;
  const passed = rendered.getByRole('region', { name: 'Late and skipped times' }).textContent;

  await user.selectOptions(rendered.getByRole('combobox', { name: 'Task' }), 'task-1');
  await user.selectOptions(rendered.getByRole('combobox', { name: 'Outcome' }), 'failed');

  expect({ listed, passed, last: stub.calls.at(-1) }).toStrictEqual({
    listed: 1,
    passed: expect.stringContaining('skipped, because the task was paused'),
    last: expect.objectContaining({
      operation: 'tasks.runs',
      input: { taskID: 'task-1', outcome: 'failed' },
    }),
  });
});
