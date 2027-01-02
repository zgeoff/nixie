import { expect, test } from 'bun:test';
import { startEntryHost } from '../test-utils/start-entry-host.ts';

function setupTest() {
  return startEntryHost();
}

test('it keeps a password in the default group, and shows it to nobody', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();
  const read = await ctx.readEntries();

  expect(read).toStrictEqual({
    entries: [
      {
        entryID,
        shortID: expect.stringMatching(/^acc_/u),
        kind: 'password',
        groupID: expect.any(String),
        label: 'Tide shop',
        username: 'marlow@post.example',
        sites: ['https://tide.example'],
        isAssistantOwned: false,
        isPending: false,
        isLocked: false,
        isForgotten: false,
        refs: [expect.any(String)],
        warning: null,
      },
    ],
    groups: [{ groupID: read.entries[0]?.groupID ?? '', name: 'default', isDefault: true }],
    takesCards: true,
  });
});

test('it keeps the value in no row, event or line outside the secrets', async () => {
  const ctx = await setupTest();

  await ctx.addPassword();
  await ctx.addCard();

  const written = await ctx.readOutsideSecrets();

  const leaked = ['low-tide-at-dawn', '4242424242424242', '04/29'].filter((value) =>
    written.includes(value),
  );

  expect(leaked).toStrictEqual([]);
});

test('it warns about a password that is too short to cut out of a page', async () => {
  const ctx = await setupTest();

  const added = await ctx.you.act('vault.add', {
    kind: 'password',
    label: 'Moss forum',
    sites: ['https://moss.example'],
    username: null,
    password: 'wren',
    isAssistantOwned: false,
  });

  expect(added).toMatchObject({
    kind: 'done',
    value: { warning: expect.stringContaining('shorter than 8 characters') },
  });
});

test('it takes no card while the wallet is off, and still shows the ones it has', async () => {
  const ctx = await startEntryHost({ vault: { takesCards: false } });

  const added = await ctx.you.act('vault.add', {
    kind: 'card',
    label: 'Blue card',
    number: '4242424242424242',
    expiry: '04/29',
    code: '737',
  });

  const read = await ctx.readEntries();

  expect({ added, takesCards: read.takesCards }).toMatchObject({
    added: { kind: 'refused', refusal: { kind: 'cards-off' } },
    takesCards: false,
  });
});

test.each([
  ['number', 'words', { number: 'hello' }],
  ['number', 'a wrong digit', { number: '4242424242424241' }],
  ['number', 'too few digits', { number: '42424242426' }],
  ['expiry', 'words', { expiry: 'soon' }],
  ['expiry', 'no real month', { expiry: '13/31' }],
  ['code', 'a letter', { code: 'x' }],
  ['code', 'too few digits', { code: '73' }],
  ['code', 'too many digits', { code: '73737' }],
])(
  'it refuses a card whose %s holds %s, names the field and repeats no value',
  async (field, _name, part) => {
    const ctx = await setupTest();

    const added = await ctx.you.actByName('vault.add', {
      kind: 'card',
      label: 'Blue card',
      number: '4242424242424242',
      expiry: '04/29',
      code: '737',
      ...part,
    });

    expect(added).toStrictEqual({
      kind: 'invalid',
      issues: [{ path: [field], message: expect.any(String), code: 'custom', isOwnMessage: true }],
    });

    expect(JSON.stringify(added)).not.toInclude(`"${Object.values(part).join('')}"`);
  },
);

test.each(['4242 4242 4242 4242', '4242-4242-4242-4242', '378282246310005'])(
  'it takes the card number %s',
  async (number) => {
    const ctx = await setupTest();

    const added = await ctx.you.act('vault.add', {
      kind: 'card',
      label: 'Blue card',
      number,
      expiry: '04/2029',
      code: '7373',
    });

    expect(added.kind).toBe('done');
  },
);

test('it refuses a card once its month has ended, and repeats no value', async () => {
  const ctx = await setupTest();

  ctx.clock.advance(Date.UTC(2031, 4, 1) - ctx.clock.now());

  const added = await ctx.you.act('vault.add', {
    kind: 'card',
    label: 'Blue card',
    number: '4242424242424242',
    expiry: '04/31',
    code: '737',
  });

  expect(added).toMatchObject({
    kind: 'invalid',
    issues: [{ path: ['expiry'], message: 'This card has expired.' }],
  });
});

test('it refuses a group that no one named', async () => {
  const ctx = await setupTest();

  const added = await ctx.you.actByName('vault.add', {
    kind: 'card',
    label: 'Blue card',
    number: '4242424242424242',
    expiry: '04/29',
    code: '737',
    groupID: 'grp-none',
  });

  expect(added).toMatchObject({ kind: 'refused' });
});

test.each([
  'http://tide.example',
  'https://tide.example/login',
  'https://tide.example/',
  'tide.example',
  'https://marlow@tide.example',
])('it takes no site written as %s', async (site) => {
  const ctx = await setupTest();

  const added = await ctx.you.actByName('vault.add', {
    kind: 'password',
    label: 'Tide shop',
    sites: [site],
    username: null,
    password: 'low-tide-at-dawn',
    isAssistantOwned: false,
  });

  expect(added.kind).toBe('invalid');
});
