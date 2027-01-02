import { expect, mock, onTestFinished, spyOn, test } from 'bun:test';
import { render, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PromptEnd } from '../passkeys/types.ts';
import { buildStubDevice } from '../test-utils/build-stub-device.ts';
import { buildStubLock } from '../test-utils/build-stub-lock.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { LockCover } from './lock-cover.tsx';

function setupTest() {
  const stub = buildStubNixie({});
  const device = buildStubDevice();
  const settle = mock<() => void>();
  const onSignedOut = mock<() => void>();

  const tapped: PromptEnd = {
    kind: 'answered',
    credentialID: 'passkey-1',
    derived: null,
    response: {
      id: 'passkey-1',
      rawId: 'passkey-1',
      type: 'public-key',
      clientExtensionResults: {},
      response: { clientDataJSON: '', authenticatorData: '', signature: '' },
    },
  };

  const tap = mock((): Promise<PromptEnd> => Promise.resolve(tapped));

  const nixie = {
    ...stub.nixie,
    storage: device.buildTab(),
    passkeys: { ...stub.nixie.passkeys, prompts: { ...stub.nixie.passkeys.prompts, tap } },
  };

  // the stand-in's lock has the number 1
  const lock = { ...buildStubLock().lock, settle };

  stub.updateLock({ isLocked: true, lockNumber: 1 });

  return { stub, device, settle, onSignedOut, tap, nixie, lock, user: userEvent.setup() };
}

