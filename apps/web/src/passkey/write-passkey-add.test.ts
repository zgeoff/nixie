import { expect, test } from 'bun:test';
import { HttpResponse, http } from 'msw';
import { buildBrowserClient } from '../client/build-browser-client';
import { mockPasskeyCode } from '../mocks/passkey-rows';
import { server } from '../mocks/server';
import { store } from '../mocks/store';
import { createDeviceSession } from '../test-utils/create-device-session';
import { registerStubPasskeyPrompt } from '../test-utils/register-stub-passkey-prompt';
import { writePasskeyAdd } from './write-passkey-add';

async function setupTest() {
  await createDeviceSession();

  registerStubPasskeyPrompt();

  return {
    client: buildBrowserClient(),
    readCredentialIDs: () => store.passkeyRows.all().map((row) => row.credentialID),
  };
}

test('it adds the passkey once when the first send of its registration does not finish', async () => {
  const ctx = await setupTest();

  server.use(http.post('*/rpc/passkeys/register', () => HttpResponse.error(), { once: true }));

  const added = await writePasskeyAdd(ctx.client, { code: mockPasskeyCode, label: 'Hall tablet' });

  expect(added).toStrictEqual({
    passkeyID: expect.any(String),
    credentialID: 'stub-new-credential',
    isPRFMissing: false,
    copy: 'not_needed',
  });

  expect(ctx.readCredentialIDs()).toStrictEqual(['stub-new-credential']);
});

test('it sends a registration that the host refuses once', async () => {
  const ctx = await setupTest();

  const sends = { count: 0 };

  server.use(
    http.post('*/rpc/passkeys/register', () => {
      sends.count += 1;

      return HttpResponse.json(
        {
          json: {
            defined: true,
            code: 'TOO_MANY_PASSKEYS',
            status: 409,
            message: 'Ten passkeys are live',
          },
        },
        { status: 409 },
      );
    }),
  );

  const add = writePasskeyAdd(ctx.client, { code: mockPasskeyCode, label: 'Hall tablet' });

  await add.catch(() => {});

  expect(add).rejects.toMatchObject({ code: 'TOO_MANY_PASSKEYS' });
  expect(sends.count).toBe(1);
});
