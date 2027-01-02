import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PromptEnd } from '../../system/passkeys/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { render } from '../../system/test-utils/render.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import type { VaultEntry } from './types.ts';
import { vaultModule } from './vault-module.ts';
import { VaultPage } from './vault-page.tsx';

function setupTest() {
  const vault = {
    entries: [],
    groups: [
      { groupID: 'group-1', name: 'default', isDefault: true },
      { groupID: 'group-2', name: 'market', isDefault: false },
    ],
    takesCards: true,
  };

  const stub = buildStubNixie({
    'devices.list-passkeys': [],
    'vault.read-lock': { lock: null, isSetUp: false, locked: 0 },
    'vault.read-entries': vault,
  });

  const sheets: PromptEnd[] = [];

  const nixie = {
    ...stub.nixie,
    passkeys: {
      ...stub.nixie.passkeys,
      prompts: {
        tap: () => Promise.resolve(sheets.shift() ?? ({ kind: 'cancelled' } as const)),
        makePasskey: () => Promise.resolve({ kind: 'cancelled' } as const),
      },
    },
  };

  return {
    stub,
    nixie,
    sheets,
    addPasskey: () => {
      stub.updateValue('devices.list-passkeys', [
        {
          passkeyID: 'passkey-1',
          label: 'Shed laptop',
          isSynced: false,
          allowedBy: 'host-code',
          addedAtMs: 1_800_000_000_000,
          lastUsedAtMs: null,
          endedAtMs: null,
          neededFor: [],
        },
      ]);
    },
    vault,
    show: () => render(<VaultPage />, { nixie, modules: [vaultModule] }),
    showEntries: async (...entries: readonly VaultEntry[]) => {
      stub.updateValue('vault.read-entries', { ...vault, entries });

      const rendered = render(<VaultPage />, { nixie, modules: [vaultModule] });

      const rows = await rendered.findByRole('list', { name: 'Entries' });

      return { rendered, rows: within(rows) };
    },
    buildEntry: (entry: Partial<VaultEntry> = {}): VaultEntry => ({
      entryID: 'entry-1',
      shortID: 'acc_k3m9',
      kind: 'password',
      groupID: 'group-1',
      label: 'Tide shop',
      username: 'marlow',
      sites: ['https://tide.example'],
      isAssistantOwned: false,
      isPending: false,
      isLocked: false,
      isForgotten: false,
      refs: ['secret-1'],
      warning: null,
      ...entry,
    }),
    listCalls: (operation: string) =>
      stub.calls.filter((call) => call.operation === operation).map((call) => call.input),
  };
}

test('it keeps both drafts while switching item types and drops both on close', async () => {
  const ctx = setupTest();
  const page = ctx.show();

  const open = await page.findByRole('button', { name: 'Add an item' });

  await userEvent.click(open);

  const dialog = within(page.getByRole('dialog', { name: 'Add an item' }));

  await userEvent.type(dialog.getByLabelText('Label'), 'Orchard');
  await userEvent.click(dialog.getByRole('button', { name: 'Card' }));
  await userEvent.type(dialog.getByLabelText('Card label'), 'Garden');
  await userEvent.click(dialog.getByRole('button', { name: 'Account' }));

  expect(dialog.getByLabelText('Label')).toHaveValue('Orchard');

  await userEvent.keyboard('{Escape}');

  expect(open).toHaveFocus();

  await userEvent.click(open);

  expect(page.getByLabelText('Label')).toHaveValue('');

  await userEvent.click(page.getByRole('button', { name: 'Card' }));

  expect(page.getByLabelText('Card label')).toHaveValue('');
});

test.each([
  ['#vault-add-heading', 'Account'],
  ['#vault-add-card-heading', 'Card'],
])('it opens the right fields for %s', async (hash, fields) => {
  const ctx = setupTest();
  const previous = globalThis.location.hash;

  globalThis.location.hash = hash;

  onTestFinished(() => {
    globalThis.location.hash = previous;
  });

  const page = ctx.show();

  await page.findByRole('group', { name: fields });

  expect(page.getByRole('dialog', { name: 'Add an item' })).toBeVisible();

  await userEvent.click(page.getByRole('button', { name: 'Close' }));

  expect(globalThis.location.hash).toBe('');
});

test.each(['#vault-add-heading', '#vault-add-card-heading'])(
  'it gives the focus to Add an item when you leave the fields that %s opened',
  async (hash) => {
    const ctx = setupTest();
    const previous = globalThis.location.hash;

    globalThis.location.hash = hash;

    onTestFinished(() => {
      globalThis.location.hash = previous;
    });

    const page = ctx.show();

    await page.findByRole('dialog', { name: 'Add an item' });
    await userEvent.keyboard('{Escape}');

    await waitFor(() => {
      expect(page.getByRole('button', { name: 'Add an item' })).toHaveFocus();
    });
  },
);

test('it links to the entries and each available section with focusable headings', async () => {
  const ctx = setupTest();
  const rendered = ctx.show();

  const sections = await rendered.findByRole('navigation', { name: 'Vault sections' });

  const links = within(sections)
    .getAllByRole('link')
    .map((link) => {
      const heading = rendered.getByRole('heading', { name: link.textContent });

      return [
        link.textContent,
        link.getAttribute('href'),
        heading.id,
        heading.getAttribute('tabindex'),
      ];
    });

  expect(links).toStrictEqual([
    ['Entries', '#vault-entries-heading', 'vault-entries-heading', '-1'],
    ['Groups', '#vault-groups-heading', 'vault-groups-heading', '-1'],
    ['Locked secrets', '#locked-secrets-heading', 'locked-secrets-heading', '-1'],
  ]);
});

test('it returns focus to the entry menu after keeping an entry', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  const shown = await ctx.showEntries(ctx.buildEntry());

  await user.click(shown.rows.getByRole('button', { name: 'Actions for Tide shop' }));
  await user.click(shown.rows.getByRole('menuitem', { name: 'Forget' }));
  await user.click(shown.rows.getByRole('button', { name: 'Keep' }));

  expect(shown.rows.getByRole('button', { name: 'Actions for Tide shop' })).toHaveFocus();
});

