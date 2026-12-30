import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildPageField } from '../test-utils/build-page-field.ts';
import { startEntryHost } from '../test-utils/start-entry-host.ts';

async function setupTest() {
  const host = await startEntryHost();

  return {
    ...host,

    // A sign-up that waits, because a sign-in holds the desktop until the test finishes both.
    queueSignUp: async () => {
      const otherID = await host.addPassword({ label: 'Moss forum' });

      const landed = Promise.withResolvers<void>();

      host.pages.show({
        viewID: 'vue_1',
        fields: [buildPageField({ control: 'E2', role: 'password' })],
        landing: () => landed.promise,
      });

      host.pages.show({
        viewID: 'vue_2',
        fields: [
          buildPageField({ control: 'E1', role: 'username' }),
          buildPageField({ control: 'E2', role: 'new-password' }),
        ],
      });

      const signedIn = host.you.act('vault.sign-in', {
        viewID: 'vue_1',
        entryID: otherID,
        submit: 'E9',
      });

      await waitFor(() => {
        invariant(host.browser.pressed.length > 0, 'the sign-in pressed');
      });

      const signedUp = host.you.act('vault.sign-up', {
        viewID: 'vue_2',
        submit: 'E9',
        label: 'Tide shop',
        username: 'moss',
      });

      const entryID = await waitFor(async () => {
        const read = await host.readEntries();

        const made = read.entries.find((entry) => entry.label === 'Tide shop');

        invariant(made !== undefined, 'the sign-up made its entry');

        return made.entryID;
      });

      return {
        entryID,
        finish: async () => {
          landed.resolve();

          await Promise.all([signedIn, signedUp]);
        },
      };
    },
  };
}

test('it types the username and one made password, and leaves a ready entry', async () => {
  const ctx = await setupTest();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [
      buildPageField({ control: 'E1', role: 'username' }),
      buildPageField({ control: 'E2', role: 'new-password' }),
      buildPageField({ control: 'E3', role: 'new-password' }),
    ],
  });

  const result = await ctx.you.act('vault.sign-up', {
    viewID: 'vue_1',
    submit: 'E9',
    label: 'Tide shop',
    username: 'moss@post.example',
  });

  const read = await ctx.readEntries();

  const made = ctx.browser.typed.find((typed) => typed.control === 'E2')?.value;

  expect({ result, typed: ctx.browser.typed, entries: read.entries }).toMatchObject({
    result: { kind: 'done', value: { status: 'signed-in', isPending: false } },
    typed: [
      { control: 'E1', value: 'moss@post.example' },
      { control: 'E2', value: expect.stringMatching(/^.{24}$/u) },
      { control: 'E3', value: made },
    ],
    entries: [
      {
        label: 'Tide shop',
        username: 'moss@post.example',
        sites: ['https://tide.example'],
        isAssistantOwned: true,
        isPending: false,
      },
    ],
  });
});

test('it keeps the account in the default group, or in the one it is given', async () => {
  const ctx = await setupTest();
  const added = await ctx.you.actByName('vault.add-group', { name: 'club' });

  const clubID = added.kind === 'done' ? added.changed : null;

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [
      buildPageField({ control: 'E1', role: 'username' }),
      buildPageField({ control: 'E2', role: 'new-password' }),
    ],
  });

  const input = { viewID: 'vue_1', submit: 'E9', label: 'Tide shop', username: 'moss' };

  await ctx.you.act('vault.sign-up', input);

  const before = await ctx.readEntries();

  const club = before.groups.find((group) => group.name === 'club');

  await ctx.you.actByName('vault.sign-up', { ...input, groupID: club?.groupID });

  const read = await ctx.readEntries();

  const first = read.groups.find((group) => group.isDefault);

  expect({ clubID, groups: read.entries.map((entry) => entry.groupID) }).toStrictEqual({
    clubID: 'club',
    groups: [first?.groupID ?? '', club?.groupID ?? ''],
  });
});

