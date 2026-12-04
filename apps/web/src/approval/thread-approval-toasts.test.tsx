import { expect, onTestFinished, test } from 'bun:test';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
import { within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { registerStubIntersectionObserver } from '../test-utils/register-stub-intersection-observer';
import { render } from '../test-utils/render';
import type { ApprovalRead } from '../types';
import { ThreadApprovalToasts } from './thread-approval-toasts';

function setupTest() {
  registerStubIntersectionObserver();

  onTestFinished(() => {
    globalThis.sessionStorage.clear();
  });

  const defer = { defaultMinutes: 60, eveningAt: '18:00', morningAt: '08:00', zone: 'UTC' };

  return {
    buildRead: (proposalID: string, sequence: number, text: string): ApprovalRead => ({
      proposal: {
        proposalID,
        shortID: proposalID,
        kind: 'memory_write',
        riskClass: 'routine',
        actionHash: 'sha256:memory',
        ruleHash: null,
        cause: 'no_rule',
        state: 'pending',
        createdAt: new Date('2026-11-28T00:00:00Z'),
        lapsesAt: new Date('2026-12-01T00:00:00Z'),
        deadlineAt: null,
        deferGeneration: 0,
        deferUntil: null,
        thread: 'conversation',
        taskID: null,
        sequence,
      },
      body: {
        sentence: text,
        fields: {},
        ruleSentence: null,
        approveLabel: 'Save to memory',
        memory: {
          actionHash: 'sha256:memory',
          createdAt: new Date('2026-11-14T01:00:00Z'),
          evidence: null,
          image: null,
          isPinned: false,
          itemID: `${proposalID}-item`,
          kind: 'fact',
          labels: null,
          lapseAt: new Date('2026-11-20T01:00:00Z'),
          newSubject: null,
          operation: 'remember',
          origin: 'conversation',
          proposalID,
          quote: null,
          reason: 'no_quote',
          source: 'untrusted',
          sources: [],
          subject: 'owner',
          targetVersion: null,
          text,
          until: null,
        },
      },
      task: null,
      chain: [],
      choices: ['approve', 'defer', 'decline'],
      passkeyChoices: [],
      isFreshTap: false,
      answeredOn: null,
      isAnsweredHere: false,
      call: null,
    }),
    mount: (first: ApprovalRead, later: ApprovalRead) => {
      const Harness = (): ReactNode => {
        const [reads, setReads] = useState([first]);

        return (
          <>
            <button
              onClick={() => {
                setReads([first, later]);
              }}
              type="button"
            >
              Newer arrives
            </button>
            <ThreadApprovalToasts
              approvals={{
                reads: new Map(reads.map((item) => [item.proposal.proposalID, item])),
                defer,
                refresh: () => {},
              }}
            />
          </>
        );
      };

      const router = createRouter({
        history: createMemoryHistory({ initialEntries: ['/'] }),
        routeTree: createRootRoute({ component: Harness }),
      });

      return render(<RouterProvider router={router} />);
    },
  };
}

test('it keeps the draft of an edited memory when a newer proposal arrives and is then dismissed', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();
  const older = ctx.buildRead('older', 1, 'Keeps bees on the roof');
  const newer = ctx.buildRead('newer', 2, 'Takes tea at four');
  const rendered = ctx.mount(older, newer);

  const edit = await rendered.findByRole('button', { name: 'Edit' });

  await user.click(edit);
  await user.type(rendered.getByRole('textbox', { name: 'Edited text' }), ' and the shed');
  await user.click(rendered.getByRole('button', { name: 'Newer arrives' }));

  const toast = rendered.getByRole('complementary', { name: 'Approval' });

  expect(within(toast).getByRole('textbox', { name: 'Edited text' })).toHaveValue(
    'Keeps bees on the roof and the shed',
  );

  expect(within(toast).getByRole('link', { name: 'Approvals (1 more)' })).toBeTruthy();

  await user.click(within(toast).getByRole('button', { name: 'Dismiss' }));

  expect(within(toast).queryByRole('textbox', { name: 'Edited text' })).toBeNull();
  expect(within(toast).getByText('Takes tea at four')).toBeTruthy();
});
