import { expect, test } from 'bun:test';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { createDeviceSession } from '../test-utils/create-device-session';
import { server } from '../test-utils/mocks/server';
import { vaultStore } from '../test-utils/mocks/vault-store';
import { registerStubPasskeyPrompt } from '../test-utils/register-stub-passkey-prompt';
import { render } from '../test-utils/render';
import { seedSealedCheck } from '../test-utils/seed-sealed-check';
import { UnknownOutcomeCard } from './unknown-outcome-card';

async function setupTest() {
  await createDeviceSession();

  // the answers that the card sends, as the host receives them
  const answers: unknown[] = [];

  server.use(
    http.post('*/rpc/approvals/answerUnknownOutcome', async (info) => {
      const raw: unknown = await info.request.clone().json();

      answers.push(raw);

      return HttpResponse.json({ json: { actionID: 'action-1', choice: 'retry' } });
    }),
  );

  return {
    answers,
    prompt: registerStubPasskeyPrompt(),
    show: () =>
      render(
        <UnknownOutcomeCard
          item={{
            group: 'unknown_outcome',
            action: {
              actionID: 'action-1',
              tool: 'account.sign_in',
              sentence: 'Sign in to the tool library.',
              fields: { account: 'k3p9m2x7qa' },
              riskClass: 'routine',
              reason: 'inconclusive',
              becameUnknownAt: new Date('2026-11-28T00:00:00Z'),
              attempts: [],
              checks: [],
            },
            task: null,
            choices: ['retry', 'drop'],
            passkeyChoices: ['retry'],
            isFreshTap: true,
          }}
          onRefresh={() => {}}
        />,
      ),
  };
}

test('it sends the entry key that the tap opened with a retry on an entry sealed to the lock public key', async () => {
  const ctx = await setupTest();

  await seedSealedCheck({ target: 'action-1', holderID: 'stub-credential' });

  ctx.show();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

  await waitFor(() => {
    expect(ctx.answers).toHaveLength(1);
  });

  expect({ taps: ctx.prompt.taps(), answers: ctx.answers }).toStrictEqual({
    taps: 1,
    answers: [
      {
        json: {
          actionID: 'action-1',
          choice: 'retry',
          clientActionID: expect.any(String),
          passkey: expect.objectContaining({ id: 'stub-credential' }),
          entryKey: vaultStore.entries.all().at(0)?.entryKey ?? 'no entry key',
        },
      },
    ],
  });
});

test('it sends no retry and offers a setup when the tapped passkey holds no lock copy', async () => {
  const ctx = await setupTest();

  await seedSealedCheck({ target: 'action-1', holderID: 'cred-desk' });

  ctx.show();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

  const setup = await screen.findByRole('button', { name: 'Set up with 2 taps' });

  expect({ setup: setup.textContent, answers: ctx.answers }).toStrictEqual({
    setup: 'Set up with 2 taps',
    answers: [],
  });
});
