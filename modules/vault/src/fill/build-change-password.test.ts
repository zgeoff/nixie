import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildPageField } from '../test-utils/build-page-field.ts';
import { startEntryHost } from '../test-utils/start-entry-host.ts';

async function setupTest() {
  const host = await startEntryHost();

  return {
    ...host,

    // How many secrets the store holds, whoever they belong to.
    countSecrets: async () => {
      const list = await host.testHost.host.readPorts((wired) =>
        host.vault.entries.list({ wired }),
      );

      return list.kept.length;
    },
  };
}

test('it types the old password and a new one, and keeps the new one when the page moved', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [
      buildPageField({ control: 'E2', role: 'password' }),
      buildPageField({ control: 'E3', role: 'new-password' }),
    ],
  });

  const result = await ctx.you.act('vault.change-password', {
    viewID: 'vue_1',
    entryID,
    submit: 'E9',
  });

  const revealed = await ctx.reveal(entryID);

  const made = ctx.browser.typed[1]?.value ?? '';

  expect({
    result,
    typed: ctx.browser.typed,
    isNew: !made.includes('low-tide-at-dawn'),
    revealed,
    count: await ctx.countSecrets(),
  }).toMatchObject({
    result: {
      kind: 'done',
      value: { status: 'changed', filled: ['password', 'new-password'] },
    },
    typed: [
      { control: 'E2', value: 'low-tide-at-dawn' },
      { control: 'E3', value: made },
    ],
    isNew: true,
    revealed: { kind: 'done', value: { value: made } },
    count: 1,
  });
});

test.each([
  { ending: 'stayed and shows the form', landing: { hasMoved: false }, status: 'stayed' },
  {
    ending: 'stayed with no form left',
    landing: { hasMoved: false, hasPasswordField: false },
    status: 'stayed',
  },
  {
    ending: 'loaded again with the form',
    landing: { hasMoved: true, hasPasswordField: true },
    status: 'next-step',
  },
])('it keeps both passwords and says that it can’t tell when the page $ending', async (row) => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [
      buildPageField({ control: 'E2', role: 'password' }),
      buildPageField({ control: 'E3', role: 'new-password' }),
    ],
    landing: row.landing,
  });

  const result = await ctx.you.act('vault.change-password', {
    viewID: 'vue_1',
    entryID,
    submit: 'E9',
  });

  const revealed = await ctx.reveal(entryID);

  expect({ result, revealed, count: await ctx.countSecrets() }).toMatchObject({
    result: {
      kind: 'done',
      value: { status: row.status, message: expect.stringContaining('can’t tell') },
    },
    revealed: { kind: 'done', value: { value: 'low-tide-at-dawn' } },
    count: 2,
  });
});

test('it finds with sign-ins that the site took the new password, and keeps that one alone', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E3', role: 'new-password' })],
    landing: { hasMoved: false },
  });

  await ctx.you.act('vault.change-password', { viewID: 'vue_1', entryID, submit: 'E9' });

  ctx.pages.show({
    viewID: 'vue_2',
    fields: [buildPageField({ control: 'E2', role: 'password' })],
    landing: { hasMoved: true, hasPasswordField: true },
  });

  const refused = await ctx.you.act('vault.sign-in', { viewID: 'vue_2', entryID, submit: 'E9' });

  ctx.pages.show({
    viewID: 'vue_3',
    fields: [buildPageField({ control: 'E2', role: 'password' })],
  });

  const taken = await ctx.you.act('vault.sign-in', { viewID: 'vue_3', entryID, submit: 'E9' });
  const revealed = await ctx.reveal(entryID);

  const made = ctx.browser.typed[0]?.value ?? '';

  expect({
    refused,
    taken,
    typed: ctx.browser.typed.slice(1).map((typed) => typed.value),
    revealed,
    count: await ctx.countSecrets(),
  }).toMatchObject({
    refused: { value: { message: expect.stringContaining('keeps 2 passwords') } },
    taken: { value: { status: 'signed-in' } },
    typed: ['low-tide-at-dawn', made],
    revealed: { kind: 'done', value: { value: made } },
    count: 1,
  });
});

test('it finds with a sign-in that the site kept the old password, and keeps that one alone', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E3', role: 'new-password' })],
    landing: { hasMoved: false },
  });

  await ctx.you.act('vault.change-password', { viewID: 'vue_1', entryID, submit: 'E9' });

  ctx.pages.show({
    viewID: 'vue_2',
    fields: [buildPageField({ control: 'E2', role: 'password' })],
  });

  await ctx.you.act('vault.sign-in', { viewID: 'vue_2', entryID, submit: 'E9' });

  const revealed = await ctx.reveal(entryID);

  expect({ revealed, count: await ctx.countSecrets() }).toMatchObject({
    revealed: { kind: 'done', value: { value: 'low-tide-at-dawn' } },
    count: 1,
  });
});

