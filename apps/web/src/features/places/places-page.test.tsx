import { expect, test } from 'bun:test';
import { act, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { CatchUpContext } from '../../system/live/catch-up-context.ts';
import type { PromptEnd } from '../../system/passkeys/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { render } from '../../system/test-utils/render.tsx';
import { PlacesPage } from './places-page.tsx';
import { buildMockListedPlace } from './test-utils/build-mock-listed-place.ts';

function setupTest() {
  const timer = buildStubTimer();

  const stub = buildStubNixie({
    'places.list': { places: [], total: 0, nextAfter: null },
    'places.mark': { marked: [{ placeID: 'place-9', place: 'seeds.example', isNew: true }] },
    'places.block': { placeID: 'place-9', isNew: true },
    'places.rename': null,
    'places.remove': null,
    'places.lift-block': null,
  });

  // What the passkey sheet does once it opens. You close it, until a test says otherwise.
  const sheet: { open: () => PromptEnd } = { open: () => ({ kind: 'cancelled' }) };

  return {
    ...stub,
    sheet,
    timer,
    nixie: {
      ...stub.nixie,
      startTimer: timer.startTimer,
      passkeys: {
        ...stub.nixie.passkeys,
        prompts: { ...stub.nixie.passkeys.prompts, tap: () => Promise.resolve(sheet.open()) },
      },
    },
    user: userEvent.setup(),
    readChanges: () =>
      stub.calls
        .filter((call) => call.clientActionID !== undefined)
        .map((call) => [call.operation, call.input]),
  };
}

test('it lists your own places first, then the known ones, then the blocked ones, each with its facts', async () => {
  const ctx = setupTest();

  ctx.updateValue('places.list', {
    places: [
      {
        placeID: null,
        place: 'robin@home.example',
        kind: 'address',
        level: 'yours',
        name: null,
        addedAtMs: null,
      },
      buildMockListedPlace({ placeID: 'place-1', place: 'ads.example', level: 'blocked' }),
      buildMockListedPlace({
        placeID: 'place-2',
        place: 'sam@shop.example',
        kind: 'address',
        name: 'Sam',
        addedBy: 'card',
      }),
    ],
    total: 3,
    nextAfter: null,
  });

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  await rendered.findByRole('listitem', { name: 'ads.example' });

  expect(rendered.getByText(/Unblocking a place asks for your passkey/u)).toBeInTheDocument();

  const rows = rendered.getAllByRole('listitem').map((row) => ({
    name: row.getAttribute('aria-label'),
    text: row.textContent,
    controls: within(row)
      .queryAllByRole('button')
      .map((button) => button.textContent),
  }));

  expect(rows).toStrictEqual([
    {
      name: 'robin@home.example',
      text: 'robin@home.exampleEmail address · Your own',
      controls: [],
    },
    {
      name: 'sam@shop.example',
      text: expect.toStartWith('Sam · sam@shop.exampleEmail address · Known · Added from a card'),
      controls: ['Block', 'Change name', 'Remove'],
    },
    {
      name: 'ads.example',
      text: expect.toStartWith('ads.exampleSite · Blocked · Added by you'),
      controls: ['Mark known', 'Add a name', 'Remove'],
    },
  ]);
});

test('it focuses the destination and explains how to write each kind of place', async () => {
  const ctx = setupTest();
  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const add = await rendered.findByRole('button', { name: 'Add a place' });

  await ctx.user.click(add);

  const place = rendered.getByRole('textbox', { name: 'Site, email address or phone number' });

  expect(place).toHaveAttribute('placeholder', 'example.org or sam@example.org');

  expect(place).toHaveAccessibleDescription(
    'Use *.example.org for the site and all its subdomains. Use @example.org for every address at that domain or @*.example.org to include subdomains. For a phone number, include the country code.',
  );

  expect(place).toHaveFocus();
});

test('it says so when the list holds no places', async () => {
  const ctx = setupTest();
  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  await expect(rendered.findByText('No places yet.')).resolves.toBeInTheDocument();
});

test('it says that the places did not load, and loads them on a press', async () => {
  const ctx = setupTest();

  ctx.updateResult('places.list', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the disk is full',
  });

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const again = await rendered.findByRole('button', { name: 'Load them again' });

  ctx.updateValue('places.list', {
    places: [buildMockListedPlace()],
    total: 1,
    nextAfter: null,
  });

  await ctx.user.click(again);

  await expect(
    rendered.findByRole('listitem', { name: 'seeds.example' }),
  ).resolves.toBeInTheDocument();

  expect(rendered.queryByRole('alert')).toBeNull();
});

