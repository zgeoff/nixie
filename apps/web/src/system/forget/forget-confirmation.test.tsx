import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CatchUpContext } from '../live/catch-up-context.ts';
import type { ForgetDescription, WebModule } from '../modules/types.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { render } from '../test-utils/render.tsx';
import type { OperationName } from '../types.ts';
import { ForgetConfirmation } from './forget-confirmation.tsx';

function setupTest(modules: readonly WebModule<string>[]) {
  const subject = { type: 'garden.bed', id: 'bed-1' };

  const stub = buildStubNixie({
    'kernel.forget': {
      erasedEvents: 1,
      erasedResults: 0,
      withdrawnQuestions: 0,
      abandonedSends: 0,
    },
  });

  return {
    stub,
    subject,
    calls: stub.calls,
    open: (
      late: readonly OperationName[] = [],
      ranBy: string | null = null,
      needsEveryAnswer = false,
    ) =>
      render(
        <CatchUpContext value={{ late, addWait: () => () => {}, isWaiting: false }}>
          <ForgetConfirmation
            label="Forget this bed"
            needsEveryAnswer={needsEveryAnswer}
            onClosed={() => {}}
            onForgotten={() => {}}
            question="Forget this bed for good?"
            ranBy={ranBy}
            shownBy="files.list"
            subject={subject}
          />
        </CatchUpContext>,
        { nixie: stub.nixie, modules },
      ),
  };
}

test('it says what goes and what stays before you can forget, then runs one action', async () => {
  const user = userEvent.setup();
  const answer = Promise.withResolvers<ForgetDescription>();
  const ctx = setupTest([{ name: 'seeds', describeForget: () => answer.promise }]);
  const rendered = ctx.open();
  const button = rendered.getByRole('button', { name: 'Forget for good' });
  const wasDisabled = button.hasAttribute('disabled');

  answer.resolve({ lines: [{ sentence: '2 packets stay:', items: ['Peas', 'Beans'] }] });

  await rendered.findByText('2 packets stay:');

  const items = rendered.getAllByRole('listitem').map((item) => item.textContent);

  await user.click(button);

  expect({ wasDisabled, items, calls: ctx.calls }).toStrictEqual({
    wasDisabled: true,
    items: ['Peas', 'Beans'],
    calls: [
      {
        operation: 'kernel.forget',
        input: { subject: ctx.subject },
        clientActionID: expect.any(String),
      },
    ],
  });
});

test('it says why a forget did not finish, and lets you press again', async () => {
  const user = userEvent.setup();
  const ctx = setupTest([]);

  ctx.stub.updateResult('kernel.forget', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the store is full',
  });

  const rendered = ctx.open();
  const button = rendered.getByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(button).toBeEnabled();
  });

  await user.click(button);

  const alert = await rendered.findByRole('alert');

  expect({
    alert: alert.textContent,
    canPressAgain: !button.hasAttribute('disabled'),
  }).toStrictEqual({
    alert: 'The forget did not finish. It failed when it ran: the store is full.',
    canPressAgain: true,
  });
});

test('it says which feature it could not check, and still offers the forget', async () => {
  const ctx = setupTest([
    { name: 'seeds', describeForget: () => Promise.reject(new Error('the shed is locked')) },
  ]);

  const rendered = ctx.open();

  const note = await rendered.findByText(/nixie couldn't check seeds/u);

  expect(note).toHaveTextContent(
    "nixie couldn't check seeds for what else this touches. You can still forget it.",
  );

  expect(rendered.getByRole('button', { name: 'Forget for good' })).toBeEnabled();
});

test('it offers no forget where the page needs every answer and a feature could not say what goes', async () => {
  const ctx = setupTest([
    { name: 'seeds', describeForget: () => Promise.reject(new Error('the shed is locked')) },
  ]);

  const rendered = ctx.open([], null, true);

  const alert = await rendered.findByRole('alert');

  const buttons = rendered.getAllByRole('button').map((button) => button.textContent);

  expect({ alert: alert.textContent, buttons }).toStrictEqual({
    alert: 'The forget could not read what it removes. Reload the page to try again.',
    buttons: ['Keep'],
  });
});

test('it asks each module again when you open it again', async () => {
  const asked: string[] = [];

  const ctx = setupTest([
    {
      name: 'seeds',
      describeForget: () => {
        asked.push('seeds');

        const sentence = `Asked ${String(asked.length)}`;

        return Promise.resolve({ lines: [{ sentence, items: [] }] });
      },
    },
  ]);

  const rendered = ctx.open();

  await rendered.findByText('Asked 1');

  rendered.unmount();

  const again = ctx.open();

  await expect(again.findByText('Asked 2')).resolves.toBeInTheDocument();
});

test('it lets you keep the subject but not forget it while the page catches up', async () => {
  const ctx = setupTest([
    {
      name: 'seeds',
      describeForget: () => Promise.resolve({ lines: [{ sentence: 'All stays.', items: [] }] }),
    },
  ]);

  const rendered = ctx.open(['files.list']);

  await rendered.findByText('All stays.');

  expect(rendered.getByRole('button', { name: 'Forget for good' })).toBeDisabled();
  expect(rendered.getByRole('button', { name: 'Keep' })).toBeEnabled();
});

test('it forgets nothing when two features each give a forget, and says so', async () => {
  const forget = { operation: 'code.forget', input: { run: 'run-1' } } as const;

  const ctx = setupTest([
    { name: 'seeds', describeForget: () => Promise.resolve({ lines: [], forget }) },
    { name: 'tools', describeForget: () => Promise.resolve({ lines: [], forget }) },
  ]);

  const rendered = ctx.open();

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent(
    "nixie can't forget this, because two of its features each have their own way to do it. Nothing was forgotten. This is a fault in nixie.",
  );

  expect(rendered.getByRole('button', { name: 'Forget for good' })).toBeDisabled();
});

test('it says that files may stay when the feature that ran the program could not answer', async () => {
  const ctx = setupTest([
    { name: 'seeds', describeForget: () => Promise.reject(new Error('the shed is locked')) },
    { name: 'tools', describeForget: () => Promise.reject(new Error('the shed is locked')) },
  ]);

  const rendered = ctx.open([], 'tools');

  await rendered.findByText(
    "nixie couldn't check what this run wrote, so its files may stay. You can forget them on the Files page.",
  );

  const notes = rendered.getAllByRole('status').map((note) => note.textContent);

  expect(notes).toStrictEqual([
    "nixie couldn't check what this run wrote, so its files may stay. You can forget them on the Files page.",
    "nixie couldn't check seeds for what else this touches. You can still forget it.",
  ]);

  expect(rendered.getByRole('button', { name: 'Forget for good' })).toBeEnabled();
});

test('it still offers the forget where the page needs every answer and only the feature that ran the program could not answer', async () => {
  const ctx = setupTest([
    { name: 'seeds', describeForget: () => Promise.resolve({ lines: [] }) },
    { name: 'tools', describeForget: () => Promise.reject(new Error('the shed is locked')) },
  ]);

  const rendered = ctx.open([], 'tools', true);

  await rendered.findByText(/nixie couldn't check what this run wrote/u);

  expect(rendered.getByRole('button', { name: 'Forget for good' })).toBeEnabled();
});
