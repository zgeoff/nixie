import { expect, onTestFinished, test } from 'bun:test';
import { waitForCondition } from '@heynixie/testing';
import { runInPage } from '@zgeoff/rig';
import { z } from 'zod';
import { deriveWrapKey } from '../lock/derive-wrap-key';
import { openLockCopy } from '../lock/open-lock-copy';
import { clickPageButton } from '../test-utils/click-page-button';
import { mockPasskeyCode } from '../test-utils/mocks/passkey-rows';
import { store } from '../test-utils/mocks/store';
import { vaultStore } from '../test-utils/mocks/vault-store';
import { seedMockLock } from '../test-utils/seed-mock-lock';
import { setupSignedInBrowser } from '../test-utils/setup-signed-in-browser';
import { startBuiltWeb } from '../test-utils/start-built-web';
import { startFrontProxy } from '../test-utils/start-front-proxy';
import { startStubAPI } from '../test-utils/start-stub-api';
import { waitForPage } from '../test-utils/wait-for-page';

interface Passkey {
  readonly authenticatorID: string;
  readonly credentialID: string;
}

type Transport = 'internal' | 'usb' | 'nfc';

// The passkeys page of a vault, and virtual authenticators with PRF. Only the authenticator that a
// test picks answers the next prompt, the way a person picks which passkey to tap.
async function setupTest() {
  const authenticatorSchema = z.object({ authenticatorId: z.string() });
  const salt = 'c2FsdC1vZi10aGUtdmF1bHQ';
  const optionsPath = '/rpc/passkeys/registrationOptions';
  const api = startStubAPI();

  const web = await startBuiltWeb(api.url);

  const proxy = startFrontProxy({ apiURL: api.url, webURL: web.url });

  // WebAuthn refuses an IP address as the RP ID, so the page opens on localhost
  const appURL = proxy.url.replace('127.0.0.1', 'localhost');

  const view = new Bun.WebView({ backend: 'chrome' });

  await view.navigate('about:blank');
  await view.cdp('Network.clearBrowserCookies');

  const session = await store.sessions.create({ deviceName: 'laptop' });

  await setupSignedInBrowser(view, { appURL, token: session.token });

  await view.cdp('WebAuthn.enable');

  const authenticatorIDs: string[] = [];

  onTestFinished(async () => {
    for (const authenticatorId of authenticatorIDs) {
      await view.cdp('WebAuthn.removeVirtualAuthenticator', { authenticatorId });
    }

    await view.cdp('WebAuthn.disable');
  });

  // Bun runs one Chrome for the whole test process, and runs these hooks in the order they were
  // added, so the view closes after its authenticators are gone.
  onTestFinished(() => {
    view.close();
  });

  // makes this authenticator the only one that answers the next prompt
  const tapWith = async (authenticatorID: string) => {
    for (const authenticatorId of authenticatorIDs) {
      await view.cdp('WebAuthn.setAutomaticPresenceSimulation', {
        authenticatorId,
        enabled: authenticatorId === authenticatorID,
      });
    }
  };

  // Chrome takes one internal authenticator per page, so each further one sits on another transport
  const addAuthenticator = async (transport: Transport): Promise<string> => {
    const addedRaw = await view.cdp('WebAuthn.addVirtualAuthenticator', {
      options: {
        automaticPresenceSimulation: false,
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        hasPrf: true,
        protocol: 'ctap2',
        transport,
      },
    });

    const authenticatorID = authenticatorSchema.parse(addedRaw).authenticatorId;

    authenticatorIDs.push(authenticatorID);

    return authenticatorID;
  };

  // the PRF output of a passkey on the vault salt, which only its own authenticator returns
  const readPRFOutput = async (passkey: Passkey) => {
    await tapWith(passkey.authenticatorID);

    return runInPage(
      view,
      async (input) => {
        const credential = await navigator.credentials.get({
          publicKey: {
            challenge: crypto.getRandomValues(new Uint8Array(32)),
            rpId: 'localhost',
            userVerification: 'required',
            allowCredentials: [
              {
                type: 'public-key',
                id: Uint8Array.fromBase64(input.credentialID, { alphabet: 'base64url' }),
              },
            ],
            extensions: {
              prf: {
                eval: { first: Uint8Array.fromBase64(input.salt, { alphabet: 'base64url' }) },
              },
            },
          },
        });

        const first =
          credential instanceof PublicKeyCredential
            ? credential.getClientExtensionResults().prf?.results?.first
            : undefined;

        return first instanceof ArrayBuffer
          ? new Uint8Array(first).toBase64({ alphabet: 'base64url' })
          : '';
      },
      { credentialID: passkey.credentialID, salt },
      z.string().min(1),
    );
  };

  const openForm = async () => {
    await view.navigate(`${appURL}/passkeys`);

    await waitForPage(
      view,
      `document.querySelector('ul[aria-label="Passkeys"] li') !== null && document.querySelector('form[aria-label="Add a passkey"] fieldset')?.disabled === false`,
      8000,
    );
  };

  return {
    api,
    view,
    salt,
    tapWith,
    addAuthenticator,
    readPRFOutput,
    openForm,

    // the 32 bytes of an invented recovery code
    recoveryCode: new Uint8Array(32).fill(21),

    // A live passkey that the page made on an authenticator of its own, because a credential that
    // the test puts into an authenticator returns no PRF output. The mock lists it under the label.
    addPasskey: async (label: string, transport: Transport): Promise<Passkey> => {
      const authenticatorID = await addAuthenticator(transport);

      await tapWith(authenticatorID);

      const credentialID = await runInPage(
        view,
        async () => {
          const created = await navigator.credentials.create({
            publicKey: {
              rp: { id: 'localhost', name: 'nixie' },
              user: {
                id: crypto.getRandomValues(new Uint8Array(16)),
                name: 'nixie',
                displayName: 'nixie',
              },
              challenge: crypto.getRandomValues(new Uint8Array(32)),
              pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
              authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
              extensions: { prf: {} },
            },
          });

          return created?.id ?? '';
        },
        undefined,
        z.string().min(1),
      );

      await store.passkeyRows.create({ credentialID, label });

      return { authenticatorID, credentialID };
    },

    // Clicks Add with a passkey. The allowing passkey answers the first prompt, and the new
    // authenticator every prompt after it: the options wait until the test has switched.
    addWithPasskey: async (allower: Passkey, addedAuthenticatorID: string) => {
      const release = api.holdPath(optionsPath);

      await tapWith(allower.authenticatorID);
      await clickPageButton(view, 'Add with a passkey');

      await waitForCondition(() => api.requests.some((request) => request.path === optionsPath), {
        intervalMs: 20,
        timeoutMs: 5000,
      });

      await tapWith(addedAuthenticatorID);

      release();
    },

    // makes the prompt that creates a passkey ask for no PRF output, so the new passkey answers
    // that it supports PRF and returns none, as some passkey managers do
    withholdPRFAtCreation: () =>
      view.evaluate(`(() => {
        const create = navigator.credentials.create.bind(navigator.credentials);

        navigator.credentials.create = (options) => {
          delete options.publicKey.extensions.prf.eval;

          return create(options);
        };
      })()`),

    // makes the page's second passkey tap fail the way a prompt that the person cancels does
    cancelSecondTap: () =>
      view.evaluate(`(() => {
        const get = navigator.credentials.get.bind(navigator.credentials);
        let taps = 0;

        navigator.credentials.get = (options) => {
          taps += 1;

          return taps === 2
            ? Promise.reject(new DOMException('The prompt was cancelled', 'NotAllowedError'))
            : get(options);
        };
      })()`),

    // makes the encryption that wraps a lock copy fail in the page, as a browser fault would
    failCopyWrap: () =>
      view.evaluate(`(() => {
        const encrypt = crypto.subtle.encrypt.bind(crypto.subtle);

        crypto.subtle.encrypt = (algorithm, key, data) =>
          algorithm.name === 'AES-GCM'
            ? Promise.reject(new DOMException('The operation failed', 'OperationError'))
            : encrypt(algorithm, key, data);
      })()`),

    // keeps whether each prompt that makes a passkey asked the new passkey for PRF output
    recordCreationPRF: () =>
      view.evaluate(`(() => {
        const create = navigator.credentials.create.bind(navigator.credentials);

        globalThis.creationPRF = [];

        navigator.credentials.create = (options) => {
          globalThis.creationPRF.push(options.publicKey.extensions?.prf?.eval?.first !== undefined);

          return create(options);
        };
      })()`),
    readCreationPRF: () => view.evaluate(`JSON.stringify(globalThis.creationPRF)`),
    waitForPage: (expression: string) => waitForPage(view, expression, 8000),
    readAdded: () => store.passkeyRows.all().find((row) => row.label === 'laptop'),
    readNotice: () =>
      view.evaluate(
        `[...document.querySelectorAll('main [role="alert"]')].map((alert) => alert.textContent).join(' | ')`,
      ),
    countPath: (path: string) => api.requests.filter((request) => request.path === path).length,

    // whether the stored copy of a passkey opens with that passkey's own PRF output
    probeCopy: async (passkey: Passkey) => {
      const copy = vaultStore.lockCopies
        .all()
        .find((held) => held.credentialID === passkey.credentialID);

      const output = await readPRFOutput(passkey);

      const key = await deriveWrapKey(
        Uint8Array.fromBase64(output, { alphabet: 'base64url' }),
        salt,
        'copy',
      );

      const opened = await openLockCopy(copy?.wrapped ?? '', key, passkey.credentialID);

      return opened !== null;
    },
  };
}

