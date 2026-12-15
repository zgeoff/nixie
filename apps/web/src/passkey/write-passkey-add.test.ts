import { expect, test } from 'bun:test';
import { buildBrowserClient } from '../client/build-browser-client';
import { createDeviceSession } from '../test-utils/create-device-session';
import { mockPasskeyCode } from '../test-utils/mocks/passkey-rows';
import { registerStubPasskeyPrompt } from '../test-utils/register-stub-passkey-prompt';
import { sendTestRequest } from '../test-utils/send-test-request';
import { writePasskeyAdd } from './write-passkey-add';

async function setupTest() {
  await createDeviceSession();

  registerStubPasskeyPrompt();

  return { client: buildBrowserClient(sendTestRequest) };
}

test('it adds a passkey with a host code, and reports no missing copy while the vault has no lock key pair', async () => {
  const ctx = await setupTest();
  const added = await writePasskeyAdd(ctx.client, { code: mockPasskeyCode, label: 'Hall tablet' });

  expect(added).toStrictEqual({
    passkeyID: expect.any(String),
    credentialID: 'stub-new-credential',
    isPRFMissing: false,
    isCopyMissing: false,
  });
});