test('it focuses the linked section when the vault finishes loading', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('vault.read-entries');
  const previousHash = globalThis.location.hash;

  globalThis.location.hash = '#vault-groups-heading';

  onTestFinished(() => {
    globalThis.location.hash = previousHash;
  });

  const rendered = ctx.show();

  await rendered.findByText('Loading the vault…');

  gate.resolve();

  const heading = await rendered.findByRole('heading', { name: 'Groups' });

  expect(heading).toHaveFocus();
});

test.each(['MARKET', 'birch', 'orchard.example', 'gull'])(
  'it finds an entry by its visible details matching %s without opening it',
  async (words) => {
    const ctx = setupTest();
    const user = userEvent.setup();

    const shown = await ctx.showEntries(
      ctx.buildEntry(),
      ctx.buildEntry({
        entryID: 'entry-2',
        label: 'Birch',
        groupID: 'group-2',
        sites: ['https://orchard.example'],
        username: 'gull',
      }),
    );

    await user.type(shown.rendered.getByRole('searchbox', { name: 'Find an entry' }), words);

    expect({
      names: shown.rows.getAllByRole('listitem').map((row) => row.getAttribute('aria-label')),
      reveals: ctx.listCalls('secrets.reveal'),
    }).toStrictEqual({ names: ['Birch'], reveals: [] });
  },
);

test('it matches word in a label without matching every password entry', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  const shown = await ctx.showEntries(
    ctx.buildEntry(),
    ctx.buildEntry({ entryID: 'entry-2', label: 'Word games' }),
  );

  await user.type(shown.rendered.getByRole('searchbox'), 'word');

  const labels = shown.rows.getAllByRole('listitem').map((row) => row.getAttribute('aria-label'));

  expect(labels).toStrictEqual(['Word games']);
});

test('it searches neither forgotten details nor internal references', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  const shown = await ctx.showEntries(
    ctx.buildEntry({ refs: ['orchard'] }),
    ctx.buildEntry({ entryID: 'entry-2', label: 'Orchard', isForgotten: true }),
  );

  await user.type(shown.rendered.getByRole('searchbox'), 'orchard');

  expect(shown.rendered.getByText('No entries match your search.')).toBeInTheDocument();
  expect(shown.rows.queryByRole('listitem')).toBeNull();
});

test('it hides a revealed value when the entry leaves the results and stays hidden on Escape', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.stub.updateValue('secrets.reveal', { value: 'clay-lantern' });

  const shown = await ctx.showEntries(ctx.buildEntry());

  await user.click(shown.rows.getByRole('button', { name: 'Reveal password' }));
  await shown.rows.findByLabelText('Password');
  await user.type(shown.rendered.getByRole('searchbox'), 'clay-lantern');
  await user.keyboard('{Escape}');

  expect(shown.rows.getByRole('button', { name: 'Reveal password' })).toBeInTheDocument();
  expect(shown.rendered.container).not.toHaveTextContent('clay-lantern');
});

test('it keeps an unfinished edit as the filtered row changes', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  const shown = await ctx.showEntries(ctx.buildEntry());

  await user.click(shown.rows.getByRole('button', { name: 'Actions for Tide shop' }));
  await user.click(shown.rows.getByRole('menuitem', { name: 'Edit' }));
  await user.selectOptions(shown.rows.getByLabelText('Group'), 'market');
  await user.type(shown.rendered.getByRole('searchbox'), 'woodland');
  await user.click(shown.rendered.getByRole('button', { name: 'Clear the search' }));

  expect(shown.rows.getByLabelText('Group')).toHaveValue('group-2');
  expect(shown.rendered.getByRole('searchbox')).toHaveFocus();
});

test('it cancels an entry edit without moving the list or keeping a discarded draft', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  const shown = await ctx.showEntries(ctx.buildEntry());

  const menu = shown.rows.getByRole('button', { name: 'Actions for Tide shop' });

  await user.click(menu);
  await user.click(shown.rows.getByRole('menuitem', { name: 'Edit' }));

  const dialog = shown.rows.getByRole('dialog', { name: 'Edit Tide shop' });

  await user.selectOptions(within(dialog).getByLabelText('Group'), 'market');
  await user.keyboard('{Escape}');

  expect(shown.rows.queryByRole('dialog')).toBeNull();
  expect(menu).toHaveFocus();

  await user.click(menu);
  await user.click(shown.rows.getByRole('menuitem', { name: 'Edit' }));

  expect(shown.rows.getByLabelText('Group')).toHaveValue('group-1');
  expect(ctx.listCalls('vault.edit')).toStrictEqual([]);
});

test('it keeps edit controls and forgetting out of the way until you edit an entry', async () => {
  const ctx = setupTest();

  const shown = await ctx.showEntries(ctx.buildEntry());

  expect(shown.rows.getByRole('button', { name: 'Actions for Tide shop' })).toHaveAttribute(
    'aria-haspopup',
    'menu',
  );

  expect(shown.rows.queryByRole('form')).toBeNull();
  expect(shown.rows.queryByRole('button', { name: 'Forget' })).toBeNull();
});

test('it says so when the vault holds no entry', async () => {
  const ctx = setupTest();
  const rendered = ctx.show();

  const line = await rendered.findByText('The vault holds no entry yet.');

  expect(line).toBeInTheDocument();
});

test('it shows the locks only once the entries above them have loaded, so no button moves', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('vault.read-entries');
  const rendered = ctx.show();

  await rendered.findByText('Loading the vault…');

  const early = rendered.queryByRole('heading', { name: 'Locked secrets' });

  gate.resolve();

  await rendered.findByRole('heading', { name: 'Locked secrets' });

  expect({ early, entries: rendered.queryByText('The vault holds no entry yet.') }).toStrictEqual({
    early: null,
    entries: expect.any(HTMLElement),
  });
});

test('it still shows the locks when the entries did not load', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('vault.read-entries', { kind: 'invalid', issues: [] });

  const rendered = ctx.show();

  await rendered.findByText(/^The vault did not load\./u);

  expect(rendered.getByRole('heading', { name: 'Locked secrets' })).toBeInTheDocument();
});

