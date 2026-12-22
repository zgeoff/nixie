import { expect, test } from 'bun:test';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { createDeviceSession } from '../test-utils/create-device-session';
import { server } from '../test-utils/mocks/server';
import { store } from '../test-utils/mocks/store';
import { vaultStore } from '../test-utils/mocks/vault-store';
import { registerStubPasskeyPrompt } from '../test-utils/register-stub-passkey-prompt';
import { render } from '../test-utils/render';
import { seedSealedCheck } from '../test-utils/seed-sealed-check';
import { LockedHoldCard } from './locked-hold-card';

async function setupTest() {
  await createDeviceSession();

  await store.passkeyRows.create({});

  const answers: unknown[] = [];

  server.use(
    http.post('*/rpc/approvals/answerLockedHold', async (info) => {
      const raw: unknown = await info.request.clone().json();

      answers.push(raw);

      return HttpResponse.json({ json: { actionID: 'action-1' } });
    }),
  );

  return { answers, prompt: registerStubPasskeyPrompt() };
}

test('it taps the passkey with its PRF input and sends the output to resume the held action', async () => {
  const ctx = await setupTest();

  render(
    <LockedHoldCard
      item={{
        group: 'locked_tap',
        action: {
          actionID: 'action-1',
          tool: 'account.sign_in',
          sentence: 'Sign in to the library card.',
          fields: { account: 'k3p9m2x7qa' },
        },
        task: null,
      }}
      onRefresh={() => {}}
    />,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Tap and resume' }));

  await waitFor(() => {
    expect(ctx.answers).toHaveLength(1);
  });

  expect({ taps: ctx.prompt.taps(), answers: ctx.answers }).toStrictEqual({
    taps: 1,
    answers: [
      {
        json: {
          actionID: 'action-1',
          clientActionID: expect.any(String),
          passkey: expect.objectContaining({ id: 'stub-credential' }),
          prf: { credentialID: 'stub-credential', output: expect.any(String) },
        },
      },
    ],
  });
});

test('it sends the entry key that the tap opened, and no PRF output, for an entry sealed to the lock public key', async () => {
  const ctx = await setupTest();

  await seedSealedCheck({ target: 'action-1', holderID: 'stub-credential' });

  render(
    <LockedHoldCard
      item={{
        group: 'locked_tap',
        action: {
          actionID: 'action-1',
          tool: 'account.sign_in',
          sentence: 'Sign in to the tool library.',
          fields: { account: 'k3p9m2x7qa' },
        },
        task: null,
      }}
      onRefresh={() => {}}
    />,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Tap and resume' }));

  await waitFor(() => {
    expect(ctx.answers).toHaveLength(1);
  });

  expect({ taps: ctx.prompt.taps(), answers: ctx.answers }).toStrictEqual({
    taps: 1,
    answers: [
      {
        json: {
          actionID: 'action-1',
          clientActionID: expect.any(String),
          passkey: expect.objectContaining({ id: 'stub-credential' }),
          entryKey: vaultStore.entries.all().at(0)?.entryKey ?? 'no entry key',
        },
      },
    ],
  });
});

test('it sends no answer and names the passkey that holds a copy when the tapped passkey holds none', async () => {
  const ctx = await setupTest();

  await seedSealedCheck({ target: 'action-1', holderID: 'cred-desk' });

  render(
    <LockedHoldCard
      item={{
        group: 'locked_tap',
        action: {
          actionID: 'action-1',
          tool: 'account.sign_in',
          sentence: 'Sign in to the tool library.',
          fields: { account: 'k3p9m2x7qa' },
        },
        task: null,
      }}
      onRefresh={() => {}}
    />,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Tap and resume' }));

  const alert = await screen.findByRole('alert');

  await waitFor(() => {
    expect(alert.textContent).toInclude('Desk key');
  });

  expect({ alert: alert.textContent, answers: ctx.answers }).toStrictEqual({
    alert:
      'The passkey you tapped holds no copy of the vault lock key, so it cannot open a locked entry. Nothing changed. Try again with a passkey that holds a copy: Desk key.',
    answers: [],
  });
});
