import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ScriptedToolUse } from '@heynixie/agent/test-utils';
import { registerTestCleanup, waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { createAccountSite } from '../computer/test-utils/create-account-site.ts';
import { createCheckoutSite } from '../computer/test-utils/create-checkout-site.ts';
import { startComputerJourney } from '../computer/test-utils/start-computer-journey.ts';
import { buildJourneyClock } from '../test-utils/build-journey-clock.ts';
import { openBrowserPage } from '../test-utils/open-browser-page.ts';
import { readStoredTexts } from '../test-utils/read-stored-texts.ts';
import { writeJourneyStore } from '../test-utils/write-journey-store.ts';
import { writeWebClientBuild } from '../test-utils/write-web-client-build.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-vault-'));

  registerTestCleanup(() => rm(folder, { recursive: true, force: true }));

  const installedAtMs = Date.UTC(2026, 11, 16, 12);

  const store = await writeJourneyStore(folder);

  const started = await startComputerJourney({
    store,
    webDir: await writeWebClientBuild(folder),
    clock: buildJourneyClock(installedAtMs),
    replies: [],
  });

  const stop = registerTestCleanup(started.stop);
  const site = createAccountSite(started.desktop);

  const browser = await openBrowserPage(started.url, started.issueCode);

  const requests = started.scripted.requests;

  await browser.signInWithPasskey();

  // Asks the assistant for one tool use, and waits until every answer of the script is taken.
  const askFor = async (toolUse: ScriptedToolUse, texts: readonly string[]): Promise<string> => {
    started.scripted.push({ toolUses: [toolUse] }, ...texts.map((text) => ({ text })));

    await started.nixie.you.act('conversation.post', { text: 'Carry on at the library.' });

    await waitFor(() => {
      expect(started.scripted.countLeft()).toBe(texts.length - 1);
    });

    return JSON.stringify(requests.at(-1)?.messages);
  };

  return {
    ...started,
    installedAtMs,
    site,
    browser,

    // Keeps an account of the site in the vault, and locks it on the Vault page.
    addLocked: async (username: string, password: string): Promise<string> => {
      const added = await started.nixie.you.act('vault.add', {
        kind: 'password',
        label: 'Library card',
        sites: ['https://library.example'],
        username,
        password,
        isAssistantOwned: false,
      });

      invariant(added.kind === 'done', `the entry ended ${added.kind}`);

      await browser.view.navigate(`${started.url}/vault`);
      await browser.clickButton('Lock');
      await browser.waitForSelector('[aria-label="Recovery code"]');

      return added.value.entryID;
    },

    // Keeps a card in the vault, and locks it on the Vault page.
    addLockedCard: async (): Promise<void> => {
      const added = await started.nixie.you.act('vault.add', {
        kind: 'card',
        label: 'Garden card',
        number: '4000 0000 0000 0002',
        expiry: '09/31',
        code: '123',
      });

      invariant(added.kind === 'done', `the card ended ${added.kind}`);

      await browser.view.navigate(`${started.url}/vault`);
      await browser.clickButton('Lock');
      await browser.waitForButton('Unlock');
    },

    // The assistant opens a page, and gives the ID of the view.
    openPage: async (url: string): Promise<string> => {
      const heard = await askFor({ name: 'computer_browser_open', input: { url } }, [
        'It is open.',
      ]);

      const viewID = /vue_[a-z\d]+/u.exec(heard)?.[0];

      invariant(viewID !== undefined, 'the page came with a view');

      return viewID;
    },
    askFor,

    // Approves the one card that waits, with a tap of the passkey. A card can name its button.
    approve: async (button = 'Approve') => {
      await browser.view.navigate(`${started.url}/approvals`);
      await browser.openCards();
      await browser.clickButton(button);
    },

    // What the assistant heard, once it took every answer of the script.
    readHeard: async (): Promise<string> => {
      await waitFor(() => {
        expect(started.scripted.countLeft()).toBe(0);
      });

      return JSON.stringify(requests.at(-1)?.messages);
    },

    // Stops nixie, and names each place that holds one of the passwords. secrets.secret-stored seals
    // the password itself.
    readHolders: async (passwords: readonly string[]): Promise<readonly string[]> => {
      await stop();

      const stored = await readStoredTexts(store, ['secrets.secret-stored']);

      const texts = [
        ...stored,
        ...started.logged.map((text) => ({ name: 'the server log', text })),
        ...requests.map((request) => ({
          name: 'a model request',
          text: JSON.stringify(request),
        })),
      ];

      return texts
        .filter((one) => passwords.some((password) => one.text.includes(password)))
        .map((one) => one.name);
    },
  };
}