test('it loads the entries on a press when they did not load', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('vault.read-entries', { kind: 'invalid', issues: [] });

  const rendered = ctx.show();

  const alert = await rendered.findByRole('alert');

  ctx.stub.updateValue('vault.read-entries', { ...ctx.vault, entries: [ctx.buildEntry()] });

  await userEvent.click(rendered.getByRole('button', { name: 'Try again' }));
  await rendered.findByRole('listitem', { name: 'Tide shop' });

  expect(alert).not.toBeInTheDocument();
});

test('it shows the warning of an entry in its row', async () => {
  const ctx = setupTest();

  const shown = await ctx.showEntries(
    ctx.buildEntry({ warning: 'The password is short enough to guess.' }),
  );

  expect(shown.rows.getByRole('note')).toHaveTextContent(
    'Warning: The password is short enough to guess.',
  );
});

test('it shows each entry with its group and its marks, and names a forgotten one by its short ID alone', async () => {
  const ctx = setupTest();

  const shown = await ctx.showEntries(
    ctx.buildEntry({ isLocked: true, isPending: true }),
    ctx.buildEntry({
      entryID: 'entry-2',
      shortID: 'acc_m4n8',
      kind: 'card',
      groupID: 'group-2',
      label: 'Garden card',
      username: null,
      sites: [],
      refs: ['card-1'],
    }),
    ctx.buildEntry({
      entryID: 'entry-3',
      shortID: 'acc_p7w2',
      label: null,
      username: null,
      sites: [],
      isForgotten: true,
      refs: [],
    }),
  );

  const facts = shown.rows
    .getAllByRole('listitem')
    .map((row) => [row.getAttribute('aria-label'), row.textContent]);

  expect(facts).toStrictEqual([
    ['Garden card', 'Garden cardGroup market · CardReveal cardLock'],
    [
      'Tide shop',
      'Tide shopGroup default · Locked · Pending, no sign-in yet · https://tide.example · marlowReveal passwordUnlock',
    ],
    ['Forgotten entry acc_p7w2', 'Forgotten entry'],
  ]);
});

test('it shows a password until you hide it', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('secrets.reveal', { value: 'fern-and-moss' });

  const shown = await ctx.showEntries(ctx.buildEntry());

  await userEvent.click(shown.rows.getByRole('button', { name: 'Reveal password' }));

  const value = await shown.rows.findByLabelText('Password');

  expect(value).toHaveTextContent('fern-and-moss');

  await userEvent.click(shown.rows.getByRole('button', { name: 'Hide password' }));

  expect(shown.rendered.container).not.toHaveTextContent('fern-and-moss');
});

test.each([
  ['is no JSON', '4000001234567899'],
  ['misses a part', '{"number":"4000001234567899","expiry":"11/31"}'],
  ['has a part that is no text', '{"number":4000001234567899,"expiry":"11/31","code":"907"}'],
])('it shows nothing of a card whose value %s, and says so', async (_name, value) => {
  const ctx = setupTest();

  ctx.stub.updateValue('secrets.reveal', { value });

  const shown = await ctx.showEntries(ctx.buildEntry({ kind: 'card' }));

  await userEvent.click(shown.rows.getByRole('button', { name: 'Reveal card' }));

  const alert = await shown.rows.findByRole('alert');

  expect(alert).toHaveTextContent(
    'Nothing is shown. What this entry keeps can’t be read as a card.',
  );

  expect(shown.rendered.container).not.toHaveTextContent('4000001234567899');
});

test('it reveals a whole card as one line, and asks once', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('secrets.reveal', {
    value: '{"number":"4000001234567899","expiry":"11/31","code":"907"}',
  });

  const shown = await ctx.showEntries(ctx.buildEntry({ kind: 'card', refs: ['card-1'] }));

  await userEvent.click(shown.rows.getByRole('button', { name: 'Reveal card' }));

  const value = await shown.rows.findByLabelText('Card');

  expect({ text: value.textContent, asked: ctx.listCalls('secrets.reveal') }).toStrictEqual({
    text: '4000001234567899 · 11/31 · 907',
    asked: [{ ref: 'card-1' }],
  });
});

test('it shows nothing of an entry when you close the passkey sheet', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('secrets.reveal', {
    kind: 'needs-tap',
    level: 'every-time',
    hasPasskey: true,
  });

  const shown = await ctx.showEntries(ctx.buildEntry({ isLocked: true }));

  await userEvent.click(shown.rows.getByRole('button', { name: 'Reveal password' }));

  const alert = await shown.rows.findByRole('alert');

  expect(alert).toHaveTextContent(
    'Nothing is shown. You closed the passkey sheet, so nothing changed.',
  );
});

test('it moves an entry and replaces its password in one change, and hides the old password', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('secrets.reveal', { value: 'fern-and-moss' });
  ctx.stub.updateValue('vault.edit', {});

  const shown = await ctx.showEntries(ctx.buildEntry());

  await userEvent.click(shown.rows.getByRole('button', { name: 'Reveal password' }));
  await shown.rows.findByLabelText('Password');
  await userEvent.click(shown.rows.getByRole('button', { name: 'Actions for Tide shop' }));
  await userEvent.click(shown.rows.getByRole('menuitem', { name: 'Edit' }));
  await userEvent.selectOptions(shown.rows.getByLabelText('Group'), 'market');

  const field = shown.rows.getByLabelText('New password');

  ctx.stub.updateValue('vault.read-entries', {
    ...ctx.vault,
    entries: [ctx.buildEntry({ groupID: 'group-2' })],
  });

  await userEvent.type(field, 'heron-and-reed');
  await userEvent.click(shown.rows.getByRole('button', { name: 'Save changes' }));
  await shown.rows.findByRole('button', { name: 'Reveal password' });
  await shown.rows.findByText(/Group market/u);

  expect(shown.rows.queryByLabelText('Password')).toBeNull();
  expect(field).toHaveValue('');

  expect(ctx.listCalls('vault.edit')).toStrictEqual([
    { entryID: 'entry-1', groupID: 'group-2', password: 'heron-and-reed' },
  ]);
});