test('it gives a passkey added with a passkey that holds a copy its own copy, in the 2 prompts of an add', async () => {
  const ctx = await setupTest();
  const desk = await ctx.addPasskey('Desk key', 'internal');
  const prfOutput = await ctx.readPRFOutput(desk);

  await seedMockLock({
    salt: ctx.salt,
    holders: [{ credentialID: desk.credentialID, prfOutput }],
    recoveryCode: ctx.recoveryCode,
  });

  const authenticatorID = await ctx.addAuthenticator('usb');

  await ctx.openForm();
  await ctx.addWithPasskey(desk, authenticatorID);

  await ctx.waitForPage(
    `document.querySelectorAll('ul[aria-label="Passkeys"] li').length === 2 && document.querySelector('form[aria-label="Add a passkey"] [role="status"]') !== null`,
  );

  const added = ctx.readAdded();

  const notice = await ctx.readNotice();

  const taps = ctx.countPath('/rpc/passkeys/challenge');

  const isOpening = await ctx.probeCopy({
    authenticatorID,
    credentialID: added?.credentialID ?? '',
  });

  expect({ hasLockCopy: added?.hasLockCopy, isOpening, taps, notice }).toStrictEqual({
    hasLockCopy: true,
    isOpening: true,
    taps: 1,
    notice: '',
  });
});

