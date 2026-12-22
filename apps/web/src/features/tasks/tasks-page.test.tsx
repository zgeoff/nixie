import { expect, test } from 'bun:test';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { TasksPage } from './tasks-page.tsx';

test("it shows a failed task's last error as plain text, without the marks for the model", async () => {
  const stub = buildStubNixie({
    'tasks.list': {
      tasks: [
        {
          taskID: 'task-1',
          name: 'Compare kettles',
          state: 'failed',
          tools: [],
          report:
            'nixie could not answer: the model provider refused the request (invalid_request). The last error:\n<tool-result source="untrusted" fence="3f9a51c07be2">\nthe kettle model refused it\n</tool-result fence="3f9a51c07be2">',
          createdAtMs: 1_800_000_000_000,
          endedAtMs: 1_800_000_060_000,
        },
      ],
    },
  });

  const rendered = render(<TasksPage />, { nixie: stub.nixie });

  const report = await rendered.findByText(/The last error:/u);

  expect(report.textContent).toBe(
    'nixie could not answer: the model provider refused the request (invalid_request). The last error:\nthe kettle model refused it',
  );
});