test('it keeps the new password you typed when nixie refuses the change, and says why', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('vault.edit', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'pending', message: 'A sign-up still uses that entry.' },
    sentence: 'A sign-up still uses that entry.',
  });

  const shown = await ctx.showEntries(ctx.buildEntry());

  await userEvent.click(shown.rows.getByRole('button', { name: 'Actions for Tide shop' }));
  await userEvent.click(shown.rows.getByRole('menuitem', { name: 'Edit' }));

  const field = shown.rows.getByLabelText<HTMLInputElement>('New password');

  await userEvent.type(field, 'heron-and-reed');
  await userEvent.click(shown.rows.getByRole('button', { name: 'Save changes' }));

  const alert = await shown.rows.findByRole('alert');

  expect({ alert: alert.textContent, password: field.value }).toStrictEqual({
    alert: 'Nothing changed. A sign-up still uses that entry.',
    password: 'heron-and-reed',
  });
});

test('it sends no change when you changed nothing', async () => {
  const ctx = setupTest();

  const shown = await ctx.showEntries(ctx.buildEntry());

  await userEvent.click(shown.rows.getByRole('button', { name: 'Actions for Tide shop' }));
  await userEvent.click(shown.rows.getByRole('menuitem', { name: 'Edit' }));
  await userEvent.click(shown.rows.getByRole('button', { name: 'Save changes' }));

  expect(ctx.listCalls('vault.edit')).toStrictEqual([]);
});

test('it takes no new password for a card', async () => {
  const ctx = setupTest();

  const shown = await ctx.showEntries(ctx.buildEntry({ kind: 'card' }));

  await userEvent.click(shown.rows.getByRole('button', { name: 'Actions for Tide shop' }));
  await userEvent.click(shown.rows.getByRole('menuitem', { name: 'Edit' }));

  expect(shown.rows.queryByLabelText('New password')).toBeNull();
});

test('it unlocks a locked entry', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('vault.unlock', {});

  const shown = await ctx.showEntries(ctx.buildEntry({ isLocked: true }));

  ctx.stub.updateValue('vault.read-entries', { ...ctx.vault, entries: [ctx.buildEntry()] });

  await userEvent.click(shown.rows.getByRole('button', { name: 'Unlock' }));
  await shown.rows.findByRole('button', { name: 'Lock' });

  expect(shown.rows.queryByText(/Locked/u)).toBeNull();
  expect(ctx.listCalls('vault.unlock')).toStrictEqual([{ entryID: 'entry-1' }]);
});

test('it locks an entry with no tap once your locks are set up, and hides the password it showed', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('secrets.reveal', { value: 'fern-and-moss' });
  ctx.addPasskey();

  const lock = {
    salt: 'c2FsdC1vZi10aGUtdmF1bHQ',
    publicKey: 'cHVibGlj',
    publicKeyDigest: 'digest-1',
    copies: [{ passkeyID: 'passkey-1', copy: 'Y29weQ' }],
    recoveryCopy: 'cmVjb3Zlcnk',
    recoveryVersion: 1,
    locked: 0,
  };

  ctx.stub.updateValue('vault.read-lock', { lock, isSetUp: true, locked: lock.locked });
  ctx.stub.updateValue('vault.lock', {});

  const shown = await ctx.showEntries(ctx.buildEntry());

  await userEvent.click(shown.rows.getByRole('button', { name: 'Reveal password' }));
  await shown.rows.findByLabelText('Password');

  ctx.stub.updateValue('vault.read-entries', {
    ...ctx.vault,
    entries: [ctx.buildEntry({ isLocked: true })],
  });

  ctx.stub.updateValue('vault.read-lock', {
    lock: { ...lock, locked: 1 },
    isSetUp: true,
    locked: 1,
  });

  await userEvent.click(shown.rows.getByRole('button', { name: 'Lock' }));
  await shown.rows.findByRole('button', { name: 'Unlock' });
  await shown.rendered.findByText(/1 secret is locked\./u);

  expect({
    locks: ctx.listCalls('vault.lock'),
    taps: ctx.stub.askedTaps,
    password: shown.rows.queryByLabelText('Password'),
    code: shown.rows.queryByLabelText('Recovery code'),
  }).toStrictEqual({ locks: [{ entryID: 'entry-1' }], taps: [], password: null, code: null });
});

test('it asks for a passkey first when you lock an entry and have none', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('vault.lock', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'no-lock', message: 'No locks are set up yet.' },
  });

  const shown = await ctx.showEntries(ctx.buildEntry());

  await userEvent.click(shown.rows.getByRole('button', { name: 'Lock' }));

  const alert = await shown.rows.findByRole('alert');

  expect(alert).toHaveTextContent('This takes a passkey, so nothing changed. Add one first.');
});

