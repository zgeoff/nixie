import { expect, onTestFinished, test } from 'bun:test';
import { runInPage } from '@zgeoff/rig';
import { z } from 'zod';
import { deriveWrapKey } from '../lock/derive-wrap-key';
import { openLockCopy } from '../lock/open-lock-copy';
import { parseRecoveryCode } from '../lock/parse-recovery-code';
import { clickPageButton } from '../test-utils/click-page-button';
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

// An entry of the vault, and virtual authenticators that each hold one passkey with PRF. Only the
// authenticator that a test picks answers the next prompt, the way a person picks which passkey to
// tap.
async function setupTest() {
  const authenticatorSchema = z.object({ authenticatorId: z.string() });
  const salt = 'c2FsdC1vZi10aGUtdmF1bHQ';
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

  await vaultStore.groups.create({ shortID: 'g-default', name: 'default', isDefault: true });

  await vaultStore.entries.create({
    account: 'acct-1',
    label: 'Allotment forum',
    group: 'default',
    origins: ['https://allotment.example.org'],
    password: 'pw-not-real-41',
  });

  // makes this passkey's authenticator the only one that answers the next prompt
  const tapWith = async (passkey: Passkey) => {
    for (const authenticatorId of authenticatorIDs) {
      await view.cdp('WebAuthn.setAutomaticPresenceSimulation', {
        authenticatorId,
        enabled: authenticatorId === passkey.authenticatorID,
      });
    }
  };

  return {
    appURL,
    view,
    tapWith,

    // the 32 bytes that the page types as BMYF K6U7 … MGDA
    recoveryCode: Uint8Array.fromBase64('CzBVep_E6Q4zWH2ix-wRNluApcrvFDleg6jN8hc8YYY', {
      alphabet: 'base64url',
    }),

    // A virtual authenticator with one passkey of this app, which the mock lists under the label.
    // Chrome takes one internal authenticator per page, so a second passkey sits on a USB one.
    addPasskey: async (label: string, transport: 'internal' | 'usb'): Promise<Passkey> => {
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

      await tapWith({ authenticatorID, credentialID: '' });

      // The page makes the passkey, because a credential that the test puts into an authenticator
      // returns no PRF output.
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

    // the PRF output of a passkey on the vault salt, which only its own authenticator returns
    readPRFOutput: async (passkey: Passkey) => {
      await tapWith(passkey);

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
    },
    salt,
    waitForPage: (expression: string) => waitForPage(view, expression, 8000),
    readShown: () =>
      view.evaluate(
        `document.querySelector('li[aria-label="Allotment forum"] output')?.textContent ?? null`,
      ),
  };
}

test('it opens a sealed entry with each of 2 passkeys that hold a lock copy', async () => {
  const ctx = await setupTest();
  const desk = await ctx.addPasskey('Desk key', 'internal');
  const phone = await ctx.addPasskey('Phone key', 'usb');

  await ctx.view.navigate(`${ctx.appURL}/vault`);

  const seeded = await seedMockLock({
    salt: ctx.salt,
    holders: [
      { credentialID: desk.credentialID, prfOutput: await ctx.readPRFOutput(desk) },
      { credentialID: phone.credentialID, prfOutput: await ctx.readPRFOutput(phone) },
    ],
    recoveryCode: ctx.recoveryCode,
  });

  await seeded.sealEntry('acct-1');
  await ctx.view.navigate(`${ctx.appURL}/vault`);
  await ctx.tapWith(desk);

  await clickPageButton(ctx.view, 'Reveal password');

  await ctx.waitForPage(
    `document.querySelector('li[aria-label="Allotment forum"] output') !== null`,
  );

  const shownWithDesk = await ctx.readShown();

  await clickPageButton(ctx.view, 'Hide password');

  await ctx.tapWith(phone);

  await clickPageButton(ctx.view, 'Reveal password');

  await ctx.waitForPage(
    `document.querySelector('li[aria-label="Allotment forum"] output') !== null`,
  );

  const reveals = store.passkeyChecks
    .all()
    .filter((check) => check.challenge === 'locked_answer')
    .map((check) => check.credentialID);

  expect({ shownWithDesk, shownWithPhone: await ctx.readShown(), reveals }).toStrictEqual({
    shownWithDesk: 'pw-not-real-41',
    shownWithPhone: 'pw-not-real-41',
    reveals: [desk.credentialID, phone.credentialID],
  });
});

test('it sets a passkey up with the recovery code, and the passkey then opens a sealed entry', async () => {
  const ctx = await setupTest();
  const desk = await ctx.addPasskey('Desk key', 'internal');
  const phone = await ctx.addPasskey('Phone key', 'usb');

  await ctx.view.navigate(`${ctx.appURL}/vault`);

  const seeded = await seedMockLock({
    salt: ctx.salt,
    holders: [{ credentialID: desk.credentialID, prfOutput: await ctx.readPRFOutput(desk) }],
    recoveryCode: ctx.recoveryCode,
  });

  await seeded.sealEntry('acct-1');
  await ctx.view.navigate(`${ctx.appURL}/vault`);
  await ctx.tapWith(phone);

  await clickPageButton(ctx.view, 'Reveal password');

  await ctx.waitForPage(
    `document.querySelector('li[aria-label="Allotment forum"] input[name="recovery-code"]:enabled') !== null && document.querySelector('li[aria-label="Allotment forum"] [role="alert"]')?.textContent.includes('Desk key') === true`,
  );

  const notice = await ctx.view.evaluate(
    `document.querySelector('li[aria-label="Allotment forum"] [role="alert"]').textContent`,
  );

  // view.click never returns for this input, so the page focuses it
  await ctx.view.evaluate(
    `document.querySelector('li[aria-label="Allotment forum"] input[name="recovery-code"]').focus()`,
  );

  await ctx.view.type('bmyf k6u7 ytuq 4m2y pwrm p3ar gzny bjok 54kd sxud vdg7 efz4 mgda');

  await clickPageButton(ctx.view, 'Set up with the recovery code');

  await ctx.waitForPage(
    `document.querySelector('li[aria-label="Allotment forum"] [role="status"]') !== null`,
  );

  await clickPageButton(ctx.view, 'Reveal password');

  await ctx.waitForPage(
    `document.querySelector('li[aria-label="Allotment forum"] output') !== null`,
  );

  expect({
    notice,
    shown: await ctx.readShown(),
    holders: vaultStore.lockCopies.all().map((copy) => copy.credentialID),
  }).toStrictEqual({
    notice:
      'The passkey you tapped holds no copy of the vault lock key, so it cannot open a locked entry. Nothing changed. Try again with a passkey that holds a copy: Desk key.',
    shown: 'pw-not-real-41',
    holders: [desk.credentialID, phone.credentialID],
  });
});

test('it makes the vault lock key at the first lock with one tap, shows the recovery code once, and the tapped passkey then opens the entry', async () => {
  const ctx = await setupTest();
  const desk = await ctx.addPasskey('Desk key', 'internal');

  await ctx.view.navigate(`${ctx.appURL}/vault`);
  await ctx.tapWith(desk);

  await clickPageButton(ctx.view, 'Lock');

  const row = `document.querySelector('li[aria-label="Allotment forum"]')`;

  await ctx.waitForPage(
    `${row}?.querySelector('output[aria-label="Recovery code"]') != null && [...${row}.querySelectorAll('button')].some((button) => button.textContent === 'Unlock')`,
  );

  const shown: unknown = await ctx.view.evaluate(
    `${row}.querySelector('output[aria-label="Recovery code"]').textContent`,
  );

  const code = z.string().parse(shown);
  const lockKey = vaultStore.lockKeys.all().at(0);

  const key = await deriveWrapKey(
    parseRecoveryCode(code) ?? new Uint8Array(32),
    lockKey?.salt ?? '',
    'recovery',
  );

  const opened = await openLockCopy(lockKey?.recoveryCopy ?? '', key, 'recovery');

  await clickPageButton(ctx.view, 'I saved the recovery code');

  await ctx.waitForPage(`${row}.querySelector('output') === null`);

  await clickPageButton(ctx.view, 'Reveal password');

  await ctx.waitForPage(`${row}.querySelector('output') !== null`);

  expect({
    code,
    opensRecoveryCopy: opened !== null,
    shown: await ctx.readShown(),
    holders: vaultStore.lockCopies.all().map((copy) => copy.credentialID),
    setups: store.passkeyRows.all().map((passkey) => passkey.hasLockCopy),
  }).toStrictEqual({
    code: expect.stringMatching(/^(?:[A-Z2-7]{4} ){12}[A-Z2-7]{4}$/u),
    opensRecoveryCopy: true,
    shown: 'pw-not-real-41',
    holders: [desk.credentialID],
    setups: [true],
  });
});

test('it locks an entry with no passkey prompt once the vault has a lock key', async () => {
  const ctx = await setupTest();
  const desk = await ctx.addPasskey('Desk key', 'internal');

  await ctx.view.navigate(`${ctx.appURL}/vault`);

  await seedMockLock({
    salt: ctx.salt,
    holders: [{ credentialID: desk.credentialID, prfOutput: await ctx.readPRFOutput(desk) }],
    recoveryCode: ctx.recoveryCode,
  });

  // no authenticator answers, so a lock that asked for a passkey would never finish
  await ctx.tapWith({ authenticatorID: '', credentialID: '' });
  await ctx.view.navigate(`${ctx.appURL}/vault`);

  await clickPageButton(ctx.view, 'Lock');

  await ctx.waitForPage(
    `[...document.querySelectorAll('li[aria-label="Allotment forum"] button')].some((button) => button.textContent === 'Unlock')`,
  );

  expect(vaultStore.entries.all().map((entry) => entry.isLocked)).toStrictEqual([true]);
});
