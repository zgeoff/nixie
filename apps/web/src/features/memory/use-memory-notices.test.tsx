import { expect, test } from 'bun:test';
import type { ReactNode } from 'react';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { buildMockMemoryNotice } from './test-utils/build-mock-memory-notice.ts';
import { useMemoryNotices } from './use-memory-notices.tsx';

function setupTest() {
  const stub = buildStubNixie({
    'memory.notices': { kind: 'notices', notices: [buildMockMemoryNotice()] },
  });

  const threads = { conversation: 'conversation', task: 'tasks/tsk-beans' };

  // Both read the one list that the page holds.
  const Counts = (): ReactNode => {
    const conversation = useMemoryNotices(threads.conversation);
    const task = useMemoryNotices(threads.task);

    return (
      <p>
        {conversation.notes.length} in the conversation, {task.notes.length} on the task
      </p>
    );
  };

  return { rendered: render(<Counts />, { nixie: stub.nixie }) };
}

test("it shows a change to memory in the conversation, and never on a task's thread", async () => {
  const ctx = setupTest();

  const counts = await ctx.rendered.findByText(/1 in the conversation/u);

  expect(counts).toHaveTextContent('1 in the conversation, 0 on the task');
});
