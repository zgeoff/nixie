import { expect, test } from 'bun:test';
import type { ReactNode } from 'react';
import type { ShownThread } from '../../system/modules/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { buildMockMemoryNotice } from './test-utils/build-mock-memory-notice.ts';
import { useMemoryNotes } from './use-memory-notes.tsx';

function setupTest() {
  const stub = buildStubNixie({});

  return {
    stub,
    renderKeys: (thread: ShownThread) => {
      const Keys = (): ReactNode => {
        const notes = useMemoryNotes(thread);

        return <p>{notes.notes.map((note) => note.key).join(', ')}</p>;
      };

      return render(<Keys />, { nixie: stub.nixie });
    },
  };
}

test('it shows the changes that each agent of the thread made to memory, and no others', async () => {
  const ctx = setupTest();

  const notices = [
    buildMockMemoryNotice({ noticeID: 'by-larch', seq: 1, threadID: 'larch-inbox' }),
    buildMockMemoryNotice({ noticeID: 'by-aspen', seq: 2, threadID: 'aspen-inbox' }),
    buildMockMemoryNotice({ noticeID: 'elsewhere', seq: 3, threadID: 'conversation' }),
  ];

  ctx.stub.updateValueByInput('memory.notices', (input) => ({
    kind: 'notices',
    notices: notices.filter((notice) => notice.threadID === pickField(input, 'threadID')),
  }));

  const rendered = ctx.renderKeys({
    threadID: 'orchard',
    inboxIDs: ['larch-inbox', 'aspen-inbox'],
  });

  const shown = await rendered.findByText(/by-aspen.*by-larch/u);

  expect(shown).toHaveTextContent(/^by-aspen, by-larch$/u);
});
