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

  // A turn that ended 30 days ago, which nixie leaves out when the page asks from a later
  // time.
  const endedAtMs = 1_800_000_000_000 - 30 * 86_400_000;

  const oldTurn = {
    turnID: 'turn-old',
    startedAtMs: endedAtMs,
    endedAtMs,
    outcome: null,
    replyID: null,
    isSilent: false,
    tools: [],
    context: null,
    failedSummaries: 0,
    compaction: null,
    shownItems: ['memory:item-1@1'],
  };

  stub.updateValueByInput('agent.turns', (input) =>
    typeof input === 'object' &&
    input !== null &&
    'threadID' in input &&
    'sinceMs' in input &&
    input.threadID !== threads.quiet &&
    Number(input.sinceMs) < endedAtMs
      ? [oldTurn]
      : [],
  );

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

  expect(shown).toHaveTextContent(/^notice-chat \| notice-beans.* \| none$/u);
});

test("it shows the memories of a task's turn, however long ago it ended, and leaves those of the conversation to its turns' own lines", async () => {
  const ctx = setupTest();

  const shown = await ctx.rendered.findByText(/notice-chat.*turn-old/u);

  expect(shown).toHaveTextContent('notice-chat | notice-beans, turn-old | none');
});