test('it gives the new passkey its copy after one more tap when the prompt that makes it returns no PRF output', async () => {
  const ctx = await setupTest();
  const desk = await ctx.addPasskey('Desk key', 'internal');
  const prfOutput = await ctx.readPRFOutput(desk);

  await seedMockLock({
    salt: ctx.salt,
    holders: [{ credentialID: desk.credentialID, prfOutput }],
    recoveryCode: ctx.recoveryCode,
  });

  const authenticatorID = await ctx.addAuthenticator('usb');

  await ctx.openForm();
  await ctx.withholdPRFAtCreation();
  await ctx.addWithPasskey(desk, authenticatorID);

  await ctx.waitForPage(
    `document.querySelectorAll('ul[aria-label="Passkeys"] li').length === 2 && document.querySelector('form[aria-label="Add a passkey"] [role="status"]') !== null`,
  );

  const added = ctx.readAdded();

  const notice = await ctx.readNotice();

  const taps = ctx.countPath('/rpc/passkeys/challenge');

  const isOpening = await ctx.probeCopy({
    authenticatorID,
    credentialID: added?.credentialID ?? '',
  });

  expect({ hasLockCopy: added?.hasLockCopy, isOpening, taps, notice }).toStrictEqual({
    hasLockCopy: true,
    isOpening: true,
    taps: 2,
    notice: '',
  });
});

test('it adds the passkey without a copy and offers to set it up when the extra tap is cancelled', async () => {
  const ctx = await setupTest();
  const desk = await ctx.addPasskey('Desk key', 'internal');
  const prfOutput = await ctx.readPRFOutput(desk);

  await seedMockLock({
    salt: ctx.salt,
    holders: [{ credentialID: desk.credentialID, prfOutput }],
    recoveryCode: ctx.recoveryCode,
  });

  const authenticatorID = await ctx.addAuthenticator('usb');

  await ctx.openForm();
  await ctx.withholdPRFAtCreation();
  await ctx.cancelSecondTap();
  await ctx.addWithPasskey(desk, authenticatorID);

  await ctx.waitForPage(
    `[...document.querySelectorAll('main button')].some((button) => button.textContent === 'Set up with 2 taps' && !button.disabled)`,
  );

  const added = ctx.readAdded();

  const notice = await ctx.readNotice();

  expect({
    isLive: added?.revokedAt === null,
    hasLockCopy: added?.hasLockCopy,
    notice,
  }).toStrictEqual({
    isLive: true,
    hasLockCopy: false,
    notice:
      'The new passkey holds no copy of the vault lock key yet, so it cannot open a locked vault entry. It approves everything else.',
  });
});