test('it sets up your locks at the first lock, locks the entry, and shows the recovery code even once the vault fails to load', async () => {
  const ctx = setupTest();
  const scroll = spyOn(Element.prototype, 'scrollIntoView');

  onTestFinished(() => {
    scroll.mockRestore();
  });

  ctx.addPasskey();
  ctx.stub.updateValue('vault.set-up-lock', { publicKeyDigest: 'digest-1', recoveryVersion: 1 });

  ctx.stub.updateResult('vault.lock', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'no-lock', message: 'No locks are set up yet.' },
  });

  ctx.stub.updateAskedTap({
    kind: 'asked',
    options: {
      challenge: 'challenge-1',
      rpId: 'nixie.example',
      timeout: 300_000,
      allowCredentials: [{ id: 'fern', type: 'public-key' }],
      userVerification: 'required',
    },
    passkeys: [{ passkeyID: 'passkey-1', credentialID: 'fern' }],
    tapKey: { salt: 'c2FsdC1vZi10aGUtdmF1bHQ', copies: [] },
  });

  ctx.sheets.push({
    kind: 'answered',
    response: { id: 'fern' },
    credentialID: 'fern',
    derived: new Uint8Array(32).fill(7),
  });

  const gate = ctx.stub.hold('vault.set-up-lock');

  const shown = await ctx.showEntries(ctx.buildEntry());

  await userEvent.click(shown.rows.getByRole('button', { name: 'Lock' }));

  const sent = await waitFor(
    () => {
      const [input] = ctx.listCalls('vault.set-up-lock');

      expect(input).toBeDefined();

      return input;
    },
    { timeout: 4000 },
  );

  // A browser takes the focus off a button that is really disabled.
  expect(shown.rows.getByRole('button', { name: 'Lock' })).toHaveAttribute('aria-disabled', 'true');

  // nixie now has locks, and holds the copy that the page made for the code
  ctx.stub.updateValue('vault.lock', {});

  ctx.stub.updateValue('vault.read-entries', {
    ...ctx.vault,
    entries: [ctx.buildEntry({ isLocked: true })],
  });

  ctx.stub.updateValue('vault.read-lock', {
    isSetUp: true,
    locked: 1,
    lock: {
      salt: 'c2FsdC1vZi10aGUtdmF1bHQ',
      publicKey: 'cHVibGlj',
      publicKeyDigest: 'digest-1',
      copies: [{ passkeyID: 'passkey-1', copy: 'Y29weQ' }],
      recoveryCopy: String(pickField(sent, 'recoveryCopy')),
      recoveryVersion: 1,
      locked: 1,
    },
  });

  gate.resolve();

  const code = await shown.rows.findByLabelText('Recovery code');
  const unlock = await shown.rows.findByRole('button', { name: 'Unlock' });

  expect(unlock).toHaveFocus();

  expect(scroll.mock.contexts).toSatisfyAny(
    (target) => target instanceof Element && target.contains(code),
  );

  expect(code.textContent).toMatch(/^(?:[A-Z2-7]{4} ){12}[A-Z2-7]{4}$/u);

  await waitFor(() => {
    expect(ctx.listCalls('vault.lock')).toStrictEqual([
      { entryID: 'entry-1' },
      { entryID: 'entry-1' },
    ]);
  });

  ctx.stub.updateResult('vault.read-entries', {
    kind: 'unreachable',
    operation: 'vault.read-entries',
  });

  globalThis.dispatchEvent(new Event('visibilitychange'));

  await shown.rendered.findByText('The vault did not load.', { exact: false });

  expect(code).toBeInTheDocument();
});

test('it forgets an entry only once you confirm', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('vault.forget', {});

  const shown = await ctx.showEntries(ctx.buildEntry());

  await userEvent.click(shown.rows.getByRole('button', { name: 'Actions for Tide shop' }));
  await userEvent.click(shown.rows.getByRole('menuitem', { name: 'Forget' }));

  const confirm = await shown.rows.findByRole('button', { name: 'Forget for good' });

  expect(ctx.listCalls('vault.forget')).toStrictEqual([]);

  await waitFor(() => {
    expect(confirm).toBeEnabled();
  });

  ctx.stub.updateValue('vault.read-entries', {
    ...ctx.vault,
    entries: [
      ctx.buildEntry({ label: null, username: null, sites: [], isForgotten: true, refs: [] }),
    ],
  });

  await userEvent.click(confirm);

  const row = await shown.rows.findByRole('listitem', { name: 'Forgotten entry acc_k3m9' });

  expect(ctx.listCalls('vault.forget')).toStrictEqual([{ entryID: 'entry-1' }]);

  expect({
    row: row.textContent,
    label: shown.rendered.queryByText('Tide shop'),
  }).toStrictEqual({ row: 'Forgotten entry', label: null });
});

test.each([
  {
    kind: 'password' as const,
    question:
      "Forget this entry for good? nixie erases its password and its words, and signs its own browser out of the entry's sites. Other records and past conversations stay.",
  },
  {
    kind: 'card' as const,
    question:
      'Forget this entry for good? nixie erases its card and its words. Other records and past conversations stay.',
  },
])('it says what forgetting a $kind takes with it', async (row) => {
  const ctx = setupTest();

  const shown = await ctx.showEntries(ctx.buildEntry({ kind: row.kind }));

  await userEvent.click(shown.rows.getByRole('button', { name: 'Actions for Tide shop' }));
  await userEvent.click(shown.rows.getByRole('menuitem', { name: 'Forget' }));

  expect(shown.rows.getByRole('dialog', { name: 'Forget this entry?' })).toHaveTextContent(
    row.question,
  );
});

test.each([
  {
    form: 'Add an entry',
    label: 'Label',
    fields: [
      { name: /^Site/u, value: 'https://example.invalid' },
      { name: 'Password', value: 'placeholder' },
    ],
  },
  {
    form: 'Add a card',
    label: 'Card label',
    fields: [
      { name: 'Card number', value: 'number' },
      { name: /^Expiry/u, value: 'expiry' },
      { name: 'Security code', value: 'code' },
    ],
  },
])('it starts a new press after editing and restoring the label in $form', async (row) => {
  const ctx = setupTest();
  const timer = buildStubTimer();
  const user = userEvent.setup();

  ctx.stub.updateValueByInput('vault.add', () => {
    timer.advance(60_000);

    return { entryID: 'entry-1' };
  });

  const rendered = render(<VaultPage />, {
    nixie: { ...ctx.nixie, now: timer.now, startTimer: timer.startTimer },
    modules: [vaultModule],
  });

  const open = await rendered.findByRole('button', { name: 'Add an item' });

  await userEvent.click(open);

  if (row.form === 'Add a card') {
    await userEvent.click(rendered.getByRole('button', { name: 'Card' }));
  }

  const form = await rendered.findByRole('dialog', { name: 'Add an item' });

  const fields = within(form);
  const label = fields.getByLabelText(row.label);
  const submit = fields.getByRole('button', { name: /^Add (?:entry|card)$/u });

  await user.type(label, 'Sample');

  for (const field of row.fields) {
    await user.type(fields.getByLabelText(field.name), field.value);
  }

  await user.click(submit);
  await fields.findByRole('alert');
  await user.click(submit);
  await fields.findByRole('alert');
  await user.type(label, 'x{Backspace}');
  await user.click(submit);
  await fields.findByRole('alert');

  const ids = ctx.stub.calls
    .filter((call) => call.operation === 'vault.add')
    .map((call) => call.clientActionID);

  expect(ids).toStrictEqual([expect.any(String), ids[0], expect.any(String)]);
  expect(ids[2]).not.toBe(ids[0]);
});