test('it adds a known place with a name, clears the form and shows the place', async () => {
  const ctx = setupTest();
  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  await rendered.findByText('No places yet.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Add a place' }));

  const form = within(rendered.getByRole('form', { name: 'Add a place' }));
  const place = form.getByRole('textbox', { name: 'Site, email address or phone number' });

  await ctx.user.type(place, ' seeds.example ');
  await ctx.user.type(form.getByRole('textbox', { name: 'Name (optional)' }), 'Seed shop');

  ctx.updateValue('places.list', {
    places: [buildMockListedPlace({ name: 'Seed shop' })],
    total: 1,
    nextAfter: null,
  });

  await ctx.user.click(form.getByRole('button', { name: 'Add place' }));
  await rendered.findByRole('listitem', { name: 'seeds.example' });

  expect(form.getByRole('status')).toHaveTextContent('Added “seeds.example” as known.');
  expect(place).toHaveValue('');
  expect(form.getByRole('textbox', { name: 'Name (optional)' })).toHaveValue('');

  expect(ctx.readChanges()).toStrictEqual([
    ['places.mark', { places: [{ place: 'seeds.example', name: 'Seed shop' }] }],
  ]);
});

test('it blocks a place that you add as blocked', async () => {
  const ctx = setupTest();
  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  await rendered.findByText('No places yet.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Add a place' }));

  const form = within(rendered.getByRole('form', { name: 'Add a place' }));

  await ctx.user.type(
    form.getByRole('textbox', { name: 'Site, email address or phone number' }),
    'ads.example',
  );

  await ctx.user.click(form.getByRole('radio', { name: 'Blocked' }));
  await ctx.user.click(form.getByRole('button', { name: 'Add place' }));

  const status = await form.findByRole('status');

  expect({ status: status.textContent, changes: ctx.readChanges() }).toStrictEqual({
    status: 'Added “ads.example” as blocked.',
    changes: [['places.block', { place: 'ads.example' }]],
  });
});

test.each([
  ['Known', '“seeds.example” was on the list already, so nothing changed.'],
  [
    'Blocked',
    "“seeds.example” was on the list already. It's blocked, and its name stays as it was.",
  ],
])('it says that the list held a place already when you add it as %s', async (level, expected) => {
  const ctx = setupTest();

  ctx.updateValue('places.mark', {
    marked: [{ placeID: 'place-1', place: 'seeds.example', isNew: false }],
  });

  ctx.updateValue('places.block', { placeID: 'place-1', isNew: false });

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  await rendered.findByText('No places yet.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Add a place' }));

  const form = within(rendered.getByRole('form', { name: 'Add a place' }));

  await ctx.user.type(
    form.getByRole('textbox', { name: 'Site, email address or phone number' }),
    'seeds.example',
  );

  await ctx.user.click(form.getByRole('radio', { name: level }));
  await ctx.user.click(form.getByRole('button', { name: 'Add place' }));

  await expect(form.findByRole('status')).resolves.toHaveTextContent(expected);
});

