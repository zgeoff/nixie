import { expect, test } from 'bun:test';
import { CatchUpContext } from '../../system/live/catch-up-context.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { TasksPage } from './tasks-page.tsx';
import { buildMockTask } from './test-utils/build-mock-task.ts';

test("it shows a failed task's last error as plain text, without the marks for the model", async () => {
  const stub = buildStubNixie({
    'tasks.list': {
      otherWork: [],
      tasks: [
        buildMockTask({
          name: 'Compare kettles',
          state: 'failed',
          isOngoing: false,
          report:
            'nixie could not answer: the model provider refused the request (invalid_request). The last error:\n<tool-result source="untrusted" fence="3f9a51c07be2">\nthe kettle model refused it\n</tool-result fence="3f9a51c07be2">',
          endedAtMs: 1_800_000_060_000,
        }),
      ],
    },
  });

  const rendered = render(<TasksPage />, { nixie: stub.nixie });

  const report = await rendered.findByText(/The last error:/u);

  expect(report.textContent).toBe(
    'nixie could not answer: the model provider refused the request (invalid_request). The last error:\nthe kettle model refused it',
  );
});

test('it says what keeps a task from working, and when it comes next', async () => {
  const stub = buildStubNixie({
    'tasks.list': {
      otherWork: [],
      tasks: [
        buildMockTask({
          name: 'Water the ferns',
          tools: ['shed_dig'],
          startsOn: 'time.repeats',
          nextAtMs: 1_800_000_060_000,
          problem: 'shed.paint has gone.',
        }),
      ],
    },
  });

  const rendered = render(<TasksPage />, { nixie: stub.nixie });

  const row = await rendered.findByRole('listitem', { name: 'Water the ferns' });

  expect(row).toHaveTextContent(/waiting · next at .*shed\.paint has gone\./u);
});

test('it offers no stop that you can press while the page catches up', async () => {
  const stub = buildStubNixie({
    'tasks.list': {
      otherWork: [],
      tasks: [
        buildMockTask({
          name: 'Water the ferns',
        }),
      ],
    },
  });

  const rendered = render(
    <CatchUpContext value={{ late: ['tasks.list'], addWait: () => () => {}, isWaiting: true }}>
      <TasksPage />
    </CatchUpContext>,
    { nixie: stub.nixie },
  );

  await expect(rendered.findByRole('button', { name: 'Stop' })).resolves.toBeDisabled();
});
