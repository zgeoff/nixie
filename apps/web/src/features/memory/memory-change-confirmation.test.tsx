import { expect, mock, test } from 'bun:test';
import { within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { CatchUpContext } from '../../system/live/catch-up-context.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { MemoryChangeConfirmation } from './memory-change-confirmation.tsx';
import { buildMockMemoryItem } from './test-utils/build-mock-memory-item.ts';

test.each([
  {
    change: 'forget',
    version: 2,
    confirm: 'Forget for good',
    heading: 'Forget this item for good?',
    question:
      'You cannot undo it. Its text goes from every version. Other text that repeats it stays, such as replies, memories, notes and summaries. The model provider keeps anything nixie already sent it. Restoring an older backup can bring it back. Delete older backups to prevent that. It applies to version 2.',
  },
  {
    change: 'retire',
    version: 7,
    confirm: 'Retire this item',
    heading: 'Retire this item?',
    question: 'Recalls stop finding it, and you can restore it. It applies to version 7.',
  },
] as const)('it says what $change does before you confirm it', (row) => {
  const stub = buildStubNixie({});

  const rendered = render(
    <MemoryChangeConfirmation
      change={row.change}
      item={buildMockMemoryItem()}
      onClosed={() => {}}
      onForgotten={() => {}}
      state="active"
      version={row.version}
    />,
    { nixie: stub.nixie },
  );

  const group = within(rendered.getByRole('dialog', { name: row.heading }));
  const question = group.getByText(row.question);
  const confirm = group.getByRole('button', { name: row.confirm });

  expect({
    question: question.textContent,
    confirm: confirm.textContent,
    calls: stub.calls,
  }).toStrictEqual({ question: row.question, confirm: row.confirm, calls: [] });
});

test('it does not let you forget an item while the page catches up', () => {
  const rendered = render(
    <CatchUpContext value={{ late: ['memory.recall'], addWait: () => () => {}, isWaiting: true }}>
      <MemoryChangeConfirmation
        change="forget"
        item={buildMockMemoryItem()}
        onClosed={() => {}}
        onForgotten={() => {}}
        state="active"
        version={1}
      />
    </CatchUpContext>,
    {
      nixie: buildStubNixie({}).nixie,
      modules: [],
    },
  );

  expect(rendered.getByRole('button', { name: 'Forget for good' })).toBeDisabled();
});

test('it focuses the safe answer of a change that you can undo', () => {
  const rendered = render(
    <MemoryChangeConfirmation
      change="retire"
      item={buildMockMemoryItem()}
      onClosed={() => {}}
      onForgotten={() => {}}
      state="active"
      version={1}
    />,
    { nixie: buildStubNixie({}).nixie },
  );

  expect(rendered.getByRole('button', { name: 'Keep it as it is' })).toHaveFocus();
});

test('it focuses the safe answer and cancels a forget on Escape', async () => {
  const user = userEvent.setup();
  const onClosed = mock(() => {});
  const stub = buildStubNixie({});

  const rendered = render(
    <MemoryChangeConfirmation
      change="forget"
      item={buildMockMemoryItem()}
      onClosed={onClosed}
      onForgotten={() => {}}
      state="active"
      version={1}
    />,
    { nixie: stub.nixie },
  );

  const safe = rendered.getByRole('button', { name: 'Keep it as it is' });
  const hadFocus = document.activeElement === safe;

  await user.keyboard('{Escape}');

  expect({ hadFocus, closed: onClosed.mock.calls, calls: stub.calls }).toStrictEqual({
    hadFocus: true,
    closed: [[]],
    calls: [],
  });
});
