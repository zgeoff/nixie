import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CatchUpContext } from '../live/catch-up-context.ts';
import type { WebModule } from '../modules/types.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { render } from '../test-utils/render.tsx';
import type { OperationName } from '../types.ts';
import { ForgetConfirmation } from './forget-confirmation.tsx';

function setupTest(modules: readonly WebModule<string>[]) {
  const subject = { type: 'garden.bed', id: 'bed-1' };

  const stub = buildStubNixie({
    'kernel.forget': {
      erasedEvents: 1,
    },
  });

  return {
    stub,
    subject,
    calls: stub.calls,
    open: (late: readonly OperationName[] = []) =>
      render(
        <CatchUpContext value={{ late, addWait: () => () => {}, isWaiting: false }}>
          <ForgetConfirmation
            label="Forget this bed"
            onClosed={() => {}}
            onForgotten={() => {}}
            question="Forget this bed for good?"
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
  const ctx = setupTest([]);
  const rendered = ctx.open();

  await user.click(rendered.getByRole('button', { name: 'Forget for good' }));

  expect(ctx.calls).toStrictEqual([
    {
      operation: 'kernel.forget',
      input: { subject: ctx.subject },
      clientActionID: expect.any(String),
    },
  ]);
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

test('it lets you keep the subject but not forget it while the page catches up', () => {
  const ctx = setupTest([]);
  const rendered = ctx.open(['files.list']);

  expect(rendered.getByRole('button', { name: 'Forget for good' })).toBeDisabled();
  expect(rendered.getByRole('button', { name: 'Keep' })).toBeEnabled();
});