test('it adds an account with the origin of its site, and empties the form', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('vault.add', { entryID: 'entry-1' });

  const rendered = ctx.show();

  const open = await rendered.findByRole('button', { name: 'Add an item' });

  await userEvent.click(open);

  const form = await rendered.findByRole('dialog', { name: 'Add an item' });

  const fields = within(form);

  await userEvent.type(fields.getByLabelText('Label'), 'Tide shop');
  await userEvent.type(fields.getByLabelText(/^Site/u), 'https://tide.example/sign-in?from=home');
  await userEvent.type(fields.getByLabelText('Username'), 'marlow');
  await userEvent.type(fields.getByLabelText('Password'), 'fern-and-moss');
  await userEvent.selectOptions(fields.getByLabelText('Group'), 'market');
  await userEvent.click(fields.getByLabelText('The assistant made this account'));
  await userEvent.click(fields.getByRole('button', { name: 'Add entry' }));
  await fields.findByText('The entry is added.');

  expect(ctx.listCalls('vault.add')).toStrictEqual([
    {
      kind: 'password',
      label: 'Tide shop',
      sites: ['https://tide.example'],
      username: 'marlow',
      password: 'fern-and-moss',
      isAssistantOwned: true,
      groupID: 'group-2',
    },
  ]);

  expect(fields.getByLabelText('Label')).toHaveValue('');
  expect(fields.getByLabelText(/^Site/u)).toHaveValue('');
  expect(fields.getByLabelText('Username')).toHaveValue('');
  expect(fields.getByLabelText('Password')).toHaveValue('');
  expect(fields.getByLabelText('Group')).toHaveValue('');
  expect(fields.getByLabelText('The assistant made this account')).not.toBeChecked();
});

test('it warns about a password that is too short to keep out of what nixie writes down', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('vault.add', { entryID: 'entry-1', warning: 'The password is short.' });

  const rendered = ctx.show();

  const open = await rendered.findByRole('button', { name: 'Add an item' });

  await userEvent.click(open);

  const form = await rendered.findByRole('dialog', { name: 'Add an item' });

  const fields = within(form);

  await userEvent.type(fields.getByLabelText('Label'), 'Tide shop');
  await userEvent.type(fields.getByLabelText(/^Site/u), 'https://tide.example');
  await userEvent.type(fields.getByLabelText('Password'), 'fern');
  await userEvent.click(fields.getByRole('button', { name: 'Add entry' }));

  const alert = await fields.findByRole('alert');

  expect(alert).toHaveTextContent('Warning: The password is short.');
});

test('it keeps what you typed when nixie refuses the entry, and says why', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('vault.add', {
    kind: 'invalid',
    issues: [{ path: ['sites', 0], message: 'write each site as https:// and its host' }],
  });

  const rendered = ctx.show();

  const open = await rendered.findByRole('button', { name: 'Add an item' });

  await userEvent.click(open);

  const form = await rendered.findByRole('dialog', { name: 'Add an item' });

  const fields = within(form);

  await userEvent.type(fields.getByLabelText('Label'), 'Tide shop');
  await userEvent.type(fields.getByLabelText(/^Site/u), 'tide');
  await userEvent.type(fields.getByLabelText('Password'), 'fern-and-moss');
  await userEvent.click(fields.getByRole('button', { name: 'Add entry' }));

  const alert = await fields.findByRole('alert');

  expect(alert).toHaveTextContent(
    'The entry was not added. nixie refused it: write each site as https:// and its host.',
  );

  expect(fields.getByLabelText('Label')).toHaveValue('Tide shop');
  expect(fields.getByLabelText(/^Site/u)).toHaveValue('tide');
  expect(fields.getByLabelText('Password')).toHaveValue('fern-and-moss');
});

test('it adds a card', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('vault.add', { entryID: 'entry-1' });

  const rendered = ctx.show();

  const open = await rendered.findByRole('button', { name: 'Add an item' });

  await userEvent.click(open);
  await userEvent.click(rendered.getByRole('button', { name: 'Card' }));

  const form = await rendered.findByRole('dialog', { name: 'Add an item' });

  const fields = within(form);

  await userEvent.type(fields.getByLabelText('Card label'), 'Garden card');
  await userEvent.type(fields.getByLabelText('Card number'), '4000000000000002');
  await userEvent.type(fields.getByLabelText(/^Expiry/u), '09/31');
  await userEvent.type(fields.getByLabelText('Security code'), '123');
  await userEvent.click(fields.getByRole('button', { name: 'Add card' }));
  await fields.findByText('The card is added.');

  expect(ctx.listCalls('vault.add')).toStrictEqual([
    {
      kind: 'card',
      label: 'Garden card',
      number: '4000000000000002',
      expiry: '09/31',
      code: '123',
    },
  ]);
});

test.each([
  {
    label: 'Card number',
    result: {
      kind: 'invalid' as const,
      issues: [{ path: ['number'], message: 'Check the card number.' }],
    },
    words: 'Check the card number.',
  },
  {
    label: 'Security code',
    result: {
      kind: 'invalid' as const,
      issues: [{ path: ['code'], message: 'Write the digits of the code.' }],
    },
    words: 'Write the digits of the code.',
  },
  {
    label: /^Expiry/u,
    result: {
      kind: 'invalid' as const,
      issues: [{ path: ['expiry'], message: 'This card has expired.' }],
    },
    words: 'This card has expired.',
  },
])('it says at the field why nixie refused a card: $words', async (row) => {
  const ctx = setupTest();

  ctx.stub.updateResult('vault.add', row.result);

  const rendered = ctx.show();

  const open = await rendered.findByRole('button', { name: 'Add an item' });

  await userEvent.click(open);
  await userEvent.click(rendered.getByRole('button', { name: 'Card' }));

  const fields = within(rendered.getByRole('dialog', { name: 'Add an item' }));

  await userEvent.type(fields.getByLabelText('Card label'), 'Garden card');
  await userEvent.type(fields.getByLabelText('Card number'), '4000000000000002');
  await userEvent.type(fields.getByLabelText(/^Expiry/u), '09/21');
  await userEvent.type(fields.getByLabelText('Security code'), '123');
  await userEvent.click(fields.getByRole('button', { name: 'Add card' }));

  const field = fields.getByLabelText(row.label);

  await waitFor(() => {
    expect(field).toBeInvalid();
  });

  expect(field).toHaveAccessibleDescription(row.words);
  expect(fields.getAllByText(row.words, { exact: false })).toHaveLength(1);

  await userEvent.type(field, '1');

  expect(field).toBeValid();
});