test('it signs in with a locked account once you tap for it, and no event, log line, file or model request holds the password', async () => {
  const ctx = await setupTest();

  ctx.site.passwords.set('marlow', 'orchard-gate-plum-41');

  const entryID = await ctx.addLocked('marlow', 'orchard-gate-plum-41');
  const viewID = await ctx.openPage('https://library.example/sign-in');

  await ctx.askFor({ name: 'vault_sign_in', input: { viewID, entryID, submit: 'E3' } }, [
    'I wait for your yes.',
    'I am signed in.',
  ]);

  await ctx.approve('Sign in');

  const heard = await ctx.readHeard();
  const holders = await ctx.readHolders(['orchard-gate-plum-41']);

  expect(heard).toInclude('signed-in');
  expect(heard).toInclude('Your account');
  expect(holders).toStrictEqual([]);
});

test('it changes the password of a locked account once you tap for it, and no event, log line, file or model request holds either password', async () => {
  const ctx = await setupTest();

  ctx.site.passwords.set('marlow', 'orchard-gate-plum-41');

  const entryID = await ctx.addLocked('marlow', 'orchard-gate-plum-41');
  const viewID = await ctx.openPage('https://library.example/change');

  await ctx.askFor({ name: 'vault_change_password', input: { viewID, entryID, submit: 'E4' } }, [
    'I wait for your yes.',
    'The password is changed.',
  ]);

  await ctx.approve('Change the password');

  const heard = await ctx.readHeard();

  const made = ctx.site.passwords.get('marlow');

  invariant(made !== undefined, 'the site keeps the account');

  const holders = await ctx.readHolders(['orchard-gate-plum-41', made]);

  expect(made).not.toBe('orchard-gate-plum-41');
  expect(heard).toInclude('Your account');
  expect(holders).toStrictEqual([]);
});

test('it signs up with a password that nixie makes once you approve it, and no event, log line, file or model request holds it', async () => {
  const ctx = await setupTest();
  const viewID = await ctx.openPage('https://library.example/join');

  await ctx.askFor(
    {
      name: 'vault_sign_up',
      input: { viewID, submit: 'E3', label: 'Library card', username: 'marlow' },
    },
    ['I wait for your yes.', 'I have an account.'],
  );

  await ctx.approve('Sign up');

  const heard = await ctx.readHeard();

  const made = ctx.site.passwords.get('marlow');

  invariant(made !== undefined, 'the site made the account');

  const listed = await ctx.nixie.you.act('vault.read-entries', {});
  const holders = await ctx.readHolders([made]);

  expect(heard).toInclude('Your account');

  expect(listed).toMatchObject({
    kind: 'done',
    value: { entries: [{ label: 'Library card', username: 'marlow', isPending: false }] },
  });

  expect(holders).toStrictEqual([]);
});

test('it pays with a locked card once you tap for it, and no event, log line, file or model request holds its number', async () => {
  const ctx = await setupTest();

  await ctx.addLockedCard();

  const shop = createCheckoutSite(ctx.desktop);

  const viewID = await ctx.openPage(shop.address);

  await ctx.askFor(
    {
      name: 'wallet_pay',
      input: {
        viewID,
        submit: 'E7',
        amount: { value: '12.50', currency: 'EUR' },
        item: 'two trays of seedlings',
      },
    },
    ['I wait for your yes.', 'The seedlings are paid.'],
  );

  await ctx.browser.view.navigate(`${ctx.url}/approvals`);
  await ctx.browser.openCards();
  await ctx.browser.countSheets();
  await ctx.browser.clickButton('Pay');

  const heard = await ctx.readHeard();
  const sheets = await ctx.browser.readSheetCount();

  await ctx.browser.view.navigate(`${ctx.url}/wallet`);

  const wallet = await ctx.browser.waitForText('two trays of seedlings');
  const stored = await ctx.nixie.you.act('wallet.read', {});
  const holders = await ctx.readHolders(['4000 0000 0000 0002']);

  invariant(stored.kind === 'done', 'Wallet listed the purchase');

  expect(stored.value.purchases[0]?.status).toBe('paid');
  expect(sheets).toBe(1);
  expect(wallet).toInclude('12.50 EUR');
  expect(wallet).not.toInclude('No checkout total');
  expect(wallet).toInclude('seeds.example');
  expect(heard).toInclude('Thank you. You paid with');
  expect(shop.charges).toStrictEqual([['4000 0000 0000 0002', '09/31', '123']]);
  expect(holders).toStrictEqual([]);
});