test('it keeps only the password that you type while it holds two', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E3', role: 'new-password' })],
    landing: { hasMoved: false },
  });

  await ctx.you.act('vault.change-password', { viewID: 'vue_1', entryID, submit: 'E9' });
  await ctx.you.act('vault.edit', { entryID, password: 'high-tide-at-noon' });

  const revealed = await ctx.reveal(entryID);

  expect({ revealed, count: await ctx.countSecrets() }).toMatchObject({
    revealed: { kind: 'done', value: { value: 'high-tide-at-noon' } },
    count: 1,
  });
});

test('it keeps the old password and no other when nothing was typed', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E3', role: 'new-password' })],
    missing: ['E3'],
  });

  await ctx.you.act('vault.change-password', { viewID: 'vue_1', entryID, submit: 'E9' });

  const revealed = await ctx.reveal(entryID);

  expect({ revealed, count: await ctx.countSecrets() }).toMatchObject({
    revealed: { kind: 'done', value: { value: 'low-tide-at-dawn' } },
    count: 1,
  });
});

test.each([
  { hasMoved: true, status: 'changed' },
  { hasMoved: false, status: 'stayed' },
])('it still answers $status once the password that the entry left is erased', async (row) => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [
      buildPageField({ control: 'E2', role: 'password' }),
      buildPageField({ control: 'E3', role: 'new-password' }),
    ],
    landing: { hasMoved: row.hasMoved },
  });

  const changed = await ctx.you.act('vault.change-password', {
    viewID: 'vue_1',
    entryID,
    submit: 'E9',
  });

  invariant(changed.kind === 'done', `the change ended ${changed.kind}`);

  await ctx.testHost.runWorker('secrets.remove-secrets');

  const kept = await ctx.you.act('kernel.result', { actionID: changed.actionID });

  expect(kept).toMatchObject({
    kind: 'done',
    value: { result: { kind: 'done', value: { status: row.status } } },
  });
});

test.each([
  { ending: 'a fill that stopped', shown: { missing: ['E3'] }, kind: 'refused' },
  { ending: 'a page nobody saw', shown: { landing: null }, kind: 'sent' },
])('it still tells of $ending once the unused password is erased', async (row) => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [
      buildPageField({ control: 'E2', role: 'password' }),
      buildPageField({ control: 'E3', role: 'new-password' }),
    ],
    ...row.shown,
  });

  const changed = await ctx.you.act('vault.change-password', {
    viewID: 'vue_1',
    entryID,
    submit: 'E9',
  });

  invariant('actionID' in changed, `the change ended ${changed.kind}`);

  await ctx.testHost.runWorker('secrets.remove-secrets');

  const kept = await ctx.you.act('kernel.result', { actionID: changed.actionID });

  expect({ changed: changed.kind, kept }).toMatchObject({
    changed: row.kind,
    kept: { kind: 'done', value: { result: { kind: row.kind } } },
  });
});

test('it keeps both passwords out of the result, each row, event and line, and the kept page', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [
      buildPageField({ control: 'E2', role: 'password' }),
      buildPageField({ control: 'E3', role: 'new-password' }),
    ],
    text: 'Old {E2}, new {E3}',
    landing: { hasMoved: false },
  });

  const result = await ctx.you.act('vault.change-password', {
    viewID: 'vue_1',
    entryID,
    submit: 'E9',
  });

  const written = await ctx.readOutsideSecrets();

  const seen = [JSON.stringify(result), written, ...ctx.keptFiles].join('\n');

  expect({
    kept: ctx.keptFiles.length,
    leaked: ctx.browser.typed.filter((typed) => seen.includes(typed.value)),
  }).toStrictEqual({ kept: 1, leaked: [] });
});

test('it keeps both passwords when nixie can’t see where the press led', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E3', role: 'new-password' })],
    landing: null,
  });

  await ctx.you.act('vault.change-password', { viewID: 'vue_1', entryID, submit: 'E9' });

  const revealed = await ctx.reveal(entryID);

  expect({ revealed, count: await ctx.countSecrets() }).toMatchObject({
    revealed: { kind: 'done', value: { value: 'low-tide-at-dawn' } },
    count: 2,
  });
});

test('it types the new password alone on a page that a reset mail opens', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E2', role: 'password' })],
  });

  await ctx.you.act('vault.change-password', {
    viewID: 'vue_1',
    entryID,
    submit: 'E9',
    passwordRules: { maxLength: 12, symbols: false },
  });

  const revealed = await ctx.reveal(entryID);

  expect({ typed: ctx.browser.typed, revealed }).toMatchObject({
    typed: [{ control: 'E2', value: expect.stringMatching(/^[A-Za-z0-9]{12}$/u) }],
    revealed: { kind: 'done', value: { value: ctx.browser.typed[0]?.value } },
  });
});

