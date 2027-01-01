import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../test-utils/render-with-router.tsx';
import { FinishSignInPage } from './finish-sign-in-page.tsx';
import { makeSignInFinish } from './make-sign-in-finish.ts';
import { SignInFinishContext } from './sign-in-finish-context.ts';

function setupTest() {
  const stub = buildStubNixie({});
  const returned = { state: 's1', code: 'c1', error: null, issuer: null };
  const finish = makeSignInFinish(stub.nixie.client, returned);

  return {
    stub,
    user: userEvent.setup(),
    show: () =>
      renderWithRouter(
        <SignInFinishContext value={finish}>
          <FinishSignInPage />
        </SignInFinishContext>,
        { nixie: stub.nixie },
      ),
  };
}

test('it announces that sign-in is still in progress until the service answers', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('session.finishSignIn');

  ctx.stub.updateFinishedSignIn({ kind: 'refused', reason: 'expired' });

  const rendered = ctx.show();

  const pending = await rendered.findByText('Finishing the sign-in…');

  const status = rendered.queryByRole('status');

  gate.resolve();

  await rendered.findByRole('alert');

  expect(status).toBe(pending);
  expect(rendered.queryByRole('status')).toBeNull();
});

test('it opens the page that the sign-in started on, in place of this one', async () => {
  const ctx = setupTest();

  ctx.stub.updateFinishedSignIn({ kind: 'finished', to: '/garden?bed=north' });

  const rendered = ctx.show();

  await waitFor(() => {
    expect(rendered.router.state.location.href).toBe('/garden?bed=north');
  });

  expect(rendered.router).toHaveProperty('history.length', 1);
});

test('it tries again when you press the button, after nixie could not reach the service', async () => {
  const ctx = setupTest();

  ctx.stub.updateFinishedSignIn({ kind: 'refused', reason: 'try-again' });

  const rendered = ctx.show();

  const button = await rendered.findByRole('button', { name: 'Try again' });

  ctx.stub.updateFinishedSignIn({ kind: 'finished', to: '/garden' });

  await ctx.user.click(button);

  await waitFor(() => {
    expect(rendered.router.state.location.href).toBe('/garden');
  });

  expect(ctx.stub.returns).toHaveLength(2);
});

test.each([
  ['other-session', /in another browser\. Finish it there/u],
  ['wrong-issuer', /it kept nothing/u],
  ['not-found', /may have finished already/u],
] as const)('it says why a sign-in ended as %s, and the way on', async (reason, text) => {
  const ctx = setupTest();

  ctx.stub.updateFinishedSignIn({ kind: 'refused', reason });

  const rendered = ctx.show();

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent(text);
  expect(rendered.getByRole('link', { name: 'Go to the first page' })).toBeInTheDocument();
  expect(rendered.queryByRole('button', { name: 'Try again' })).toBeNull();
});

test('it replaces a sign-in refusal with progress and then only the latest error', async () => {
  const ctx = setupTest();

  ctx.stub.updateFinishedSignIn({ kind: 'refused', reason: 'try-again' });

  const rendered = ctx.show();

  const button = await rendered.findByRole('button', { name: 'Try again' });

  const gate = ctx.stub.hold('session.finishSignIn');

  await ctx.user.click(button);
  await rendered.findByRole('status');

  const previous = rendered.queryByRole('alert');

  gate.reject(new TypeError('Failed to fetch'));

  await rendered.findByText(/^The sign-in did not finish\./u);

  expect(previous).toBeNull();
  expect(rendered.getAllByRole('alert')).toHaveLength(1);
  expect(rendered.queryByRole('status')).toBeNull();
  expect(rendered.getByRole('button', { name: 'Try again' })).toBeEnabled();
});

test('it says so when nixie gave no answer, and tries again when you press the button', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('session.finishSignIn');

  gate.reject(new TypeError('Failed to fetch'));

  const rendered = ctx.show();

  const button = await rendered.findByRole('button', { name: 'Try again' });

  expect(rendered.getByRole('alert')).toHaveTextContent('The sign-in did not finish.');

  ctx.stub.release('session.finishSignIn');
  ctx.stub.updateFinishedSignIn({ kind: 'finished', to: '/garden' });

  await ctx.user.click(button);

  await waitFor(() => {
    expect(rendered.router.state.location.href).toBe('/garden');
  });
});