test('it refuses a group that no one named, with no card', async () => {
  const ctx = await setupTest();

  ctx.asks.add('vault.sign-up');

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [
      buildPageField({ control: 'E1', role: 'username' }),
      buildPageField({ control: 'E2', role: 'new-password' }),
    ],
  });

  const result = await ctx.you.actByName('vault.sign-up', {
    viewID: 'vue_1',
    submit: 'E9',
    label: 'Tide shop',
    username: 'moss',
    groupID: 'nowhere',
  });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'unknown-group' } });
});

test('it makes no account from a card once you changed the default group', async () => {
  const ctx = await setupTest();
  const added = await ctx.you.act('vault.add-group', { name: 'club' });

  invariant(added.kind === 'done', added.kind);

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [
      buildPageField({ control: 'E1', role: 'username' }),
      buildPageField({ control: 'E2', role: 'new-password' }),
    ],
  });

  ctx.asks.add('vault.sign-up');

  await ctx.you.act('vault.sign-up', {
    viewID: 'vue_1',
    submit: 'E9',
    label: 'Tide shop',
    username: 'moss',
  });

  const card = await ctx.readApproval();

  await ctx.you.act('vault.set-default-group', { groupID: added.value.groupID });
  await ctx.you.act('kernel.answer', card);

  const read = await ctx.readEntries();

  expect({ entries: read.entries, typed: ctx.browser.typed }).toStrictEqual({
    entries: [],
    typed: [],
  });
});

test('it keeps an entry that you gave another password before anything was typed', async () => {
  const ctx = await setupTest();
  const queued = await ctx.queueSignUp();

  await ctx.you.actByName('vault.edit', {
    entryID: queued.entryID,
    password: 'high-tide-at-noon',
  });

  await queued.finish();

  const kept = await ctx.reveal(queued.entryID);

  expect({ kept, typed: ctx.browser.typed.map((typed) => typed.control) }).toMatchObject({
    kept: { kind: 'done', value: { value: 'high-tide-at-noon' } },
    typed: ['E2'],
  });
});

test('it keeps an entry that you locked before anything was typed', async () => {
  const ctx = await setupTest();
  const queued = await ctx.queueSignUp();

  await ctx.lockEntry(queued.entryID);
  await queued.finish();

  const kept = await ctx.readEntry(queued.entryID);

  expect({ kept, typed: ctx.browser.typed.map((typed) => typed.control) }).toMatchObject({
    kept: { isForgotten: false, isLocked: true, isPending: true },
    typed: ['E2'],
  });
});

test('it leaves the entry ready when another entry holds a password that equals the status', async () => {
  const ctx = await setupTest();

  await ctx.addPassword({ label: 'Moss forum', password: 'signed-in' });

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [
      buildPageField({ control: 'E1', role: 'username' }),
      buildPageField({ control: 'E2', role: 'new-password' }),
    ],
  });

  const result = await ctx.you.act('vault.sign-up', {
    viewID: 'vue_1',
    submit: 'E9',
    label: 'Tide shop',
    username: 'moss',
  });

  const read = await ctx.readEntries();

  const made = read.entries.find((entry) => entry.label === 'Tide shop');

  expect({ result: result.kind, isPending: made?.isPending }).toStrictEqual({
    result: 'done',
    isPending: false,
  });
});

test('it makes a password within what the site takes', async () => {
  const ctx = await setupTest();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [
      buildPageField({ control: 'E1', role: 'username' }),
      buildPageField({ control: 'E2', role: 'new-password' }),
    ],
  });

  await ctx.you.act('vault.sign-up', {
    viewID: 'vue_1',
    submit: 'E9',
    label: 'Tide shop',
    username: 'moss',
    passwordRules: { maxLength: 10, symbols: false },
  });

  expect(ctx.browser.typed[1]?.value).toMatch(/^[A-Za-z0-9]{10}$/u);
});

