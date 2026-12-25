import { expect, test } from 'bun:test';
import type { ReactNode } from 'react';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { buildMockMemoryNotice } from './test-utils/build-mock-memory-notice.ts';
import { useMemoryNotes } from './use-memory-notes.tsx';

function setupTest() {
  const stub = buildStubNixie({ 'agent.turns': [] });
  const threads = { conversation: 'conversation', task: 'tasks/tsk-beans', quiet: 'tasks/tsk-oak' };

  const notices = [
    buildMockMemoryNotice({ noticeID: 'notice-chat', threadID: threads.conversation }),
    buildMockMemoryNotice({ noticeID: 'notice-beans', threadID: threads.task }),
  ];

  // nixie answers with the changes of the thread that the page asks for.
  stub.updateValueByInput('memory.notices', (input) => ({
    kind: 'notices',
    notices: notices.filter(
      (notice) =>
        typeof input === 'object' &&
        input !== null &&
        'threadID' in input &&
        notice.threadID === input.threadID,
    ),
  }));

  const Keys = (): ReactNode => {
    const conversation = useMemoryNotes(threads.conversation);
    const task = useMemoryNotes(threads.task);
    const quiet = useMemoryNotes(threads.quiet);
    const shown = [conversation, task, quiet];

    return (
      <p>
        {shown
          .map((thread) => thread.notes.map((note) => note.key).join(', ') || 'none')
          .join(' | ')}
      </p>
    );
  };

  return { rendered: render(<Keys />, { nixie: stub.nixie }) };
}

test('it shows each change to memory on the thread that made it, and on no other', async () => {
  const ctx = setupTest();

  const shown = await ctx.rendered.findByText(/notice-chat.*notice-beans/u);

  expect(shown).toHaveTextContent('notice-chat | notice-beans | none');
});