test('it adds a passkey with a host code without a copy and offers to set it up, while the vault has a lock key', async () => {
  const ctx = await setupTest();
  const desk = await ctx.addPasskey('Desk key', 'internal');
  const prfOutput = await ctx.readPRFOutput(desk);

  await seedMockLock({
    salt: ctx.salt,
    holders: [{ credentialID: desk.credentialID, prfOutput }],
    recoveryCode: ctx.recoveryCode,
  });

  const authenticatorID = await ctx.addAuthenticator('usb');

  await ctx.openForm();

  // view.click never returns for this input once the list has rows, so the page focuses it
  await ctx.view.evaluate(
    `document.querySelector('form[aria-label="Add a passkey"] label:nth-of-type(2) input').focus()`,
  );

  await ctx.view.type(mockPasskeyCode);
  await ctx.tapWith(authenticatorID);

  await clickPageButton(ctx.view, 'Add with the code');

  await ctx.waitForPage(
    `[...document.querySelectorAll('main button')].some((button) => button.textContent === 'Set up with 2 taps' && !button.disabled)`,
  );

  const added = ctx.readAdded();

  const notice = await ctx.readNotice();

  expect({ hasLockCopy: added?.hasLockCopy, notice }).toStrictEqual({
    hasLockCopy: false,
    notice:
      'The new passkey holds no copy of the vault lock key yet, so it cannot open a locked vault entry. It approves everything else.',
  });
});

test('it asks the new passkey for PRF output on the vault salt when a host code allows it', async () => {
  const ctx = await setupTest();
  const desk = await ctx.addPasskey('Desk key', 'internal');
  const prfOutput = await ctx.readPRFOutput(desk);

  await seedMockLock({
    salt: ctx.salt,
    holders: [{ credentialID: desk.credentialID, prfOutput }],
    recoveryCode: ctx.recoveryCode,
  });

  const authenticatorID = await ctx.addAuthenticator('usb');

  await ctx.openForm();
  await ctx.recordCreationPRF();

  // view.click never returns for this input once the list has rows, so the page focuses it
  await ctx.view.evaluate(
    `document.querySelector('form[aria-label="Add a passkey"] label:nth-of-type(2) input').focus()`,
  );

  await ctx.view.type(mockPasskeyCode);
  await ctx.tapWith(authenticatorID);

  await clickPageButton(ctx.view, 'Add with the code');

  await ctx.waitForPage(
    `document.querySelector('form[aria-label="Add a passkey"] [role="status"]') !== null`,
  );

  const asked = await ctx.readCreationPRF();

  expect(asked).toBe('[true]');
});

test('it adds the passkey without a copy and offers to set it up when the copy cannot be wrapped', async () => {
  const ctx = await setupTest();
  const desk = await ctx.addPasskey('Desk key', 'internal');
  const prfOutput = await ctx.readPRFOutput(desk);

  await seedMockLock({
    salt: ctx.salt,
    holders: [{ credentialID: desk.credentialID, prfOutput }],
    recoveryCode: ctx.recoveryCode,
  });

  const authenticatorID = await ctx.addAuthenticator('usb');

  await ctx.openForm();
  await ctx.failCopyWrap();
  await ctx.addWithPasskey(desk, authenticatorID);

  await ctx.waitForPage(
    `[...document.querySelectorAll('main button')].some((button) => button.textContent === 'Set up with 2 taps' && !button.disabled)`,
  );

  const added = ctx.readAdded();

  const notice = await ctx.readNotice();

  expect({
    isLive: added?.revokedAt === null,
    hasLockCopy: added?.hasLockCopy,
    notice,
  }).toStrictEqual({
    isLive: true,
    hasLockCopy: false,
    notice:
      'The new passkey holds no copy of the vault lock key yet, so it cannot open a locked vault entry. It approves everything else.',
  });
});

test('it adds a passkey without a copy and offers to set it up when the passkey that allows it holds no copy', async () => {
  const ctx = await setupTest();
  const desk = await ctx.addPasskey('Desk key', 'internal');
  const phone = await ctx.addPasskey('Phone key', 'usb');
  const prfOutput = await ctx.readPRFOutput(desk);

  await seedMockLock({
    salt: ctx.salt,
    holders: [{ credentialID: desk.credentialID, prfOutput }],
    recoveryCode: ctx.recoveryCode,
  });

  const authenticatorID = await ctx.addAuthenticator('nfc');

  await ctx.openForm();
  await ctx.addWithPasskey(phone, authenticatorID);

  await ctx.waitForPage(
    `[...document.querySelectorAll('main button')].some((button) => button.textContent === 'Set up with 2 taps' && !button.disabled)`,
  );

  const added = ctx.readAdded();

  const notice = await ctx.readNotice();

  const taps = ctx.countPath('/rpc/passkeys/challenge');

  expect({ hasLockCopy: added?.hasLockCopy, taps, notice }).toStrictEqual({
    hasLockCopy: false,
    taps: 1,
    notice:
      'The new passkey holds no copy of the vault lock key yet, so it cannot open a locked vault entry. It approves everything else.',
  });
});