test('it keeps the made password out of the result, each row, event and line, and the kept page', async () => {
  const ctx = await setupTest();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [
      buildPageField({ control: 'E1', role: 'username' }),
      buildPageField({ control: 'E2', role: 'new-password' }),
    ],
    text: 'You typed {E2}',
    landing: { hasMoved: false },
  });

  const result = await ctx.you.act('vault.sign-up', {
    viewID: 'vue_1',
    submit: 'E9',
    label: 'Tide shop',
    username: 'moss',
  });

  const written = await ctx.readOutsideSecrets();

  const seen = [JSON.stringify(result), written, ...ctx.keptFiles].join('\n');
  const made = ctx.browser.typed.slice(1).map((typed) => typed.value);

  expect({
    made,
    kept: ctx.keptFiles.length,
    leaked: made.filter((value) => seen.includes(value)),
  }).toStrictEqual({ made: [expect.any(String)], kept: 1, leaked: [] });
});

test('it makes the entry ready when the page stayed and its password field went', async () => {
  const ctx = await setupTest();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [
      buildPageField({ control: 'E1', role: 'username' }),
      buildPageField({ control: 'E2', role: 'new-password' }),
    ],
    landing: { hasMoved: false, hasPasswordField: false },
  });

  const result = await ctx.you.act('vault.sign-up', {
    viewID: 'vue_1',
    submit: 'E9',
    label: 'Tide shop',
    username: 'moss',
  });

  const read = await ctx.readEntries();

  expect({ result, entries: read.entries }).toMatchObject({
    result: { kind: 'done', value: { status: 'signed-in', isPending: false } },
    entries: [{ isPending: false }],
  });
});

test('it leaves a pending entry when the page stays, which the first sign-in makes ready', async () => {
  const ctx = await setupTest();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [
      buildPageField({ control: 'E1', role: 'username' }),
      buildPageField({ control: 'E2', role: 'new-password' }),
    ],
    landing: { hasMoved: false },
  });

  const signedUp = await ctx.you.act('vault.sign-up', {
    viewID: 'vue_1',
    submit: 'E9',
    label: 'Tide shop',
    username: 'moss',
  });

  const pending = await ctx.readEntries();

  ctx.pages.show({
    viewID: 'vue_2',
    fields: [buildPageField({ control: 'E2', role: 'password' })],
  });

  await ctx.you.actByName('vault.sign-in', {
    viewID: 'vue_2',
    entryID: pending.entries[0]?.entryID,
    submit: 'E9',
  });

  const ready = await ctx.readEntries();

  expect({
    signedUp,
    pending: pending.entries.map((entry) => entry.isPending),
    ready: ready.entries.map((entry) => entry.isPending),
  }).toMatchObject({
    signedUp: {
      kind: 'done',
      value: {
        status: 'stayed',
        isPending: true,
        message: expect.stringContaining('The password is in the vault, as a pending account.'),
      },
    },
    pending: [true],
    ready: [false],
  });
});

test('it removes the entry when nothing was typed, and leaves the cookies of the site', async () => {
  const ctx = await setupTest();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [
      buildPageField({ control: 'E1', role: 'username' }),
      buildPageField({ control: 'E2', role: 'new-password' }),
    ],
    missing: ['E2'],
  });

  const result = await ctx.you.act('vault.sign-up', {
    viewID: 'vue_1',
    submit: 'E9',
    label: 'Tide shop',
    username: 'moss',
  });

  invariant(result.kind === 'refused', `the sign-up ended ${result.kind}`);

  await ctx.testHost.runWorker('secrets.remove-secrets');

  const read = await ctx.readEntries();
  const kept = await ctx.you.act('kernel.result', { actionID: result.actionID });

  expect({ result, kept, entries: read.entries, cleared: ctx.pages.cleared }).toMatchObject({
    result: { kind: 'refused', refusal: { kind: 'page-changed' } },
    kept: { value: { result: { kind: 'refused', refusal: { kind: 'page-changed' } } } },
    entries: [{ isForgotten: true, label: null, refs: [] }],
    cleared: [],
  });
});