test('it keeps an unconfirmed purchase marked as never charged after Wallet reloads', async () => {
  const ctx = await setupTest();

  await ctx.addLockedCard();

  const shop = createCheckoutSite(ctx.desktop);
  const reply = ctx.desktop.reply;

  const origin = new URL(shop.address).origin;

  const submissions: string[] = [];

  ctx.desktop.reply = async (ask) => {
    if (ask.kind !== 'type-secrets') {
      return reply(ask);
    }

    const opened = await ctx.desktop.question({
      kind: 'open-fill',
      ask: 1,
      origin,
      controls: ask.fields.map((control) => ({ control, origin, depth: 0 })),
    });

    invariant(opened.kind === 'open-fill' && opened.values !== null, 'the checkout got the card');

    submissions.push(ask.submit);

    return { kind: 'typed-secrets', hasFilled: true, stoppedAt: null, text: 'Card declined' };
  };

  const viewID = await ctx.openPage(shop.address);

  await ctx.askFor(
    {
      name: 'wallet_pay',
      input: {
        viewID,
        submit: 'E7',
        amount: { value: '12.50', currency: 'EUR' },
        item: 'a packet of seeds',
      },
    },
    ['I wait for your yes.', 'Check the charge with your bank.'],
  );

  await ctx.approve('Pay');
  await ctx.readHeard();
  await ctx.browser.view.navigate(`${ctx.url}/wallet`);
  await ctx.browser.waitForText('Check your bank');

  await ctx.browser.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 740,
    deviceScaleFactor: 1,
    mobile: true,
  });

  // Choose the month of the local shop's purchase even when the browser clock differs.
  await ctx.browser.view.evaluate(`(() => {
    const month = document.querySelector('input[type=month]');
    month.valueAsDate = new Date(${String(ctx.installedAtMs)});
    month.dispatchEvent(new Event('input', {bubbles:true}));
  })()`);

  await ctx.browser.clickButton('By shop');
  await ctx.browser.waitForText('1 purchase has no figure in dollars');

  const monthly = await ctx.browser.view.evaluate(`(() => {
    const panel = document.querySelector('main section:has(input[type=month])');
    return {
      month: panel.querySelector('input').value,
      group: panel.querySelector('button[aria-pressed=true]')?.textContent,
      unpriced: panel.textContent.includes('1 purchase has no figure in dollars'),
      shops: panel.querySelector('ul[aria-label="Spent per shop"]')?.childElementCount ?? 0
    };
  })()`);

  expect(monthly).toStrictEqual({
    month: new Date(ctx.installedAtMs).toISOString().slice(0, 7),
    group: 'By shop',
    unpriced: true,
    shops: 0,
  });

  await ctx.browser.clickButton('By card');
  await ctx.browser.waitForSelector('ul[aria-label="Spent per card"]');
  await ctx.browser.view.scrollTo('button[aria-label="Actions for a packet of seeds"]');
  await ctx.browser.view.click('button[aria-label="Actions for a packet of seeds"]');
  await ctx.browser.clickButton('Forget item');
  await ctx.browser.waitForButton('Keep');

  const safeChoice = await ctx.browser.view.evaluate('document.activeElement.textContent');

  expect(safeChoice).toBe('Keep');

  await ctx.browser.view.press('Escape');
  await ctx.browser.waitForSelector('button[aria-label="Actions for a packet of seeds"]:focus');
  await ctx.browser.clickButton('Never charged');
  await ctx.browser.waitForButton('Cancel');
  await ctx.browser.view.press('Escape');
  await ctx.browser.waitForButton('Never charged');

  const focused = await ctx.browser.view.evaluate('document.activeElement.textContent');

  expect(focused).toBe('Never charged');

  await ctx.browser.clickButton('Never charged');
  await ctx.browser.waitForButton('Mark as never charged');
  await ctx.browser.waitForPaint();

  const fits = await ctx.browser.view
    .evaluate(`[...document.querySelectorAll('main, main button, main input, main li')].every(node => {
    const box = node.getBoundingClientRect();
    return box.left >= 0 && box.right <= innerWidth;
  })`);

  expect(fits).toBe(true);

  await ctx.browser.clickButton('Mark as never charged');
  await ctx.browser.waitForText('You marked it as never charged');
  await ctx.browser.view.navigate(`${ctx.url}/wallet`);

  const wallet = await ctx.browser.waitForText('You marked it as never charged');
  const stored = await ctx.nixie.you.act('wallet.read', {});

  expect(wallet).toInclude('a packet of seeds');
  expect(wallet).not.toInclude('Never charged');

  invariant(stored.kind === 'done', 'Wallet listed the purchase');

  expect(stored.value.purchases[0]?.status).toBe('not-charged');
  expect(submissions).toStrictEqual(['E7']);
  expect(shop.charges).toHaveLength(0);
});