test('it keeps your edit and the new password when you changed the entry while the fill was out', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E3', role: 'new-password' })],
    landing: async () => {
      await ctx.you.act('vault.edit', { entryID, password: 'high-tide-at-noon' });
    },
  });

  const result = await ctx.you.act('vault.change-password', {
    viewID: 'vue_1',
    entryID,
    submit: 'E9',
  });

  const revealed = await ctx.reveal(entryID);

  expect({ result, revealed, count: await ctx.countSecrets() }).toMatchObject({
    result: {
      kind: 'refused',
      refusal: {
        kind: 'entry-changed',
        message: expect.stringContaining('keeps the new one beside what it holds now'),
      },
    },
    revealed: { kind: 'done', value: { value: 'high-tide-at-noon' } },
    count: 2,
  });
});

test('it keeps the old password out of the result and the kept page when you changed the entry while the fill was out', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [
      buildPageField({ control: 'E2', role: 'password' }),
      buildPageField({ control: 'E3', role: 'new-password' }),
    ],
    text: 'Your current password {E2} is wrong, and so is {E3}',
    landing: async () => {
      await ctx.you.act('vault.edit', { entryID, password: 'high-tide-at-noon' });

      return { hasMoved: false };
    },
  });

  const result = await ctx.you.act('vault.change-password', {
    viewID: 'vue_1',
    entryID,
    submit: 'E9',
  });

  const written = await ctx.readOutsideSecrets();

  const seen = [JSON.stringify(result), written, ...ctx.keptFiles].join('\n');

  expect({
    kept: ctx.keptFiles.length,
    typed: ctx.browser.typed.length,
    leaked: ctx.browser.typed.filter((typed) => seen.includes(typed.value)),
  }).toStrictEqual({ kept: 1, typed: 2, leaked: [] });
});

test('it refuses a second change of the same password while one is under way', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  const second: { result: unknown } = { result: null };

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E3', role: 'new-password' })],
    landing: async () => {
      second.result = await ctx.you.act('vault.change-password', {
        viewID: 'vue_1',
        entryID,
        submit: 'E9',
      });
    },
  });

  await ctx.you.act('vault.change-password', { viewID: 'vue_1', entryID, submit: 'E9' });

  expect(second.result).toMatchObject({ kind: 'refused', refusal: { kind: 'entry-changed' } });
});

test('it changes a locked password under the same lock, with the key that a tap brings', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();
  const client = await ctx.lockEntry(entryID);

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [
      buildPageField({ control: 'E2', role: 'password' }),
      buildPageField({ control: 'E3', role: 'new-password' }),
    ],
  });

  const changed = await ctx.actWithTap(client, 'fern', 'vault.change-password', {
    viewID: 'vue_1',
    entryID,
    submit: 'E9',
  });

  const entry = await ctx.readEntry(entryID);
  const revealed = await ctx.actWithTap(client, 'fern', 'secrets.reveal', { ref: entry?.refs[0] });

  expect({ changed, entry, revealed, count: await ctx.countSecrets() }).toMatchObject({
    changed: { result: { kind: 'done', value: { status: 'changed' } } },
    entry: { isLocked: true },
    revealed: { result: { kind: 'done', value: { value: ctx.browser.typed[1]?.value } } },
    count: 1,
  });
});

test('it says that a change touches an account of yours, and says nothing of one of the assistant', async () => {
  const ctx = await setupTest();
  const yoursID = await ctx.addPassword();
  const itsID = await ctx.addPassword({ isAssistantOwned: true });

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E3', role: 'new-password' })],
  });

  await ctx.you.act('vault.change-password', { viewID: 'vue_1', entryID: yoursID, submit: 'E9' });
  await ctx.you.act('vault.change-password', { viewID: 'vue_1', entryID: itsID, submit: 'E9' });

  const heard = ctx.ruled
    .filter((ruled) => ruled.operation === 'vault.change-password')
    .map((ruled) => ruled.effects.join(' '));

  expect([...new Set(heard)]).toStrictEqual([
    'vault.change-password vault.change-yours',
    'vault.change-password',
  ]);
});

test('it keeps the new password when you edit another entry while the fill is out', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();
  const otherID = await ctx.addPassword({ label: 'Moss forum' });

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E3', role: 'new-password' })],
    landing: async () => {
      await ctx.you.act('vault.edit', { entryID: otherID, password: 'high-tide-at-noon' });
    },
  });

  const result = await ctx.you.act('vault.change-password', {
    viewID: 'vue_1',
    entryID,
    submit: 'E9',
  });

  const revealed = await ctx.reveal(entryID);

  expect({ result, revealed }).toMatchObject({
    result: { kind: 'done', value: { status: 'changed' } },
    revealed: { kind: 'done', value: { value: ctx.browser.typed[0]?.value } },
  });
});