test.each([
  [{ kind: 'unreadable', place: 'the shed' }, /^nixie can't read “the shed” as a place\./u],
  [{ kind: 'public-suffix', place: '*.co.uk' }, /^“\*\.co\.uk” would cover every site/u],
  [{ kind: 'yours', place: 'robin@home.example' }, /is one of your own places/u],
  [{ kind: 'blocked', placeID: 'place-1' }, /^This place is blocked\./u],
])(
  'it says beside the form why nixie refused a place, and keeps your words: %j',
  async (refusal, expected) => {
    const ctx = setupTest();

    ctx.updateResult('places.mark', { kind: 'refused', actionID: 'action-1', refusal });

    const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

    await rendered.findByText('No places yet.');
    await ctx.user.click(rendered.getByRole('button', { name: 'Add a place' }));

    const form = within(rendered.getByRole('form', { name: 'Add a place' }));
    const place = form.getByRole('textbox', { name: 'Site, email address or phone number' });

    await ctx.user.type(place, 'what you wrote');
    await ctx.user.click(form.getByRole('button', { name: 'Add place' }));

    await expect(form.findByRole('alert')).resolves.toHaveTextContent(expected);

    expect(place).toHaveValue('what you wrote');
  },
);

test('it blocks a known place on one press, with no passkey', async () => {
  const ctx = setupTest();

  ctx.updateValue('places.list', { places: [buildMockListedPlace()], total: 1, nextAfter: null });

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const block = await rendered.findByRole('button', { name: 'Block' });

  ctx.updateValue('places.list', {
    places: [buildMockListedPlace({ level: 'blocked' })],
    total: 1,
    nextAfter: null,
  });

  await ctx.user.click(block);
  await rendered.findByRole('button', { name: 'Mark known' });

  expect({ changes: ctx.readChanges(), taps: ctx.askedTaps }).toStrictEqual({
    changes: [['places.block', { place: 'seeds.example' }]],
    taps: [],
  });
});

test.each([
  ['Mark known', 'known', 'The place is still blocked.'],
  ['Remove', 'removed', 'The place was not removed, and is still blocked.'],
])(
  'it asks for your passkey on %s for a blocked place, and changes nothing without it',
  async (label, becomes, lead) => {
    const ctx = setupTest();

    ctx.updateResult('places.lift-block', { kind: 'needs-tap', level: 'recent', hasPasskey: true });

    ctx.updateValue('places.list', {
      places: [buildMockListedPlace({ level: 'blocked' })],
      total: 1,
      nextAfter: null,
    });

    const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

    const button = await rendered.findByRole('button', { name: label });

    await ctx.user.click(button);

    const alert = await rendered.findByRole('alert');

    expect({ alert: alert.textContent, taps: ctx.askedTaps }).toStrictEqual({
      alert: `${lead} You closed the passkey sheet, so nothing changed.`,
      taps: [
        { kind: 'act', operation: 'places.lift-block', input: { placeID: 'place-1', becomes } },
      ],
    });
  },
);

test('it lifts a block once your passkey allows it', async () => {
  const ctx = setupTest();

  ctx.updateResult('places.lift-block', { kind: 'needs-tap', level: 'recent', hasPasskey: true });

  ctx.updateValue('places.list', {
    places: [buildMockListedPlace({ level: 'blocked' })],
    total: 1,
    nextAfter: null,
  });

  ctx.sheet.open = () => {
    ctx.updateValue('places.lift-block', null);

    ctx.updateValue('places.list', {
      places: [buildMockListedPlace({ level: 'known' })],
      total: 1,
      nextAfter: null,
    });

    return { kind: 'answered', response: { id: 'fern' }, credentialID: 'fern', derived: null };
  };

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const mark = await rendered.findByRole('button', { name: 'Mark known' });

  await ctx.user.click(mark);

  await expect(rendered.findByRole('button', { name: 'Block' })).resolves.toBeInTheDocument();

  expect(rendered.queryByRole('alert')).toBeNull();
});

test('it removes a known place on one press', async () => {
  const ctx = setupTest();

  ctx.updateValue('places.list', { places: [buildMockListedPlace()], total: 1, nextAfter: null });

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const remove = await rendered.findByRole('button', { name: 'Remove' });

  ctx.updateValue('places.list', { places: [], total: 0, nextAfter: null });

  await ctx.user.click(remove);
  await rendered.findByText('No places yet.');

  expect(ctx.readChanges()).toStrictEqual([['places.remove', { placeID: 'place-1' }]]);
});

test('it says why a change of a place did not happen', async () => {
  const ctx = setupTest();

  ctx.updateResult('places.remove', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'blocked', placeID: 'place-1' },
  });

  ctx.updateValue('places.list', { places: [buildMockListedPlace()], total: 1, nextAfter: null });

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const remove = await rendered.findByRole('button', { name: 'Remove' });

  await ctx.user.click(remove);

  const row = within(rendered.getByRole('listitem', { name: 'seeds.example' }));

  await expect(row.findByRole('alert')).resolves.toHaveTextContent(
    'This place is blocked. To lift the block, press Mark known beside it in the list.',
  );
});