test('it keeps the entry pending when the fill stopped after something was typed', async () => {
  const ctx = await setupTest();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [
      buildPageField({ control: 'E1', role: 'username' }),
      buildPageField({ control: 'E2', role: 'new-password' }),
    ],
    beforeSubmit: () => {
      ctx.browser.changePage('vue_1', { missing: ['E9'] });
    },
  });

  const result = await ctx.you.act('vault.sign-up', {
    viewID: 'vue_1',
    submit: 'E9',
    label: 'Tide shop',
    username: 'moss',
  });

  const read = await ctx.readEntries();

  expect({ result, entries: read.entries }).toMatchObject({
    result: {
      kind: 'refused',
      refusal: {
        kind: 'page-changed',
        message: expect.stringContaining('The account stays pending in the vault'),
      },
    },
    entries: [{ isPending: true, isForgotten: false }],
  });
});

test('it keeps the entry pending when nixie can’t see where the press led', async () => {
  const ctx = await setupTest();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [
      buildPageField({ control: 'E1', role: 'username' }),
      buildPageField({ control: 'E2', role: 'new-password' }),
    ],
    landing: null,
  });

  await ctx.you.act('vault.sign-up', {
    viewID: 'vue_1',
    submit: 'E9',
    label: 'Tide shop',
    username: 'moss',
  });

  const read = await ctx.readEntries();

  expect(read.entries).toMatchObject([{ isPending: true, isForgotten: false }]);
});

test('it tells of a sign-up that stays pending for 7 days, once, and never forgets it', async () => {
  const ctx = await setupTest();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [
      buildPageField({ control: 'E1', role: 'username' }),
      buildPageField({ control: 'E2', role: 'new-password' }),
    ],
    landing: { hasMoved: false },
  });

  await ctx.you.act('vault.sign-up', {
    viewID: 'vue_1',
    submit: 'E9',
    label: 'Tide shop',
    username: 'moss',
  });

  ctx.clock.advance(7 * 24 * 60 * 60_000 - 1);

  await ctx.testHost.runWorker('timers.due-timers');

  const before = await ctx.testHost.host.readPorts(ctx.vault.waiting.read);

  ctx.clock.advance(1);

  await ctx.testHost.runWorker('timers.due-timers');

  const after = await ctx.testHost.host.readPorts(ctx.vault.waiting.read);
  const read = await ctx.readEntries();

  expect({ before, after, entries: read.entries }).toMatchObject({
    before: { items: [] },
    after: {
      items: [
        {
          subject: { type: 'vault.entry', id: read.entries[0]?.entryID ?? '' },
          sinceMs: 7 * 24 * 60 * 60_000,
          level: 'silent',
        },
      ],
    },
    entries: [{ isPending: true, isForgotten: false }],
  });
});

test.each([
  {
    title: 'a group that no one named',
    input: { groupID: 'grp-none' },
    refusal: 'unknown-group',
  },
  {
    title: 'a password of fewer than 8 characters',
    input: { passwordRules: { maxLength: 7 } },
    refusal: 'bad-rules',
  },
  {
    title: 'a password of more than 64 characters',
    input: { passwordRules: { maxLength: 65 } },
    refusal: 'bad-rules',
  },
])('it refuses $title, and makes no entry', async (row) => {
  const ctx = await setupTest();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [
      buildPageField({ control: 'E1', role: 'username' }),
      buildPageField({ control: 'E2', role: 'new-password' }),
    ],
  });

  const result = await ctx.you.actByName('vault.sign-up', {
    viewID: 'vue_1',
    submit: 'E9',
    label: 'Tide shop',
    username: 'moss',
    ...row.input,
  });

  const read = await ctx.readEntries();

  expect({ result, entries: read.entries }).toMatchObject({
    result: { kind: 'refused', refusal: { kind: row.refusal } },
    entries: [],
  });
});

test('it refuses a page with no field for a new password', async () => {
  const ctx = await setupTest();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E1', role: 'username' })],
  });

  const result = await ctx.you.act('vault.sign-up', {
    viewID: 'vue_1',
    submit: 'E9',
    label: 'Tide shop',
    username: 'moss',
  });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'no-field' } });
});