test('it keeps the place of an entry when nixie lists it last after a lock', async () => {
  const ctx = setupTest();
  const alder = ctx.buildEntry({ label: 'Alder' });
  const birch = ctx.buildEntry({ entryID: 'entry-2', label: 'Birch' });
  const cedar = ctx.buildEntry({ entryID: 'entry-3', label: 'Cedar' });

  ctx.stub.updateValue('vault.lock', {});

  const shown = await ctx.showEntries(alder, birch, cedar);

  ctx.stub.updateValue('vault.read-entries', {
    ...ctx.vault,
    entries: [birch, cedar, { ...alder, isLocked: true }],
  });

  const row = within(shown.rows.getByRole('listitem', { name: 'Alder' }));

  await userEvent.click(row.getByRole('button', { name: 'Lock' }));
  await row.findByRole('button', { name: 'Unlock' });

  expect(
    shown.rows.getAllByRole('listitem').map((item) => item.getAttribute('aria-label')),
  ).toStrictEqual(['Alder', 'Birch', 'Cedar']);
});

test('it offers no card form while nixie takes no cards', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('vault.read-entries', { ...ctx.vault, takesCards: false });

  const rendered = ctx.show();

  const open = await rendered.findByRole('button', { name: 'Add an item' });

  await userEvent.click(open);
  await rendered.findByRole('group', { name: 'Account' });

  expect(rendered.queryByLabelText('Card number')).toBeNull();
  expect(rendered.queryByRole('button', { name: 'Card' })).toBeNull();
});

test('it lists a card with no buttons while nixie takes no cards, and leaves a password as it is', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('vault.read-entries', {
    ...ctx.vault,
    takesCards: false,
    entries: [
      ctx.buildEntry(),
      ctx.buildEntry({
        entryID: 'entry-2',
        shortID: 'acc_m4n8',
        kind: 'card',
        label: 'Garden card',
        sites: [],
      }),
    ],
  });

  const rendered = ctx.show();

  const card = await rendered.findByRole('listitem', { name: 'Garden card' });

  const password = rendered.getByRole('listitem', { name: 'Tide shop' });

  await userEvent.click(within(password).getByRole('button', { name: 'Actions for Tide shop' }));

  expect({
    card: card.textContent,
    cardButtons: within(card).queryAllByRole('button').length,
    passwordForget: within(password).queryByRole('menuitem', { name: 'Forget' }) !== null,
  }).toStrictEqual({
    card: 'Garden cardGroup default · Card · marlow',
    cardButtons: 0,
    passwordForget: true,
  });
});

test('it counts the entries of each group, and removes no default group', async () => {
  const ctx = setupTest();

  const shown = await ctx.showEntries(
    ctx.buildEntry(),
    ctx.buildEntry({ entryID: 'entry-2', shortID: 'acc_m4n8', isForgotten: true, label: null }),
    ctx.buildEntry({ entryID: 'entry-3', shortID: 'acc_p7w2', groupID: 'group-2' }),
  );

  const groups = within(shown.rendered.getByRole('list', { name: 'Groups' }))
    .getAllByRole('listitem')
    .map((row) => row.textContent);

  expect(groups).toStrictEqual(['defaultDefault · 2 entries', 'market1 entry']);
});

test.each([true, false])(
  'it disables removal of a group with an entry, forgotten or present (%s)',
  async (isForgotten) => {
    const ctx = setupTest();

    const shown = await ctx.showEntries(ctx.buildEntry({ groupID: 'group-2', isForgotten }));

    const group = within(shown.rendered.getByRole('listitem', { name: 'market' }));

    await userEvent.click(group.getByRole('button', { name: 'Actions for market' }));

    expect(group.getByRole('menuitem', { name: 'Remove' })).toBeDisabled();
    expect(group.getByRole('menuitem', { name: 'Make default' })).toBeEnabled();
    expect(shown.rendered.getByText(/Forgotten entries still count/u)).toBeVisible();
  },
);

test('it shows how to name a group and which group receives new entries', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('vault.read-entries', {
    ...ctx.vault,
    groups: [{ groupID: 'group-2', name: 'market', isDefault: true }],
  });

  const rendered = ctx.show();

  const addGroup = await rendered.findByRole('button', { name: 'Add a group' });

  await userEvent.click(addGroup);

  const field = await rendered.findByLabelText('Name of the new group');

  expect(field).toHaveAccessibleDescription('Use 1 to 32 lowercase letters, digits or hyphens.');

  await userEvent.click(rendered.getByRole('button', { name: 'Cancel' }));
  await userEvent.click(rendered.getByRole('button', { name: 'Add an item' }));

  expect(rendered.getByRole('option', { name: 'Default (market)' })).toBeVisible();
});