test.each([
  ['a new name', 'Seed shop', 'Seed shop'],
  ['no name', ' ', null],
])('it gives a place %s', async (_title, words, name) => {
  const ctx = setupTest();

  ctx.updateValue('places.list', {
    places: [buildMockListedPlace({ name: 'Seeds' })],
    total: 1,
    nextAfter: null,
  });

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const change = await rendered.findByRole('button', { name: 'Change name' });

  await ctx.user.click(change);

  const field = rendered.getByRole('textbox', { name: 'Name' });

  await ctx.user.clear(field);
  await ctx.user.type(field, words);

  ctx.updateValue('places.list', {
    places: [buildMockListedPlace({ name })],
    total: 1,
    nextAfter: null,
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(rendered.queryAllByRole('form', { name: 'Name this place' }).length).toBe(0);
  });

  expect(ctx.readChanges()).toStrictEqual([['places.rename', { placeID: 'place-1', name }]]);
});

test('it keeps the name on Cancel, and on Save when you changed nothing', async () => {
  const ctx = setupTest();

  ctx.updateValue('places.list', {
    places: [buildMockListedPlace({ name: 'Seeds' })],
    total: 1,
    nextAfter: null,
  });

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const change = await rendered.findByRole('button', { name: 'Change name' });

  await ctx.user.click(change);
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Name' }), ' and pots');
  await ctx.user.click(rendered.getByRole('button', { name: 'Cancel' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Change name' }));

  const reopened = rendered.getByRole('textbox', { name: 'Name' }).getAttribute('value');

  await ctx.user.click(rendered.getByRole('button', { name: 'Save' }));

  expect(rendered.getByRole('button', { name: 'Change name' })).toBeInTheDocument();

  expect({ reopened, changes: ctx.readChanges() }).toStrictEqual({
    reopened: 'Seeds',
    changes: [],
  });
});

test('it shows a place whose record is damaged, and removes it', async () => {
  const ctx = setupTest();

  ctx.updateValue('places.list', {
    places: [buildMockListedPlace({ place: null, level: 'blocked' })],
    total: 1,
    nextAfter: null,
  });

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const row = await rendered.findByRole('listitem', { name: "A place nixie can't read" });

  const controls = within(row)
    .getAllByRole('button')
    .map((button) => button.textContent);

  await ctx.user.click(within(row).getByRole('button', { name: 'Remove' }));

  await waitFor(() => {
    expect(ctx.readChanges()).toStrictEqual([
      ['places.lift-block', { placeID: 'place-1', becomes: 'removed' }],
    ]);
  });

  expect(controls).toStrictEqual(['Remove']);
  expect(row).toHaveTextContent('Its record is damaged. It still counts until you remove it.');
});

test('it turns every change off while the page catches up', async () => {
  const ctx = setupTest();

  ctx.updateValue('places.list', { places: [buildMockListedPlace()], total: 1, nextAfter: null });

  const rendered = render(
    <CatchUpContext value={{ late: ['places.list'], addWait: () => () => {}, isWaiting: true }}>
      <PlacesPage />
    </CatchUpContext>,
    { nixie: ctx.nixie },
  );

  await rendered.findByRole('listitem', { name: 'seeds.example' });
  await ctx.user.click(rendered.getByRole('button', { name: 'Add a place' }));

  await ctx.user.type(
    rendered.getByRole('textbox', { name: 'Site, email address or phone number' }),
    'pots.example',
  );

  const row = within(rendered.getByRole('listitem', { name: 'seeds.example' }));

  expect(
    row.getAllByRole('button').filter((button) => !button.hasAttribute('disabled')),
  ).toStrictEqual([]);

  expect(rendered.getByRole('button', { name: 'Add place' })).toBeDisabled();
  expect(rendered.getByText(/Updating places/u)).toBeInTheDocument();
});

test('it shows more places on a press, and keeps the known ones above the blocked ones', async () => {
  const ctx = setupTest();

  ctx.updateValue('places.list', {
    places: [buildMockListedPlace({ placeID: 'place-1', place: 'ads.example', level: 'blocked' })],
    total: 2,
    nextAfter: 'place-1',
  });

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const more = await rendered.findByRole('button', { name: 'Show more places' });

  ctx.updateValue('places.list', {
    places: [buildMockListedPlace({ placeID: 'place-2' })],
    total: 2,
    nextAfter: null,
  });

  await ctx.user.click(more);
  await rendered.findByRole('listitem', { name: 'seeds.example' });

  const names = rendered.getAllByRole('listitem').map((row) => row.getAttribute('aria-label'));

  expect({ names, reads: ctx.calls.map((call) => call.input) }).toStrictEqual({
    names: ['seeds.example', 'ads.example'],
    reads: [
      { detail: true, limit: 200 },
      { detail: true, limit: 200, after: 'place-1' },
    ],
  });

  expect(rendered.queryByRole('button', { name: 'Show more places' })).toBeNull();
});

test('it searches all blocked places by name from the first page', async () => {
  const ctx = setupTest();

  ctx.updateValue('places.list', {
    places: [buildMockListedPlace()],
    total: 2,
    nextAfter: 'place-1',
  });

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  await rendered.findByRole('button', { name: 'Show more places' });
  await ctx.user.click(rendered.getByRole('button', { name: 'Blocked' }));

  ctx.updateValue('places.list', {
    places: [
      buildMockListedPlace({
        placeID: 'place-2',
        place: 'leaf.example',
        name: 'Nursery',
        level: 'blocked',
      }),
    ],
    total: 1,
    nextAfter: null,
  });

  await ctx.user.type(
    rendered.getByRole('searchbox', { name: 'Search places' }),
    ' Nursery {Enter}',
  );

  await rendered.findByRole('listitem', { name: 'leaf.example' });

  expect(ctx.calls.at(-1)?.input).toStrictEqual({
    detail: true,
    limit: 200,
    level: 'blocked',
    query: 'Nursery',
  });
});

test('it clears a search with Escape without leaving the chosen level', async () => {
  const ctx = setupTest();
  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const known = await rendered.findByRole('button', { name: 'Known' });

  await ctx.user.click(known);

  const search = rendered.getByRole('searchbox', { name: 'Search places' });

  await ctx.user.type(search, 'missing{Enter}');
  await rendered.findByText(/No places match/u);

  ctx.updateValue('places.list', { places: [buildMockListedPlace()], total: 1, nextAfter: null });

  await ctx.user.keyboard('{Escape}');
  await rendered.findByRole('listitem', { name: 'seeds.example' });

  expect(search).toHaveValue('');
  expect(known).toHaveAttribute('aria-pressed', 'true');
});

test('it returns to the naming button when you cancel with Escape', async () => {
  const ctx = setupTest();

  ctx.updateValue('places.list', { places: [buildMockListedPlace()], total: 1, nextAfter: null });

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const name = await rendered.findByRole('button', { name: 'Add a name' });

  await ctx.user.click(name);
  await ctx.user.keyboard('Garden{Escape}');

  expect(rendered.getByRole('button', { name: 'Add a name' })).toHaveFocus();
  expect(ctx.readChanges()).toStrictEqual([]);
});

test('it returns to Add a place on Escape without saving the draft', async () => {
  const ctx = setupTest();
  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const add = await rendered.findByRole('button', { name: 'Add a place' });

  await ctx.user.click(add);
  await ctx.user.keyboard('pond.example{Escape}');

  expect(add).toHaveFocus();
  expect(rendered.queryByRole('form', { name: 'Add a place' })).toBeNull();
  expect(ctx.readChanges()).toStrictEqual([]);
});

test.each<['site' | 'mail-domain', string, string]>([
  ['site', '*.gardens.example', 'This site and every subdomain'],
  ['mail-domain', '@gardens.example', 'Every address at this domain only'],
  ['mail-domain', '@*.gardens.example', 'Every address at this domain and its subdomains'],
])('it spells out the scope of %s %s', async (kind, place, expected) => {
  const ctx = setupTest();

  ctx.updateValue('places.list', {
    places: [buildMockListedPlace({ place, kind })],
    total: 1,
    nextAfter: null,
  });

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const row = await rendered.findByRole('listitem', { name: place });

  expect(row).toHaveTextContent(expected);
});

test('it keeps the first page and retries the same filtered page after a read fails', async () => {
  const ctx = setupTest();
  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const known = await rendered.findByRole('button', { name: 'Known' });

  ctx.updateValue('places.list', {
    places: [buildMockListedPlace()],
    total: 2,
    nextAfter: 'place-1',
  });

  await ctx.user.click(known);

  const more = await rendered.findByRole('button', { name: 'Show more places' });

  ctx.updateResult('places.list', { kind: 'failed', actionID: 'action-3', reason: 'read failed' });

  await ctx.user.click(more);

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('More places didn’t load.');
  expect(rendered.getByRole('listitem', { name: 'seeds.example' })).toBeInTheDocument();

  ctx.updateValue('places.list', {
    places: [buildMockListedPlace({ placeID: 'place-2', place: 'orchard.example' })],
    total: 2,
    nextAfter: null,
  });

  await ctx.user.click(more);
  await rendered.findByRole('listitem', { name: 'orchard.example' });

  expect(rendered.queryByRole('alert')).toBeNull();

  expect(ctx.calls.at(-1)?.input).toStrictEqual({
    detail: true,
    limit: 200,
    level: 'known',
    after: 'place-1',
  });
});

test('it searches only the latest text after a pause without waiting for Enter', async () => {
  const ctx = setupTest();
  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  await rendered.findByText('No places yet.');

  const search = rendered.getByRole('searchbox', { name: 'Search places' });

  ctx.updateValue('places.list', { places: [buildMockListedPlace()], total: 1, nextAfter: null });

  await ctx.user.type(search, 'pond{Escape}seeds');

  act(() => {
    ctx.timer.advance(500);
  });

  await rendered.findByRole('listitem', { name: 'seeds.example' });

  expect(ctx.calls.map((call) => call.input)).toStrictEqual([
    { detail: true, limit: 200 },
    { detail: true, limit: 200, query: 'seeds' },
  ]);
});

test('it keeps the form open while adding a place and shows the refusal beside the draft', async () => {
  const ctx = setupTest();
  const gate = ctx.hold('places.mark');

  ctx.updateResult('places.mark', {
    kind: 'refused',
    actionID: 'action-7',
    refusal: { kind: 'blocked', placeID: 'place-9' },
  });

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const add = await rendered.findByRole('button', { name: 'Add a place' });

  await ctx.user.click(add);

  const destination = rendered.getByRole('textbox', {
    name: 'Site, email address or phone number',
  });

  await ctx.user.type(destination, 'fern.example{Enter}');
  await rendered.findByRole('button', { name: 'Adding…' });

  const close = rendered.getByRole('button', { name: 'Close form' });

  await ctx.user.click(close);

  gate.resolve();

  expect(destination).toBeInTheDocument();

  await expect(rendered.findByRole('alert')).resolves.toHaveTextContent('This place is blocked.');

  expect(destination).toHaveValue('fern.example');
  expect(close).toBeEnabled();
});

test('it prevents blocking a removed host while refreshing the cached Known list', async () => {
  const ctx = setupTest();

  ctx.updateValue('places.list', { places: [buildMockListedPlace()], total: 1, nextAfter: null });

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const known = await rendered.findByRole('button', { name: 'Known' });

  await ctx.user.click(known);
  await rendered.findByRole('button', { name: 'Remove' });
  await ctx.user.click(rendered.getByRole('button', { name: 'All' }));

  const remove = rendered.getByRole('button', { name: 'Remove' });

  await waitFor(() => {
    expect(remove).toBeEnabled();
  });

  ctx.updateValue('places.list', { places: [], total: 0, nextAfter: null });

  await ctx.user.click(remove);
  await rendered.findByText('No places yet.');

  const gate = ctx.hold('places.list');

  await ctx.user.click(known);
  await ctx.user.click(rendered.getByRole('button', { name: 'Block' }));

  gate.resolve();

  await rendered.findByText(/No places match/u);

  expect(ctx.readChanges()).toStrictEqual([['places.remove', { placeID: 'place-1' }]]);
});

test('it restarts the filtered list when the last place on the previous page disappeared', async () => {
  const ctx = setupTest();
  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const known = await rendered.findByRole('button', { name: 'Known' });

  ctx.updateValue('places.list', {
    places: [buildMockListedPlace()],
    total: 2,
    nextAfter: 'place-1',
  });

  await ctx.user.click(known);

  const more = await rendered.findByRole('button', { name: 'Show more places' });

  ctx.updateResult('places.list', {
    kind: 'refused',
    actionID: 'action-8',
    refusal: { kind: 'unknown-after' },
  });

  await ctx.user.click(more);
  await rendered.findByRole('alert');

  ctx.updateValue('places.list', {
    places: [buildMockListedPlace({ placeID: 'place-2', place: 'soil.example' })],
    total: 1,
    nextAfter: null,
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Reload places' }));
  await rendered.findByRole('listitem', { name: 'soil.example' });

  expect(rendered.queryByRole('listitem', { name: 'seeds.example' })).toBeNull();
  expect(ctx.calls.at(-1)?.input).toStrictEqual({ detail: true, limit: 200, level: 'known' });
});

test('it requires a successful refresh before loading more places after a failed refresh', async () => {
  const ctx = setupTest();
  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  await rendered.findByText('No places yet.');

  const known = rendered.getByRole('button', { name: 'Known' });
  const soil = buildMockListedPlace({ placeID: 'place-2', place: 'soil.example' });

  ctx.updateValue('places.list', {
    places: [buildMockListedPlace(), soil],
    total: 3,
    nextAfter: 'place-2',
  });

  await ctx.user.click(known);
  await rendered.findByRole('button', { name: 'Show more places' });
  await ctx.user.click(rendered.getByRole('button', { name: 'All' }));

  const seeds = await rendered.findByRole('listitem', { name: 'seeds.example' });

  ctx.updateValue('places.list', { places: [soil], total: 2, nextAfter: 'place-2' });

  await ctx.user.click(within(seeds).getByRole('button', { name: 'Remove' }));
  await rendered.findByText('1 of 2 places');

  ctx.updateResult('places.list', { kind: 'failed', actionID: 'action-6', reason: 'read failed' });

  await ctx.user.click(known);

  const reload = await rendered.findByRole('button', { name: 'Load them again' });

  const more = rendered.getByRole('button', { name: 'Show more places' });

  ctx.updateValue('places.list', {
    places: [buildMockListedPlace({ placeID: 'place-3', place: 'pond.example' })],
    total: 2,
    nextAfter: null,
  });

  await ctx.user.click(more);

  expect(ctx.calls.at(-1)?.input).toStrictEqual({ detail: true, limit: 200, level: 'known' });
  expect(more).toBeDisabled();

  ctx.updateValue('places.list', { places: [soil], total: 2, nextAfter: 'place-2' });

  await ctx.user.click(reload);
  await rendered.findByText('1 of 2 places');

  expect(rendered.queryByRole('listitem', { name: 'seeds.example' })).toBeNull();
  expect(rendered.getByRole('button', { name: 'Show more places' })).toBeEnabled();
});

test('it keeps matching places visible but prevents changes while the new search loads', async () => {
  const ctx = setupTest();

  ctx.updateValue('places.list', { places: [buildMockListedPlace()], total: 1, nextAfter: null });

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const row = await rendered.findByRole('listitem', { name: 'seeds.example' });

  const search = rendered.getByRole('searchbox', { name: 'Search places' });
  const gate = ctx.hold('places.list');

  await ctx.user.type(search, 'seeds');

  act(() => {
    ctx.timer.advance(500);
  });

  await waitFor(() => {
    expect(ctx.calls.at(-1)?.input).toHaveProperty('query', 'seeds');
  });

  expect(row).toBeVisible();
  expect(within(row).getByRole('button', { name: 'Remove' })).toBeDisabled();
  expect(search).toHaveFocus();

  gate.resolve();

  await waitFor(() => {
    expect(within(row).getByRole('button', { name: 'Remove' })).toBeEnabled();
  });
});
