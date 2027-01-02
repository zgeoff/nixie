import { expect, test } from 'bun:test';
import type { ReactNode } from 'react';
import type { ShownThread } from '../../system/modules/types.ts';
import { buildMockActionRecord } from '../../system/test-utils/build-mock-action-record.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { buildMockSkillNotice } from './test-utils/build-mock-skill-notice.ts';
import { useSkillNotices } from './use-skill-notices.tsx';

function setupTest() {
  const stub = buildStubNixie({});

  // The agent of 'orchard-inbox' saved the action 'action-3', and the agent of 'kite-inbox' the rest.
  stub.updateValueByInput('kernel.activity', (input) => ({
    records: [
      buildMockActionRecord({
        cause: [
          {
            type: 'threads.thread',
            id: pickField(input, 'actionID') === 'action-3' ? 'orchard-inbox' : 'kite-inbox',
          },
        ],
      }),
    ],
    nextAfterSeq: 0,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  }));

  return {
    stub,
    renderThreads: (thread: ShownThread, other: ShownThread) => {
      const Threads = (): ReactNode => {
        const notices = useSkillNotices(thread);
        const others = useSkillNotices(other);

        return (
          <>
            <section aria-label={thread.inboxIDs[0]}>{notices.render(notices.notes)}</section>
            <section aria-label={other.inboxIDs[0]}>{others.render(others.notes)}</section>
          </>
        );
      };

      return render(<Threads />, { nixie: stub.nixie });
    },
  };
}

test('it shows a saved skill in the thread whose agent saved it, and in no other', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('skills.notices', [buildMockSkillNotice()]);

  const rendered = ctx.renderThreads({ inboxIDs: ['kite-inbox'] }, { inboxIDs: ['orchard-inbox'] });

  const line = await rendered.findByRole('note');

  expect(rendered.getByRole('region', { name: 'kite-inbox' })).toContainElement(line);
  expect(rendered.getByRole('region', { name: 'orchard-inbox' })).toBeEmptyDOMElement();
});

test('it shows the skills saved in one turn in the order they were saved', async () => {
  const ctx = setupTest();

  // nixie answers the newest first, also of two saved in one millisecond.
  ctx.stub.updateValue('skills.notices', [
    buildMockSkillNotice({ changeID: 'change-3', name: 'tides' }),
    buildMockSkillNotice({ changeID: 'change-2', name: 'kites' }),
  ]);

  const rendered = ctx.renderThreads({ inboxIDs: ['kite-inbox'] }, { inboxIDs: ['orchard-inbox'] });

  const lines = await rendered.findAllByRole('note');

  expect(lines.map((line) => line.textContent)).toStrictEqual([
    expect.stringContaining('skill kites'),
    expect.stringContaining('skill tides'),
  ]);
});