test('it adds a group, makes one the default and removes one', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('vault.add-group', { groupID: 'group-3' });
  ctx.stub.updateValue('vault.set-default-group', {});
  ctx.stub.updateValue('vault.remove-group', {});

  const rendered = ctx.show();

  const addGroup = await rendered.findByRole('button', { name: 'Add a group' });

  await userEvent.click(addGroup);

  const name = await rendered.findByLabelText('Name of the new group');

  const groups = within(rendered.getByRole('list', { name: 'Groups' }));
  const attic = { groupID: 'group-3', name: 'attic', isDefault: false };

  ctx.stub.updateValue('vault.read-entries', {
    ...ctx.vault,
    groups: [...ctx.vault.groups, attic],
  });

  await userEvent.type(name, 'attic');
  await userEvent.click(rendered.getByRole('button', { name: 'Add group' }));

  const added = await groups.findByRole('listitem', { name: 'attic' });

  expect(name).not.toBeInTheDocument();

  const updated = ctx.vault.groups.map((group) => ({
    ...group,
    isDefault: group.name === 'market',
  }));

  ctx.stub.updateValue('vault.read-entries', { ...ctx.vault, groups: [...updated, attic] });

  const market = within(groups.getByRole('listitem', { name: 'market' }));

  await userEvent.click(market.getByRole('button', { name: 'Actions for market' }));
  await userEvent.click(market.getByRole('menuitem', { name: 'Make default' }));
  await market.findByText('Default · 0 entries');

  expect(market.queryByRole('button', { name: 'Actions for market' })).toBeNull();

  await waitFor(() => {
    expect(rendered.getByRole('heading', { name: 'Groups' })).toHaveFocus();
  });

  ctx.stub.updateValue('vault.read-entries', { ...ctx.vault, groups: updated });

  await userEvent.click(within(added).getByRole('button', { name: 'Actions for attic' }));
  await userEvent.click(within(added).getByRole('menuitem', { name: 'Remove' }));
  await userEvent.click(rendered.getByRole('button', { name: 'Remove group' }));

  await waitFor(() => {
    expect(groups.queryByRole('listitem', { name: 'attic' })).toBeNull();
  });

  expect({
    added: ctx.listCalls('vault.add-group'),
    made: ctx.listCalls('vault.set-default-group'),
    removed: ctx.listCalls('vault.remove-group'),
  }).toStrictEqual({
    added: [{ name: 'attic' }],
    made: [{ groupID: 'group-2' }],
    removed: [{ groupID: 'group-3' }],
  });
});

test('it keeps a group and returns to its menu when you cancel removal', async () => {
  const ctx = setupTest();
  const page = ctx.show();

  const menu = await page.findByRole('button', { name: 'Actions for market' });

  await userEvent.click(menu);
  await userEvent.click(page.getByRole('menuitem', { name: 'Remove' }));

  const dialog = page.getByRole('dialog', { name: 'Remove this group?' });

  expect(within(dialog).getByRole('button', { name: 'Keep' })).toHaveFocus();

  await userEvent.keyboard('{Escape}');

  expect(menu).toHaveFocus();
  expect(ctx.listCalls('vault.remove-group')).toStrictEqual([]);
});

test('it keeps a group and says why nixie refused to remove it', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('vault.remove-group', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'group-holds-entries', message: 'An entry still sits in that group.' },
    sentence: 'An entry still sits in that group.',
  });

  const shown = await ctx.showEntries(ctx.buildEntry());

  ctx.stub.updateValue('vault.read-entries', {
    ...ctx.vault,
    entries: [ctx.buildEntry({ groupID: 'group-2' })],
  });

  await userEvent.click(shown.rendered.getByRole('button', { name: 'Actions for market' }));
  await userEvent.click(shown.rendered.getByRole('menuitem', { name: 'Remove' }));
  await userEvent.click(shown.rendered.getByRole('button', { name: 'Remove group' }));

  const alert = await shown.rendered.findByRole('alert');

  expect(alert).toHaveTextContent('Nothing changed. An entry still sits in that group.');

  const market = shown.rendered.getByRole('listitem', { name: 'market' });

  await within(market).findByText('1 entry');

  expect(shown.rendered.getByRole('button', { name: 'Remove group' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
});

test('it keeps the entry you were typing when it can no longer read the vault', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();
  const rendered = ctx.show();

  const open = await rendered.findByRole('button', { name: 'Add an item' });

  await userEvent.click(open);

  const form = await rendered.findByRole('dialog', { name: 'Add an item' });

  await user.type(within(form).getByLabelText('Label'), 'Harbour library');

  ctx.stub.updateResult('vault.read-entries', {
    kind: 'unreachable',
    operation: 'vault.read-entries',
  });

  globalThis.dispatchEvent(new Event('visibilitychange'));

  await rendered.findByText('The vault did not load.', { exact: false });

  expect(rendered.queryByDisplayValue('Harbour library')).toBeInTheDocument();
});

test('it keeps the new password you typed on an entry when it can no longer read the vault', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  const shown = await ctx.showEntries(ctx.buildEntry());

  await userEvent.click(shown.rows.getByRole('button', { name: 'Actions for Tide shop' }));
  await userEvent.click(shown.rows.getByRole('menuitem', { name: 'Edit' }));
  await user.type(shown.rows.getByLabelText('New password'), 'pear-tree-gate');

  ctx.stub.updateResult('vault.read-entries', {
    kind: 'unreachable',
    operation: 'vault.read-entries',
  });

  globalThis.dispatchEvent(new Event('visibilitychange'));

  await shown.rendered.findByText('The vault did not load.', { exact: false });

  expect(shown.rendered.queryByDisplayValue('pear-tree-gate')).toBeInTheDocument();
});

test.each([false, true])(
  'it clears a reveal if another browser locks the same entry while waiting is %p',
  async (isWaiting) => {
    const ctx = setupTest();
    const user = userEvent.setup();

    ctx.stub.updateValue('secrets.reveal', { value: 'discarded example' });

    const shown = await ctx.showEntries(ctx.buildEntry());

    const gate = isWaiting ? ctx.stub.hold('secrets.reveal') : null;

    try {
      const reveal = shown.rows.getByRole('button', { name: 'Reveal password' });

      await user.click(reveal);

      if (isWaiting) {
        await waitFor(() => {
          expect(ctx.listCalls('secrets.reveal')).toHaveLength(1);
        });
      } else {
        await shown.rows.findByLabelText('Password');
      }

      ctx.stub.updateValue('vault.read-entries', {
        ...ctx.vault,
        entries: [ctx.buildEntry({ isLocked: true })],
      });

      globalThis.dispatchEvent(new Event('visibilitychange'));

      await shown.rows.findByRole('button', { name: 'Unlock' });
    } finally {
      gate?.resolve();
    }

    const button = await shown.rows.findByRole('button', { name: 'Reveal password' });

    await waitFor(() => {
      expect(button).toBeEnabled();
    });

    expect(shown.rendered.container).not.toHaveTextContent('discarded example');
  },
);
