import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildPageField } from '../test-utils/build-page-field.ts';
import { startEntryHost } from '../test-utils/start-entry-host.ts';

function setupTest() {
  return startEntryHost();
}

test('it says what each field would take for a sign-in, and types nothing', async () => {
  const ctx = await setupTest();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [
      buildPageField({ control: 'E1', role: 'username' }),
      buildPageField({ control: 'E2', role: null, skipped: 'it is hidden' }),
      buildPageField({ control: 'E3', role: 'card-number', depth: 1 }),
    ],
  });

  const seen = await ctx.you.act('vault.inspect', { viewID: 'vue_1', kind: 'password' });

  invariant(seen.kind === 'done', seen.kind);

  expect({ seen: seen.value, kept: ctx.keptFiles, typed: ctx.browser.typed }).toStrictEqual({
    seen: {
      origin: 'https://tide.example',
      fields: [
        {
          control: 'E1',
          role: 'username',
          origin: 'https://tide.example',
          depth: 0,
          skipped: null,
        },
        {
          control: 'E2',
          role: null,
          origin: 'https://tide.example',
          depth: 0,
          skipped: 'it is hidden',
        },
        {
          control: 'E3',
          role: null,
          origin: 'https://tide.example',
          depth: 1,
          skipped: 'it takes a card-number',
        },
      ],
    },
    kept: [],
    typed: [],
  });
});

test('it says what each field would take for a card', async () => {
  const ctx = await setupTest();

  ctx.pages.show({
    viewID: 'vue_1',
    fields: [
      buildPageField({ control: 'E1', role: 'username' }),
      buildPageField({ control: 'E3', role: 'card-number' }),
    ],
  });

  const seen = await ctx.you.act('vault.inspect', { viewID: 'vue_1', kind: 'card' });

  expect(seen).toMatchObject({
    kind: 'done',
    value: {
      fields: [
        { control: 'E1', role: null, skipped: 'it takes a username' },
        { control: 'E3', role: 'card-number', skipped: null },
      ],
    },
  });
});

test('it keeps a copy of the page when it is asked to', async () => {
  const ctx = await setupTest();

  ctx.pages.show({ viewID: 'vue_1', fields: [], text: 'Sign in at the shop' });

  const seen = await ctx.you.act('vault.inspect', {
    viewID: 'vue_1',
    kind: 'password',
    savePage: true,
  });

  const count = await ctx.countKeptPages();

  expect({ seen, count, kept: ctx.keptFiles }).toMatchObject({
    seen: { kind: 'done', value: { savedPageID: expect.any(String) } },
    count: 1,
    kept: ['<p>Sign in at the shop</p>'],
  });
});

test('it refuses a view that nixie no longer has', async () => {
  const ctx = await setupTest();
  const seen = await ctx.you.act('vault.inspect', { viewID: 'vue_1', kind: 'password' });

  expect(seen).toMatchObject({ kind: 'refused', refusal: { kind: 'page-changed' } });
});
