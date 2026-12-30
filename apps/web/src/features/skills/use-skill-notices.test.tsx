import { expect, test } from 'bun:test';
import type { ReactNode } from 'react';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { buildMockSkillNotice } from './test-utils/build-mock-skill-notice.ts';
import { useSkillNotices } from './use-skill-notices.tsx';

function setupTest() {
  const stub = buildStubNixie({
    'skills.notices': [buildMockSkillNotice()],
    'kernel.activity': {
      records: [],
      nextAfterSeq: 0,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    },
  });

  const threads = {
    conversation: { threadID: 'conversation', inboxIDs: ['conversation'] },
    orchard: { threadID: 'orchard', inboxIDs: ['orchard-inbox'] },
  };

  // Both read the one list that the page holds.
  const Counts = (): ReactNode => {
    const conversation = useSkillNotices(threads.conversation);
    const orchard = useSkillNotices(threads.orchard);

    return (
      <p>
        {conversation.notes.length} in the conversation, {orchard.notes.length} in the orchard
      </p>
    );
  };

  const Lines = (): ReactNode => {
    const conversation = useSkillNotices(threads.conversation);

    return conversation.render(conversation.notes);
  };

  return {
    stub,
    renderCounts: () => render(<Counts />, { nixie: stub.nixie }),
    renderLines: () => render(<Lines />, { nixie: stub.nixie }),
  };
}

test('it shows a saved skill in the conversation, and never in another thread', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderCounts();

  const counts = await rendered.findByText(/1 in the conversation/u);

  expect(counts).toHaveTextContent('1 in the conversation, 0 in the orchard');
});

test('it shows the skills saved in one turn in the order they were saved', async () => {
  const ctx = setupTest();

  // nixie answers the newest first, also of two saved in one millisecond.
  ctx.stub.updateValue('skills.notices', [
    buildMockSkillNotice({ changeID: 'change-3', name: 'tides' }),
    buildMockSkillNotice({ changeID: 'change-2', name: 'kites' }),
  ]);

  const rendered = ctx.renderLines();

  const lines = await rendered.findAllByRole('note');

  expect(lines.map((line) => line.textContent)).toStrictEqual([
    expect.stringContaining('skill kites'),
    expect.stringContaining('skill tides'),
  ]);
});
