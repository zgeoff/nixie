import { expect, test } from 'bun:test';
import type { ReactNode } from 'react';
import type { ShownThread } from '../../system/modules/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { buildMockSkillNotice } from './test-utils/build-mock-skill-notice.ts';
import { useSkillNotices } from './use-skill-notices.tsx';

function setupTest() {
  const stub = buildStubNixie({
    'kernel.activity': {
      records: [],
      nextAfterSeq: 0,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    },
  });

  return {
    stub,
    renderThreads: (thread: ShownThread, other: ShownThread) => {
      const Threads = (): ReactNode => {
        const notices = useSkillNotices(thread);
        const others = useSkillNotices(other);

        return (
          <>
            <section aria-label={thread.threadID}>{notices.render(notices.notes)}</section>
            <section aria-label={other.threadID}>{others.render(others.notes)}</section>
          </>
        );
      };

      return render(<Threads />, { nixie: stub.nixie });
    },
  };
}

test('it shows a saved skill in the conversation, and never in another thread', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('skills.notices', [buildMockSkillNotice()]);

  const rendered = ctx.renderThreads(
    { threadID: 'conversation', inboxIDs: ['conversation'] },
    { threadID: 'orchard', inboxIDs: ['orchard-inbox'] },
  );

  const line = await rendered.findByRole('note');

  expect(rendered.getByRole('region', { name: 'conversation' })).toContainElement(line);
  expect(rendered.getByRole('region', { name: 'orchard' })).toBeEmptyDOMElement();
});

test('it shows the skills saved in one turn in the order they were saved', async () => {
  const ctx = setupTest();

  // nixie answers the newest first, also of two saved in one millisecond.
  ctx.stub.updateValue('skills.notices', [
    buildMockSkillNotice({ changeID: 'change-3', name: 'tides' }),
    buildMockSkillNotice({ changeID: 'change-2', name: 'kites' }),
  ]);

  const rendered = ctx.renderThreads(
    { threadID: 'conversation', inboxIDs: ['conversation'] },
    { threadID: 'orchard', inboxIDs: ['orchard-inbox'] },
  );

  const lines = await rendered.findAllByRole('note');

  expect(lines.map((line) => line.textContent)).toStrictEqual([
    expect.stringContaining('skill kites'),
    expect.stringContaining('skill tides'),
  ]);
});
