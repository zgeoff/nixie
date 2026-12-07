import { expect, test } from 'bun:test';
import { network } from '@heynixie/mock-server';
import { waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { deriveWrapKey } from '../lock/derive-wrap-key';
import { openLockCopy } from '../lock/open-lock-copy';
import { parseRecoveryCode } from '../lock/parse-recovery-code';
import { store } from '../mocks/store';
import { vaultStore } from '../mocks/vault-store';
import { createDeviceSession } from '../test-utils/create-device-session';
import { registerStubPasskeyPrompt } from '../test-utils/register-stub-passkey-prompt';
import { renderRoute } from '../test-utils/render-route';
import { seedMockLock } from '../test-utils/seed-mock-lock';

async function setupTest() {
  await createDeviceSession();

  await vaultStore.groups.create({ shortID: 'g-default', name: 'default', isDefault: true });
  await vaultStore.groups.create({ shortID: 'g-forum', name: 'forum' });

  return {
    user: userEvent.setup(),
    openPasskeyWindow: async () => {
      await store.passkeyRows.create({});

      await store.passkeyChecks.create({
        challenge: 'earlier',
        choice: 'approve',
        credentialID: 'credential',
        proposalID: 'earlier',
      });
    },
  };
}

test('it lists an entry with its group and origin, and never its password', async () => {
  await setupTest();

  await vaultStore.entries.create({
    account: 'acct-1',
    label: 'Forum login',
    group: 'forum',
    origins: ['https://forum.example.org'],
    username: 'nix',
    password: 'hunter2-not-real',
  });

  const rendered = renderRoute('/vault');

  const row = await rendered.findByRole('listitem', { name: 'Forum login' });

  expect({
    row: row.textContent,
    leaks: document.body.innerHTML.includes('hunter2-not-real'),
  }).toStrictEqual({
    row: expect.toInclude('Group forum · https://forum.example.org · nix'),
    leaks: false,
  });
});

test('it adds an entry in the default group when the passkey window is open', async () => {
  const ctx = await setupTest();

  await ctx.openPasskeyWindow();

  const rendered = renderRoute('/vault');

  const label = await rendered.findByLabelText('Label');

  const submit = rendered.getByRole('button', { name: 'Add entry' });

  await waitFor(() => {
    expect(submit).toBeEnabled();
  });

  await ctx.user.type(label, 'Shop login');
  await ctx.user.type(rendered.getByLabelText(/^Site/u), 'https://shop.example.org/sign-in');
  await ctx.user.type(rendered.getByLabelText('Password'), 'pw-not-real-1');
  await ctx.user.click(rendered.getByRole('button', { name: 'Add entry' }));
  await rendered.findByText('The entry is added.');

  expect(
    vaultStore.entries.all().map((entry) => ({
      label: entry.label,
      group: entry.group,
      origins: entry.origins,
    })),
  ).toStrictEqual([
    { label: 'Shop login', group: 'default', origins: ['https://shop.example.org'] },
  ]);
});

test('it adds a card with its monthly budget, and lists it without its number', async () => {
  const ctx = await setupTest();

  await ctx.openPasskeyWindow();

  const rendered = renderRoute('/vault');

  const label = await rendered.findByLabelText('Card label');

  const submit = rendered.getByRole('button', { name: 'Add card' });

  await waitFor(() => {
    expect(submit).toBeEnabled();
  });

  await ctx.user.type(label, 'Travel card');
  await ctx.user.type(rendered.getByLabelText('Billing currency, such as AUD'), 'aud');
  await ctx.user.type(rendered.getByLabelText('Card number'), '4929111122223333');
  await ctx.user.type(rendered.getByLabelText('Expiry, such as 12/30'), '12/31');
  await ctx.user.type(rendered.getByLabelText('Security code'), '58173');
  await ctx.user.type(rendered.getByLabelText(/^Monthly budget in US dollars, 65/u), '40.00');
  await ctx.user.click(submit);
  await rendered.findByText('The card is added.');

  const row = await rendered.findByRole('listitem', { name: 'Travel card' });

  expect({
    row: row.textContent,
    leaks: document.body.innerHTML.includes('4929111122223333'),
  }).toStrictEqual({
    row: expect.toInclude('Group default · Card · AUD · Monthly budget 40.00 USD'),
    leaks: false,
  });
});

test('it changes the monthly budget of a card', async () => {
  const ctx = await setupTest();

  await ctx.openPasskeyWindow();

  await vaultStore.entries.create({
    account: 'card-1',
    kind: 'card',
    label: 'Travel card',
    group: 'default',
    origins: [],
    password: JSON.stringify({ number: '4929111122223333', expiry: '12/31', code: '58173' }),
    currency: 'AUD',
    monthlyBudget: '65.00',
  });

  const rendered = renderRoute('/vault');

  const form = await rendered.findByRole('form', {
    name: 'Change the monthly budget of Travel card',
  });

  const input = within(form).getByLabelText('Monthly budget in US dollars');
  const save = within(form).getByRole('button', { name: 'Save budget' });

  await waitFor(() => {
    expect(save).toBeEnabled();
  });

  await ctx.user.clear(input);
  await ctx.user.type(input, '30.50');
  await ctx.user.click(save);

  await waitFor(() => {
    expect(vaultStore.entries.all().map((entry) => entry.monthlyBudget)).toStrictEqual(['30.50']);
  });
});

test('it reveals a card with a tap and hides it again', async () => {
  const ctx = await setupTest();

  registerStubPasskeyPrompt();

  await ctx.openPasskeyWindow();

  await vaultStore.entries.create({
    account: 'card-1',
    kind: 'card',
    label: 'Travel card',
    group: 'default',
    origins: [],
    password: JSON.stringify({ number: '4929111122223333', expiry: '12/31', code: '58173' }),
    monthlyBudget: '65.00',
  });

  const rendered = renderRoute('/vault');

  const reveal = await rendered.findByRole('button', { name: 'Reveal card' });

  await waitFor(() => {
    expect(reveal).toBeEnabled();
  });

  await ctx.user.click(reveal);

  const output = await rendered.findByLabelText('Card', { selector: 'output' });

  await ctx.user.click(rendered.getByRole('button', { name: 'Hide card' }));

  expect({
    shown: output.textContent,
    hiddenAfter: rendered.queryByLabelText('Card', { selector: 'output' }),
  }).toStrictEqual({ shown: '4929111122223333 · 12/31 · 58173', hiddenAfter: null });
});

test('it forgets an entry after a confirm and then shows it forgotten without a label', async () => {
  const ctx = await setupTest();

  await ctx.openPasskeyWindow();

  await vaultStore.entries.create({
    account: 'acct-1',
    label: 'Forum login',
    group: 'forum',
    origins: ['https://forum.example.org'],
    password: 'pw-not-real-2',
  });

  const rendered = renderRoute('/vault');

  const forget = await rendered.findByRole('button', { name: 'Forget' });

  await waitFor(() => {
    expect(forget).toBeEnabled();
  });

  await ctx.user.click(forget);
  await ctx.user.click(rendered.getByRole('button', { name: 'Confirm forget' }));

  const row = await rendered.findByRole('listitem', { name: 'Forgotten entry acct-1' });

  expect(row.textContent).toInclude('Forgotten');
});

test('it shows no password and says so when the passkey prompt fails on a reveal', async () => {
  const ctx = await setupTest();

  await ctx.openPasskeyWindow();

  await vaultStore.entries.create({
    account: 'acct-1',
    label: 'Forum login',
    group: 'forum',
    origins: ['https://forum.example.org'],
    password: 'pw-not-real-3',
  });

  const rendered = renderRoute('/vault');

  const reveal = await rendered.findByRole('button', { name: 'Reveal password' });

  await waitFor(() => {
    expect(reveal).toBeEnabled();
  });

  await ctx.user.click(reveal);

  const alert = await rendered.findByRole('alert');

  expect({
    alert: alert.textContent,
    leaks: document.body.innerHTML.includes('pw-not-real-3'),
  }).toStrictEqual({
    alert: expect.any(String),
    leaks: false,
  });
});

test('it offers no removal for the default group', async () => {
  const ctx = await setupTest();

  await ctx.openPasskeyWindow();

  const rendered = renderRoute('/vault');

  const defaultRow = await rendered.findByRole('listitem', { name: 'default' });

  const forumRow = rendered.getByRole('listitem', { name: 'forum' });

  expect({
    defaultRemovals: within(defaultRow).queryAllByRole('button', { name: 'Remove' }).length,
    forumRemovals: within(forumRow).queryAllByRole('button', { name: 'Remove' }).length,
  }).toStrictEqual({ defaultRemovals: 0, forumRemovals: 1 });
});

test('it shows the password after a fresh tap on a reveal, and hides it again', async () => {
  const ctx = await setupTest();

  const prompt = registerStubPasskeyPrompt();

  await ctx.openPasskeyWindow();

  await vaultStore.entries.create({
    account: 'acct-1',
    label: 'Forum login',
    group: 'forum',
    origins: ['https://forum.example.org'],
    password: 'pw-not-real-4',
  });

  const rendered = renderRoute('/vault');

  const reveal = await rendered.findByRole('button', { name: 'Reveal password' });

  await waitFor(() => {
    expect(reveal).toBeEnabled();
  });

  await ctx.user.click(reveal);

  const shown = await rendered.findByLabelText('Password', { selector: 'output' });

  await ctx.user.click(rendered.getByRole('button', { name: 'Hide password' }));

  expect({
    shown: shown.textContent,
    taps: prompt.taps(),
    hiddenAfter: rendered.queryByLabelText('Password', { selector: 'output' }),
  }).toStrictEqual({ shown: 'pw-not-real-4', taps: 1, hiddenAfter: null });
});

test('it changes the password of an entry and keeps its group', async () => {
  const ctx = await setupTest();

  await ctx.openPasskeyWindow();

  await vaultStore.entries.create({
    account: 'acct-1',
    label: 'Forum login',
    group: 'forum',
    origins: ['https://forum.example.org'],
    password: 'pw-not-real-5',
  });

  const rendered = renderRoute('/vault');

  const form = await rendered.findByRole('form', { name: 'Change Forum login' });

  const groupSelect = within(form).getByLabelText('Group');

  await waitFor(() => {
    expect(groupSelect).toHaveValue('forum');
  });

  await ctx.user.type(within(form).getByLabelText('New password'), 'pw-not-real-6');

  await waitFor(() => {
    expect(within(form).getByRole('button', { name: 'Save changes' })).toBeEnabled();
  });

  await ctx.user.click(within(form).getByRole('button', { name: 'Save changes' }));

  await waitFor(() => {
    expect(vaultStore.entries.all().map((entry) => entry.password)).toStrictEqual([
      'pw-not-real-6',
    ]);
  });

  expect(vaultStore.entries.all().map((entry) => entry.group)).toStrictEqual(['forum']);
});

test('it moves an entry to the group that the select names', async () => {
  const ctx = await setupTest();

  await ctx.openPasskeyWindow();

  await vaultStore.entries.create({
    account: 'acct-1',
    label: 'Forum login',
    group: 'forum',
    origins: ['https://forum.example.org'],
    password: 'pw-not-real-7',
  });

  const rendered = renderRoute('/vault');

  const form = await rendered.findByRole('form', { name: 'Change Forum login' });

  await waitFor(() => {
    expect(within(form).getByRole('option', { name: 'default' })).toBeInTheDocument();
  });

  await ctx.user.selectOptions(within(form).getByLabelText('Group'), 'default');
  await ctx.user.click(within(form).getByRole('button', { name: 'Save changes' }));

  await waitFor(() => {
    expect(vaultStore.entries.all().map((entry) => entry.group)).toStrictEqual(['default']);
  });
});

test('it adds a group, makes it the default and removes the old default', async () => {
  const ctx = await setupTest();

  await ctx.openPasskeyWindow();

  const rendered = renderRoute('/vault');

  const nameInput = await rendered.findByLabelText('Name of the new group');

  await ctx.user.type(nameInput, 'club');

  await waitFor(() => {
    expect(rendered.getByRole('button', { name: 'Add group' })).toBeEnabled();
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Add group' }));

  const clubRow = await rendered.findByRole('listitem', { name: 'club' });

  await ctx.user.click(within(clubRow).getByRole('button', { name: 'Make default' }));

  await waitFor(() => {
    expect(vaultStore.groups.all().map((group) => [group.name, group.isDefault])).toStrictEqual([
      ['default', false],
      ['forum', false],
      ['club', true],
    ]);
  });

  const defaultRow = rendered.getByRole('listitem', { name: 'default' });

  await ctx.user.click(within(defaultRow).getByRole('button', { name: 'Remove' }));

  await waitFor(() => {
    expect(vaultStore.groups.all().map((group) => group.name)).toStrictEqual(['forum', 'club']);
  });
});

test('it locks an entry with no tap once the vault has a lock key, marks it locked and shows the backup state of the lock', async () => {
  const ctx = await setupTest();

  const prompt = registerStubPasskeyPrompt();

  await store.passkeyRows.create({ credentialID: 'stub-credential', label: 'Desk key' });

  await seedMockLock({
    salt: 'c2FsdC1vZi10aGUtdmF1bHQ',
    holders: [
      {
        credentialID: 'stub-credential',
        prfOutput: new Uint8Array(32).fill(7).toBase64({ alphabet: 'base64url' }),
      },
    ],
    recoveryCode: new Uint8Array(32).fill(4),
  });

  await vaultStore.entries.create({
    account: 'acct-1',
    label: 'Forum login',
    group: 'forum',
    origins: ['https://forum.example.org'],
    password: 'pw-not-real-5',
  });

  const rendered = renderRoute('/vault');

  const lock = await rendered.findByRole('button', { name: 'Lock' });

  await waitFor(() => {
    expect(lock).toBeEnabled();
  });

  await ctx.user.click(lock);

  const row = await rendered.findByRole('listitem', { name: 'Forum login' });

  await within(row).findByRole('button', { name: 'Unlock' });

  const backup = await rendered.findByText(/^Key backups:/u);

  expect({
    mark: row.textContent,
    taps: prompt.taps(),
    code: within(row).queryByLabelText('Recovery code'),
    isLocked: vaultStore.entries.all().map((entry) => entry.isLocked),
    backup: backup.textContent,
  }).toStrictEqual({
    mark: expect.toInclude('Locked'),
    taps: 0,
    code: null,
    isLocked: [true],
    backup: expect.toInclude('Key backups: pending'),
  });
});

test('it asks one tap at the first lock in a vault, locks the entry, and shows a recovery code that opens the stored recovery copy', async () => {
  const ctx = await setupTest();

  const prompt = registerStubPasskeyPrompt();

  await store.passkeyRows.create({ credentialID: 'stub-credential', label: 'Desk key' });

  await vaultStore.entries.create({
    account: 'acct-1',
    label: 'Forum login',
    group: 'forum',
    origins: ['https://forum.example.org'],
    password: 'pw-not-real-5',
  });

  const rendered = renderRoute('/vault');

  const lock = await rendered.findByRole('button', { name: 'Lock' });

  await waitFor(() => {
    expect(lock).toBeEnabled();
  });

  await ctx.user.click(lock);

  const shown = await rendered.findByLabelText('Recovery code', { selector: 'output' });

  await rendered.findByRole('button', { name: 'Unlock' });

  const lockKey = vaultStore.lockKeys.all().at(0);
  const code = parseRecoveryCode(shown.textContent);

  const key = await deriveWrapKey(code ?? new Uint8Array(32), lockKey?.salt ?? '', 'recovery');
  const opened = await openLockCopy(lockKey?.recoveryCopy ?? '', key, 'recovery');

  expect({
    text: shown.textContent,
    opensRecoveryCopy: opened !== null,
    taps: prompt.taps(),
    isLocked: vaultStore.entries.all().map((entry) => entry.isLocked),
    holders: vaultStore.lockCopies.all().map((copy) => copy.credentialID),
  }).toStrictEqual({
    text: expect.stringMatching(/^(?:[A-Z2-7]{4} ){12}[A-Z2-7]{4}$/u),
    opensRecoveryCopy: true,
    taps: 1,
    isLocked: [true],
    holders: ['stub-credential'],
  });
});

test('it shows the recovery code of the first lock once, and drops it when you say you saved it', async () => {
  const ctx = await setupTest();

  registerStubPasskeyPrompt();

  await store.passkeyRows.create({ credentialID: 'stub-credential', label: 'Desk key' });

  await vaultStore.entries.create({
    account: 'acct-1',
    label: 'Forum login',
    group: 'forum',
    origins: ['https://forum.example.org'],
    password: 'pw-not-real-5',
  });

  const rendered = renderRoute('/vault');

  const lock = await rendered.findByRole('button', { name: 'Lock' });

  await waitFor(() => {
    expect(lock).toBeEnabled();
  });

  await ctx.user.click(lock);
  await rendered.findByLabelText('Recovery code', { selector: 'output' });
  await ctx.user.click(rendered.getByRole('button', { name: 'I saved the recovery code' }));

  expect(rendered.queryByLabelText('Recovery code')).toBeNull();
});

test('it shows no recovery code, and says to make a new one, when the vault holds another recovery copy than the one it sent', async () => {
  const ctx = await setupTest();

  registerStubPasskeyPrompt();

  await store.passkeyRows.create({ credentialID: 'stub-credential', label: 'Desk key' });

  await vaultStore.entries.create({
    account: 'acct-1',
    label: 'Forum login',
    group: 'forum',
    origins: ['https://forum.example.org'],
    password: 'pw-not-real-5',
  });

  // the setup answers as stored, and the vault then holds a recovery copy that another setup made
  network.use(
    http.post('https://nixie.test/rpc/vault/setUpPasskey', async () => {
      await vaultStore.lockKeys.create({
        publicKey: 'A'.repeat(80),
        salt: 'c2FsdC1vZi10aGUtdmF1bHQ',
        recoveryCopy: 'B'.repeat(80),
      });

      return HttpResponse.json({ json: {}, meta: [] });
    }),
  );

  const rendered = renderRoute('/vault');

  const lock = await rendered.findByRole('button', { name: 'Lock' });

  await waitFor(() => {
    expect(lock).toBeEnabled();
  });

  await ctx.user.click(lock);

  const alert = await rendered.findByRole('alert');

  expect({
    alert: alert.textContent,
    code: rendered.queryByLabelText('Recovery code'),
    isLocked: vaultStore.entries.all().map((entry) => entry.isLocked),
  }).toStrictEqual({
    alert:
      'This page could not confirm that the vault kept the recovery code it made, so it shows you none. Make a new recovery code on the Passkeys page.',
    code: null,
    isLocked: [false],
  });
});

test('it shows no recovery code, and says to make a new one, when the read that confirms the stored recovery copy fails', async () => {
  const ctx = await setupTest();

  registerStubPasskeyPrompt();

  await store.passkeyRows.create({ credentialID: 'stub-credential', label: 'Desk key' });

  await vaultStore.entries.create({
    account: 'acct-1',
    label: 'Forum login',
    group: 'forum',
    origins: ['https://forum.example.org'],
    password: 'pw-not-real-5',
  });

  // the setup answers as stored, and every challenge that the page asks for after it is lost
  network.use(
    http.post('https://nixie.test/rpc/vault/setUpPasskey', () => {
      network.use(
        http.post('https://nixie.test/rpc/passkeys/challenge', () => HttpResponse.error()),
      );

      return HttpResponse.json({ json: {}, meta: [] });
    }),
  );

  const rendered = renderRoute('/vault');

  const lock = await rendered.findByRole('button', { name: 'Lock' });

  await waitFor(() => {
    expect(lock).toBeEnabled();
  });

  await ctx.user.click(lock);

  const alert = await rendered.findByRole('alert');

  expect({
    alert: alert.textContent,
    code: rendered.queryByLabelText('Recovery code'),
    isLocked: vaultStore.entries.all().map((entry) => entry.isLocked),
  }).toStrictEqual({
    alert:
      'This page could not confirm that the vault kept the recovery code it made, so it shows you none. Make a new recovery code on the Passkeys page.',
    code: null,
    isLocked: [false],
  });
});

test('it shows no recovery code, and says what to do, when the vault stores the first setup and its reply is lost', async () => {
  const ctx = await setupTest();

  registerStubPasskeyPrompt();

  await store.passkeyRows.create({ credentialID: 'stub-credential', label: 'Desk key' });

  await vaultStore.entries.create({
    account: 'acct-1',
    label: 'Forum login',
    group: 'forum',
    origins: ['https://forum.example.org'],
    password: 'pw-not-real-5',
  });

  // the vault stores the setup, as the request it passes on shows, and the reply never arrives
  network.use(
    http.post(
      'https://nixie.test/rpc/vault/setUpPasskey',
      async (info) => {
        await fetch(info.request.clone());

        return HttpResponse.error();
      },
      { once: true },
    ),
  );

  const rendered = renderRoute('/vault');

  const lock = await rendered.findByRole('button', { name: 'Lock' });

  await waitFor(() => {
    expect(lock).toBeEnabled();
  });

  await ctx.user.click(lock);

  const alert = await rendered.findByRole('alert');

  expect({
    alert: alert.textContent,
    code: rendered.queryByLabelText('Recovery code'),
    storedSetups: vaultStore.lockKeys.all().length,
    isLocked: vaultStore.entries.all().map((entry) => entry.isLocked),
  }).toStrictEqual({
    alert:
      'The vault did not answer, so this page cannot tell whether it kept the new lock key, and it shows you no recovery code. Click Lock again. If the entry then locks and no recovery code shows, make a new one on the Passkeys page.',
    code: null,
    storedSetups: 1,
    isLocked: [false],
  });
});

test('it asks for no tap and shows no recovery code at a lock that finds the lock key another tab made in the meantime', async () => {
  const ctx = await setupTest();

  const prompt = registerStubPasskeyPrompt();

  await store.passkeyRows.create({ credentialID: 'stub-credential', label: 'Desk key' });

  await vaultStore.entries.create({
    account: 'acct-1',
    label: 'Forum login',
    group: 'forum',
    origins: ['https://forum.example.org'],
    password: 'pw-not-real-5',
  });

  // the first lock finds no lock key, and the vault gets one before the page asks for a challenge
  network.use(
    http.post(
      'https://nixie.test/rpc/vault/lock',
      async () => {
        await seedMockLock({
          salt: 'c2FsdC1vZi10aGUtdmF1bHQ',
          holders: [
            {
              credentialID: 'stub-credential',
              prfOutput: new Uint8Array(32).fill(7).toBase64({ alphabet: 'base64url' }),
            },
          ],
          recoveryCode: new Uint8Array(32).fill(4),
        });

        return HttpResponse.json(
          {
            json: { defined: true, code: 'NO_LOCK_KEY', status: 409, message: 'no lock key' },
            meta: [],
          },
          { status: 409 },
        );
      },
      { once: true },
    ),
  );

  const rendered = renderRoute('/vault');

  const lock = await rendered.findByRole('button', { name: 'Lock' });

  await waitFor(() => {
    expect(lock).toBeEnabled();
  });

  await ctx.user.click(lock);
  await rendered.findByRole('button', { name: 'Unlock' });

  expect({
    taps: prompt.taps(),
    code: rendered.queryByLabelText('Recovery code'),
    isLocked: vaultStore.entries.all().map((entry) => entry.isLocked),
  }).toStrictEqual({ taps: 0, code: null, isLocked: [true] });
});

test('it asks the tap of the first lock on the one challenge it read, and reads no other challenge before the tap', async () => {
  const ctx = await setupTest();

  const prompt = registerStubPasskeyPrompt();

  await store.passkeyRows.create({ credentialID: 'stub-credential', label: 'Desk key' });

  await vaultStore.entries.create({
    account: 'acct-1',
    label: 'Forum login',
    group: 'forum',
    origins: ['https://forum.example.org'],
    password: 'pw-not-real-5',
  });

  // how many taps the page had asked for when it read each challenge; the mock vault answers each
  const tapsAtChallenge: number[] = [];

  network.use(
    http.post('https://nixie.test/rpc/passkeys/challenge', () => {
      tapsAtChallenge.push(prompt.taps());
    }),
  );

  const rendered = renderRoute('/vault');

  const lock = await rendered.findByRole('button', { name: 'Lock' });

  await waitFor(() => {
    expect(lock).toBeEnabled();
  });

  await ctx.user.click(lock);
  await rendered.findByRole('button', { name: 'Unlock' });

  // one challenge before the tap, and the read that confirms the stored recovery copy after it
  expect(tapsAtChallenge).toStrictEqual([0, 1]);
});

test('it asks a tap to forget a locked entry while the passkey window is open', async () => {
  const ctx = await setupTest();

  const prompt = registerStubPasskeyPrompt();

  await ctx.openPasskeyWindow();

  await vaultStore.entries.create({
    account: 'acct-1',
    label: 'Forum login',
    group: 'forum',
    origins: ['https://forum.example.org'],
    password: 'pw-not-real-8',
    isLocked: true,
  });

  const rendered = renderRoute('/vault');

  const forget = await rendered.findByRole('button', { name: 'Forget' });

  await waitFor(() => {
    expect(forget).toBeEnabled();
  });

  await ctx.user.click(forget);
  await ctx.user.click(rendered.getByRole('button', { name: 'Confirm forget' }));
  await rendered.findByRole('listitem', { name: 'Forgotten entry acct-1' });

  expect(prompt.taps()).toBe(1);
});

test('it unlocks a locked entry and offers the lock again', async () => {
  const ctx = await setupTest();

  registerStubPasskeyPrompt();

  await ctx.openPasskeyWindow();

  await vaultStore.entries.create({
    account: 'acct-1',
    label: 'Forum login',
    group: 'forum',
    origins: ['https://forum.example.org'],
    password: 'pw-not-real-6',
    isLocked: true,
  });

  const rendered = renderRoute('/vault');

  const unlock = await rendered.findByRole('button', { name: 'Unlock' });

  await waitFor(() => {
    expect(unlock).toBeEnabled();
  });

  await ctx.user.click(unlock);
  await rendered.findByRole('button', { name: 'Lock' });

  expect(vaultStore.entries.all().map((entry) => entry.isLocked)).toStrictEqual([false]);
});

test('it shows the backup state that an earlier lock left when the page loads', async () => {
  await setupTest();

  await vaultStore.backups.create({ state: 'pending' });

  const rendered = renderRoute('/vault');

  const line = await rendered.findByText(/^Key backups:/u);

  expect(line.textContent).toInclude('Key backups: pending');
});

test('it updates the backup state once the backup publishes', async () => {
  await setupTest();

  const backup = await vaultStore.backups.create({ state: 'pending' });

  const rendered = renderRoute('/vault');

  await rendered.findByText(/^Key backups: pending/u);

  await vaultStore.backups.update(backup, {
    data: (draft) => {
      draft.state = 'complete';
    },
  });

  const complete = await rendered.findByText(/^Key backups: complete/u, {}, { timeout: 5000 });

  expect(complete).toBeInTheDocument();
});
