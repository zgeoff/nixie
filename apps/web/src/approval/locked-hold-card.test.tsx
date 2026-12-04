import { expect, test } from 'bun:test';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { server } from '../mocks/server';
import { store } from '../mocks/store';
import { createDeviceSession } from '../test-utils/create-device-session';
import { registerStubPasskeyPrompt } from '../test-utils/register-stub-passkey-prompt';
import { render } from '../test-utils/render';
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