test('it opens the lock with one passkey tap', async () => {
  const ctx = setupTest();

  const rendered = render(
    <LockCover
      lock={ctx.lock}
      modules={[]}
      nixie={ctx.nixie}
      onSignedOut={ctx.onSignedOut}
      state={{ kind: 'locked', isOnItsWay: false }}
    />,
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Open with your passkey' }));

  await waitFor(() => {
    expect(ctx.settle).toHaveBeenCalledWith(
      { isLocked: false, lockNumber: 2, afterMinutes: null, locksAtMs: null, nowMs: 0 },
      expect.any(Number),
    );
  });

  expect(ctx.stub.askedTaps).toStrictEqual([{ kind: 'unlock', lockNumber: 1 }]);
});

test('it asks for another press when the browser wants one, and uses the options it has', async () => {
  const ctx = setupTest();

  ctx.tap.mockResolvedValueOnce({ kind: 'needs-press' });

  const rendered = render(
    <LockCover
      lock={ctx.lock}
      modules={[]}
      nixie={ctx.nixie}
      onSignedOut={ctx.onSignedOut}
      state={{ kind: 'locked', isOnItsWay: false }}
    />,
  );

  const open = rendered.getByRole('button', { name: 'Open with your passkey' });

  await ctx.user.click(open);
  await rendered.findByText('Press again to open the passkey sheet.');
  await ctx.user.click(open);

  await waitFor(() => {
    expect(ctx.settle).toHaveBeenCalledOnce();
  });

  expect(ctx.stub.askedTaps).toHaveLength(1);
});

test('it stays locked and says so when a newer lock fell meanwhile', async () => {
  const ctx = setupTest();

  ctx.stub.updateLock({ lockNumber: 2 });

  const rendered = render(
    <LockCover
      lock={ctx.lock}
      modules={[]}
      nixie={ctx.nixie}
      onSignedOut={ctx.onSignedOut}
      state={{ kind: 'locked', isOnItsWay: false }}
    />,
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Open with your passkey' }));

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('This browser locked again meanwhile. Try again.');
  expect(ctx.settle).toHaveBeenCalledOnce();
});

test('it stays locked when you close the passkey sheet', async () => {
  const ctx = setupTest();

  ctx.tap.mockResolvedValueOnce({ kind: 'cancelled' });

  const rendered = render(
    <LockCover
      lock={ctx.lock}
      modules={[]}
      nixie={ctx.nixie}
      onSignedOut={ctx.onSignedOut}
      state={{ kind: 'locked', isOnItsWay: false }}
    />,
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Open with your passkey' }));

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('You closed the passkey sheet, so this browser stays locked.');
  expect(ctx.settle).not.toHaveBeenCalled();
});

test('it signs you out, and removes the messages nixie may not have once you agree', async () => {
  const ctx = setupTest();

  ctx.device.texts.set('nixie.unsent.message.press-1', '{"text":"Feed the koi."}');

  const rendered = render(
    <LockCover
      lock={ctx.lock}
      modules={[]}
      nixie={ctx.nixie}
      onSignedOut={ctx.onSignedOut}
      state={{ kind: 'locked', isOnItsWay: false }}
    />,
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Sign out' }));

  const asked = rendered.getByRole('status').textContent;
  const dialog = rendered.getByRole('dialog', { name: 'Sign out' });

  expect(dialog).toBeVisible();

  const before = ctx.stub.signOuts.count;
  const confirm = rendered.getByRole('button', { name: 'Sign out and remove it' });

  expect(dialog).toHaveAccessibleDescription(
    'One message might not have reached Nixie. Signing out deletes the copy on this device.',
  );

  await ctx.user.click(confirm);

  await waitFor(() => {
    expect(ctx.onSignedOut).toHaveBeenCalledOnce();
  });

  expect({
    asked,
    before,
    after: ctx.stub.signOuts.count,
    left: ctx.device.texts.has('nixie.unsent.message.press-1'),
  }).toStrictEqual({
    asked: 'One message might not have reached Nixie. Signing out deletes the copy on this device.',
    before: 0,
    after: 1,
    left: false,
  });
});

test('it signs you out while the passkey sheet never answers', async () => {
  const ctx = setupTest();

  ctx.tap.mockImplementation(() => new Promise<PromptEnd>(() => {}));

  const rendered = render(
    <LockCover
      lock={ctx.lock}
      modules={[]}
      nixie={ctx.nixie}
      onSignedOut={ctx.onSignedOut}
      state={{ kind: 'locked', isOnItsWay: false }}
    />,
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Open with your passkey' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Sign out' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Sign out now' }));

  await waitFor(() => {
    expect(ctx.onSignedOut).toHaveBeenCalledOnce();
  });
});

test('it offers no way in while nixie has not heard of the lock', () => {
  const ctx = setupTest();

  const rendered = render(
    <LockCover
      lock={ctx.lock}
      modules={[]}
      nixie={ctx.nixie}
      onSignedOut={ctx.onSignedOut}
      state={{ kind: 'locked', isOnItsWay: true }}
    />,
  );

  expect(rendered.getAllByRole('button').map((button) => button.textContent)).toStrictEqual([
    'Sign out',
  ]);
});

test('it shows what each module offers on the cover, and leaves out one that breaks', async () => {
  const ctx = setupTest();
  const consoleError = spyOn(console, 'error').mockImplementation(() => {});

  onTestFinished(() => {
    consoleError.mockRestore();
  });

  const rendered = render(
    <LockCover
      lock={ctx.lock}
      modules={[
        { name: 'radio', OnCover: () => <button type="button">Stop the radio</button> },
        {
          name: 'shed',
          OnCover: () => {
            throw new Error('the shed is shut');
          },
        },
      ]}
      nixie={ctx.nixie}
      onSignedOut={ctx.onSignedOut}
      state={{ kind: 'locked', isOnItsWay: false }}
    />,
  );

  const button = await rendered.findByRole('button', { name: 'Stop the radio' });

  expect(button).toBeInTheDocument();
});

test('it clears the title of the page while it covers it', () => {
  const ctx = setupTest();
  const title = globalThis.document.title;

  onTestFinished(() => {
    globalThis.document.title = title;
  });

  globalThis.document.title = 'The leaking pond';

  const rendered = render(
    <LockCover
      lock={ctx.lock}
      modules={[]}
      nixie={ctx.nixie}
      onSignedOut={ctx.onSignedOut}
      state={{ kind: 'covered' }}
    />,
  );

  const covered = globalThis.document.title;

  rendered.unmount();

  expect([covered, globalThis.document.title]).toStrictEqual(['nixie', 'The leaking pond']);
});
